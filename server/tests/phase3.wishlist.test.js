import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { Wishlist } from '../src/models/Wishlist.js';

let app;
let attaId;
let sugarId;
let pohaId;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaId = String(atta._id);

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarId = String(sugar._id);

  const poha = await Product.findOne({ slug: 'loose-poha' }).lean();
  pohaId = String(poha._id);
});

afterAll(teardown);

async function registerAgent(email) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Wishlist Tester', email, password: 'Password123' })
    .expect(201);
  return agent;
}

describe('server wishlist authorization & user isolation', () => {
  it('requires authentication on all wishlist endpoints and isolates wishlists per user', async () => {
    await request(app).get('/api/v1/wishlist').expect(401);
    await request(app).post(`/api/v1/wishlist/${attaId}`).expect(401);
    await request(app).delete(`/api/v1/wishlist/${attaId}`).expect(401);

    const userA = await registerAgent('wisha@example.com');
    const userB = await registerAgent('wishb@example.com');

    await userA.post(`/api/v1/wishlist/${attaId}`).expect(200);

    // Client-supplied user / userId must be ignored; User B only ever sees User B's wishlist
    const aProfile = await userA.get('/api/v1/auth/me').expect(200);
    const aUserId = aProfile.body.data.user.id;

    const bGet = await userB.get(`/api/v1/wishlist?userId=${aUserId}&user=${aUserId}`).expect(200);
    expect(bGet.body.data.ids).toEqual([]);
    expect(bGet.body.data.items).toEqual([]);

    // User B sending A's userId in body cannot delete from User A's wishlist
    await userB.delete(`/api/v1/wishlist/${attaId}`).send({ userId: aUserId, user: aUserId }).expect(200);
    const aStillHas = await userA.get('/api/v1/wishlist').expect(200);
    expect(aStillHas.body.data.ids).toEqual([attaId]);
  });
});

describe('server wishlist persistence, variants & duplicate prevention', () => {
  it('adds packaged and loose products, prevents sequential & concurrent duplicates, and persists across logins', async () => {
    const email = 'wishpersist@example.com';
    const agent1 = await registerAgent(email);

    // Empty initially
    const empty = await agent1.get('/api/v1/wishlist').expect(200);
    expect(empty.body.data).toEqual({
      ids: [],
      items: [],
      unavailableIds: [],
      unavailableCount: 0,
    });

    // Sequential duplicate POST for packaged item
    await agent1.post(`/api/v1/wishlist/${attaId}`).expect(200);
    await agent1.post(`/api/v1/wishlist/${attaId}`).expect(200);

    // Concurrent POSTs for loose item (including fresh upsert race coverage)
    const [c1, c2, c3] = await Promise.all([
      agent1.post(`/api/v1/wishlist/${sugarId}`),
      agent1.post(`/api/v1/wishlist/${sugarId}`),
      agent1.post(`/api/v1/wishlist/${sugarId}`),
    ]);
    expect([c1.status, c2.status, c3.status]).toEqual([200, 200, 200]);

    const fetched = await agent1.get('/api/v1/wishlist').expect(200);
    expect(fetched.body.data.ids).toEqual([attaId, sugarId]);
    expect(fetched.body.data.items).toHaveLength(2);

    const attaDto = fetched.body.data.items.find((i) => i.id === attaId);
    const sugarDto = fetched.body.data.items.find((i) => i.id === sugarId);
    expect(attaDto.variants.length).toBeGreaterThan(0);
    expect(attaDto.variants[0].kind).toBe('packaged');
    expect(sugarDto.variants.length).toBeGreaterThan(0);
    expect(sugarDto.variants[0].kind).toBe('loose');
    expect(sugarDto.variants[0].loose).toMatchObject({ baseUnit: 'g', displayUnit: 'kg' });

    // Fresh login session (different device) sees the exact same wishlist
    const agent2 = request.agent(app);
    await agent2
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123' })
      .expect(200);
    const crossDevice = await agent2.get('/api/v1/wishlist').expect(200);
    expect(crossDevice.body.data.ids).toEqual([attaId, sugarId]);

    // Remove packaged item -> only loose remains; repeat remove is idempotent
    await agent2.delete(`/api/v1/wishlist/${attaId}`).expect(200);
    const afterRemove = await agent2.delete(`/api/v1/wishlist/${attaId}`).expect(200);
    expect(afterRemove.body.data.ids).toEqual([sugarId]);
  });

  it('prevents concurrent upsert race condition on first wishlist creation', async () => {
    const fresh = await registerAgent('wishrace@example.com');
    const results = await Promise.all([
      fresh.post(`/api/v1/wishlist/${attaId}`),
      fresh.post(`/api/v1/wishlist/${sugarId}`),
      fresh.post(`/api/v1/wishlist/${attaId}`),
    ]);
    for (const r of results) expect(r.status).toBe(200);

    const doc = await Wishlist.findOne({}).sort({ createdAt: -1 }).lean();
    expect(new Set(doc.products.map(String)).size).toBe(doc.products.length);
  });
});

describe('wishlist validation and deleted / inactive / out-of-stock handling', () => {
  it('rejects invalid objectIds and inactive/nonexistent products cleanly', async () => {
    const agent = await registerAgent('wishinvalid@example.com');

    const badPost = await agent.post('/api/v1/wishlist/not-an-object-id').expect(400);
    expect(badPost.body.code).toBe('VALIDATION_FAILED');
    await agent.delete('/api/v1/wishlist/not-an-object-id').expect(400);

    const missingId = new mongoose.Types.ObjectId();
    const missing = await agent.post(`/api/v1/wishlist/${missingId}`).expect(404);
    expect(missing.body.code).toBe('PRODUCT_NOT_FOUND');

    // Product marked inactive cannot be added
    const original = await Product.findById(pohaId);
    const prevActive = original.isActive;
    await Product.updateOne({ _id: pohaId }, { $set: { isActive: false } });
    try {
      const inactive = await agent.post(`/api/v1/wishlist/${pohaId}`).expect(404);
      expect(inactive.body.code).toBe('PRODUCT_NOT_FOUND');
    } finally {
      await Product.updateOne({ _id: pohaId }, { $set: { isActive: prevActive } });
    }
  });

  it('handles later inactive/deleted products safely on read & delete without breaking active items', async () => {
    const agent = await registerAgent('wishdeleted@example.com');
    const cat = await Category.findOne({ isActive: true }).lean();

    const tempA = await Product.create({
      name: 'Temp Inactive Dal',
      slug: `temp-inactive-dal-${Date.now()}`,
      category: cat._id,
      variants: [{ kind: 'packaged', label: '1 kg', unitValue: 1, unit: 'kg', sku: `TEMP-INACT-${Date.now()}`, mrp: 10000, price: 9000, stock: 5, isActive: true }],
    });
    const tempB = await Product.create({
      name: 'Temp Deleted Spice',
      slug: `temp-deleted-spice-${Date.now()}`,
      category: cat._id,
      variants: [{ kind: 'packaged', label: '100 g', unitValue: 100, unit: 'g', sku: `TEMP-DEL-${Date.now()}`, mrp: 5000, price: 4500, stock: 5, isActive: true }],
    });

    await agent.post(`/api/v1/wishlist/${attaId}`).expect(200);
    await agent.post(`/api/v1/wishlist/${tempA._id}`).expect(200);
    await agent.post(`/api/v1/wishlist/${tempB._id}`).expect(200);

    // Deactivate tempA and hard-delete tempB
    await Product.updateOne({ _id: tempA._id }, { $set: { isActive: false } });
    await Product.deleteOne({ _id: tempB._id });

    // Read returns active item + safe unavailableIds metadata without crashing
    const res = await agent.get('/api/v1/wishlist').expect(200);
    expect(res.body.data.ids).toEqual([attaId]);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].id).toBe(attaId);
    expect(res.body.data.unavailableCount).toBe(2);
    expect(res.body.data.unavailableIds.sort()).toEqual([String(tempA._id), String(tempB._id)].sort());

    // Deleted & inactive items can still be removed cleanly
    await agent.delete(`/api/v1/wishlist/${tempA._id}`).expect(200);
    const cleaned = await agent.delete(`/api/v1/wishlist/${tempB._id}`).expect(200);
    expect(cleaned.body.data.ids).toEqual([attaId]);
    expect(cleaned.body.data.unavailableCount).toBe(0);
    expect(cleaned.body.data.unavailableIds).toEqual([]);

    await Product.deleteOne({ _id: tempA._id });
  });
});
