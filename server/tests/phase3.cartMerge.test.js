import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { Cart } from '../src/models/Cart.js';

let app;
let attaId;
let attaVid;
let sugarId;
let sugarVid;
let oilVid;
let pohaVid;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaId = String(atta._id);
  attaVid = String(atta.variants[0]._id);

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarId = String(sugar._id);
  sugarVid = String(sugar.variants[0]._id); // rate 5000/1000g, minQty 250, stepQty 50, maxQty 10000

  const oil = await Product.findOne({ slug: 'loose-kachi-ghani-mustard-oil' }).lean();
  oilVid = String(oil.variants[0]._id);

  const poha = await Product.findOne({ slug: 'loose-poha' }).lean();
  pohaVid = String(poha.variants[0]._id); // stock 1800g
});

afterAll(teardown);

async function registerAgent(email) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Merge Tester', email, password: 'Password123' })
    .expect(201);
  return agent;
}

describe('cart merge core flows & empty cases', () => {
  it('requires authentication on merge/revert endpoints', async () => {
    await request(app)
      .post('/api/v1/cart/merge')
      .send({ mergeId: '11111111-1111-4111-8111-111111111111', items: [] })
      .expect(401);
    await request(app)
      .post('/api/v1/cart/merge/11111111-1111-4111-8111-111111111111/revert')
      .send({ keep: 'saved' })
      .expect(401);
  });

  it('handles empty guest cart without modifying saved cart', async () => {
    const agent = await registerAgent('merge-emptyguest@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 2 }).expect(200);

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'merge-empty-guest-1', items: [] })
      .expect(200);

    expect(res.body.data.hasChanges).toBe(false);
    expect(res.body.data.canUndo).toBe(false);
    expect(res.body.data.cart.items).toHaveLength(1);
    expect(res.body.data.cart.items[0].qty).toBe(2);
  });

  it('adopts guest cart cleanly when server cart is empty', async () => {
    const agent = await registerAgent('merge-emptyserver@example.com');

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'merge-empty-server-1',
        items: [
          { variantId: attaVid, qty: 1 },
          { variantId: sugarVid, productId: sugarId, qty: 750 },
        ],
      })
      .expect(200);

    expect(res.body.data.hasChanges).toBe(true);
    expect(res.body.data.savedCount).toBe(0);
    expect(res.body.data.summary.added).toHaveLength(2);
    expect(res.body.data.summary.merged).toEqual([]);
    expect(res.body.data.cart.items).toHaveLength(2);
    expect(res.body.data.cart.summary.itemsTotal).toBe(6600 + 3750);
  });

  it('performs additive merge for matching packaged & loose lines while keeping non-matching lines', async () => {
    const agent = await registerAgent('merge-additive@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 2 }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 500 }).expect(200);

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'merge-add-1',
        items: [
          { variantId: attaVid, productId: attaId, qty: 1 },
          { variantId: sugarVid, productId: sugarId, qty: 750 },
          { variantId: oilVid, qty: 1000 },
        ],
      })
      .expect(200);

    expect(res.body.data.hasChanges).toBe(true);
    expect(res.body.data.summary.merged).toHaveLength(2);
    expect(res.body.data.summary.added).toHaveLength(1);
    expect(res.body.data.summary.merged.find((m) => m.variantId === attaVid)).toMatchObject({
      prevSavedQty: 2,
      guestQty: 1,
      finalQty: 3,
    });
    expect(res.body.data.summary.merged.find((m) => m.variantId === sugarVid)).toMatchObject({
      prevSavedQty: 500,
      guestQty: 750,
      finalQty: 1250,
    });

    expect(res.body.data.cart.items).toHaveLength(3);
    const sugarLine = res.body.data.cart.items.find((i) => i.variantId === sugarVid);
    expect(sugarLine.qty).toBe(1250);
    expect(sugarLine.lineTotal).toBe(6250); // 1.25 kg * ₹50 = ₹62.50
  });
});

describe('cart merge validation, caps, insufficient stock & unavailable items', () => {
  it('caps additive sum above maxQty / pack cap and reports explicit adjustments', async () => {
    const agent = await registerAgent('merge-caps@example.com');
    // Saved: 40 packs atta (cap 50) + 7000g sugar (maxQty 10000)
    await agent.put('/api/v1/cart').send({
      items: [
        { variantId: attaVid, qty: 40 },
        { variantId: sugarVid, qty: 7000 },
      ],
    }).expect(200);

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'merge-caps-1',
        items: [
          { variantId: attaVid, qty: 20 }, // 40+20=60 -> capped to 50
          { variantId: sugarVid, qty: 5000 }, // 7000+5000=12000 -> capped to 10000
        ],
      })
      .expect(200);

    expect(res.body.data.adjustments).toHaveLength(2);
    expect(res.body.data.adjustments.find((a) => a.variantId === attaVid)).toMatchObject({
      code: 'QTY_CAPPED',
      requestedQty: 60,
      finalQty: 50,
      maxQty: 50,
    });
    expect(res.body.data.adjustments.find((a) => a.variantId === sugarVid)).toMatchObject({
      code: 'QTY_CAPPED',
      requestedQty: 12000,
      finalQty: 10000,
      maxQty: 10000,
    });
  });

  it('keeps and flags INSUFFICIENT_STOCK lines without silently dropping quantities', async () => {
    const agent = await registerAgent('merge-stock@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: pohaVid, qty: 1000 }).expect(200); // poha stock = 1800g

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'merge-stock-1',
        items: [{ variantId: pohaVid, qty: 1000 }], // sum 2000 > stock 1800
      })
      .expect(200);

    expect(res.body.data.summary.insufficientStock).toHaveLength(1);
    expect(res.body.data.summary.insufficientStock[0]).toMatchObject({
      variantId: pohaVid,
      requestedQty: 2000,
      available: 1800,
    });
    expect(res.body.data.cart.items[0]).toMatchObject({
      variantId: pohaVid,
      qty: 2000,
      available: false,
    });
    expect(res.body.data.cart.summary.hasIssues).toBe(true);
    expect(res.body.data.cart.summary.canCheckout).toBe(false);
    expect(res.body.data.cart.validation.valid).toBe(false);
    expect(res.body.data.cart.validation.issues).toHaveLength(1);
  });

  it('keeps and flags inactive & deleted products without breaking existing server items', async () => {
    const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
    const inactiveProd = await Product.create({
      name: 'Inactive Merge Dal',
      slug: `inactive-merge-dal-${Date.now()}`,
      category: cat._id,
      variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: `INACT-M-${Date.now()}`, mrp: 10000, price: 9000, stock: 5, isActive: false }],
    });
    const inactiveVid = String(inactiveProd.variants[0]._id);
    const deletedVid = String(new mongoose.Types.ObjectId());

    const agent = await registerAgent('merge-unavail@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 1 }).expect(200);

    const res = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'merge-unavail-1',
        items: [
          { variantId: inactiveVid, qty: 2 },
          { variantId: deletedVid, qty: 1 },
        ],
      })
      .expect(200);

    expect(res.body.data.summary.unavailable).toHaveLength(2);
    expect(res.body.data.cart.items).toHaveLength(3);
    expect(res.body.data.cart.items.find((i) => i.variantId === attaVid).available).toBe(true);
    expect(res.body.data.cart.items.find((i) => i.variantId === inactiveVid).unavailable).toBe(true);
    expect(res.body.data.cart.items.find((i) => i.variantId === deletedVid).unavailable).toBe(true);

    // Removable individually
    const afterClean = await agent.delete(`/api/v1/cart/items/${deletedVid}`).expect(200);
    expect(afterClean.body.data.items).toHaveLength(2);

    await Product.deleteOne({ _id: inactiveProd._id });
  });

  it('ignores price tampering, rejects invalid quantities/mismatched productId, and preserves server cart', async () => {
    const agent = await registerAgent('merge-tamper@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 2 }).expect(200);

    // Invalid quantities rejected with 400 and saved cart preserved
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'bad-zero-1', items: [{ variantId: sugarVid, qty: 0 }] })
      .expect(400);
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'bad-neg-1', items: [{ variantId: sugarVid, qty: -250 }] })
      .expect(400);
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'bad-step-1', items: [{ variantId: sugarVid, qty: 275 }] })
      .expect(400);
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'bad-excess-1', items: [{ variantId: sugarVid, qty: 999999 }] })
      .expect(400);

    // Mismatched productId for loose variant rejected
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'bad-prod-mismatch', items: [{ variantId: sugarVid, productId: attaId, qty: 500 }] })
      .expect(404);

    // Existing saved cart untouched after rejected attempts
    const stillSaved = await agent.get('/api/v1/cart').expect(200);
    expect(stillSaved.body.data.items).toHaveLength(1);
    expect(stillSaved.body.data.items[0]).toMatchObject({ variantId: attaVid, qty: 2 });

    // Tampered client price/mrp/stock ignored and recalculated server-side
    const clean = await agent
      .post('/api/v1/cart/merge')
      .send({
        mergeId: 'good-tamper-check',
        items: [{ variantId: sugarVid, productId: sugarId, qty: 500, price: 1, mrp: 1, stock: 999999 }],
      })
      .expect(200);

    const sugarLine = clean.body.data.cart.items.find((i) => i.variantId === sugarVid);
    expect(sugarLine.price).toBe(5000);
    expect(sugarLine.lineTotal).toBe(2500);
  });
});

describe('idempotency, undo guards & concurrency', () => {
  it('returns identical result without re-adding when same mergeId is retried sequentially or concurrently', async () => {
    const agent = await registerAgent('merge-idemp@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 1 }).expect(200);

    const payload = {
      mergeId: 'merge-retry-uuid-1',
      items: [
        { variantId: attaVid, qty: 2 },
        { variantId: sugarVid, qty: 500 },
      ],
    };

    // Concurrent duplicate requests with same mergeId
    const [r1, r2, r3] = await Promise.all([
      agent.post('/api/v1/cart/merge').send(payload),
      agent.post('/api/v1/cart/merge').send(payload),
      agent.post('/api/v1/cart/merge').send(payload),
    ]);
    expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200]);

    // Replay later
    const replay = await agent.post('/api/v1/cart/merge').send(payload).expect(200);
    expect(replay.body.data.idempotentReplay).toBe(true);
    expect(replay.body.data.cart.items.find((i) => i.variantId === attaVid).qty).toBe(3); // 1 + 2 once!
    expect(replay.body.data.cart.items.find((i) => i.variantId === sugarVid).qty).toBe(500);
  });

  it('reverts to saved or device snapshot before edits, and blocks undo after subsequent edits or expiry', async () => {
    const agent = await registerAgent('merge-undo@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 1 }).expect(200);

    // Undo choosing 'saved' restores original server cart
    const m1 = await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'undo-saved-1', items: [{ variantId: sugarVid, qty: 500 }] })
      .expect(200);
    expect(m1.body.data.canUndo).toBe(true);

    const revSaved = await agent
      .post('/api/v1/cart/merge/undo-saved-1/revert')
      .send({ keep: 'saved' })
      .expect(200);
    expect(revSaved.body.data.cart.items).toHaveLength(1);
    expect(revSaved.body.data.cart.items[0]).toMatchObject({ variantId: attaVid, qty: 1 });

    // Double revert blocked
    const dupRev = await agent
      .post('/api/v1/cart/merge/undo-saved-1/revert')
      .send({ keep: 'saved' })
      .expect(409);
    expect(dupRev.body.code).toBe('MERGE_ALREADY_REVERTED');

    // Undo choosing 'device' restores device snapshot
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'undo-device-1', items: [{ variantId: sugarVid, qty: 750 }] })
      .expect(200);
    const revDevice = await agent
      .post('/api/v1/cart/merge/undo-device-1/revert')
      .send({ keep: 'device' })
      .expect(200);
    expect(revDevice.body.data.cart.items).toHaveLength(1);
    expect(revDevice.body.data.cart.items[0]).toMatchObject({ variantId: sugarVid, qty: 750 });

    // Merge then edit cart -> subsequent revert blocked with MERGE_UNDO_STALE
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'undo-stale-1', items: [{ variantId: attaVid, qty: 2 }] })
      .expect(200);
    await agent.patch(`/api/v1/cart/items/${attaVid}`).send({ qty: 5 }).expect(200);

    const stale = await agent
      .post('/api/v1/cart/merge/undo-stale-1/revert')
      .send({ keep: 'saved' })
      .expect(409);
    expect(stale.body.code).toBe('MERGE_UNDO_STALE');

    // Expired undo window -> 410 MERGE_UNDO_EXPIRED
    await agent
      .post('/api/v1/cart/merge')
      .send({ mergeId: 'undo-exp-1', items: [{ variantId: oilVid, qty: 500 }] })
      .expect(200);
    await Cart.updateOne(
      { 'mergeHistory.mergeId': 'undo-exp-1' },
      { $set: { 'mergeHistory.$.expiresAt': new Date(Date.now() - 1000) } },
    );
    const exp = await agent
      .post('/api/v1/cart/merge/undo-exp-1/revert')
      .send({ keep: 'saved' })
      .expect(410);
    expect(exp.body.code).toBe('MERGE_UNDO_EXPIRED');
  });
});
