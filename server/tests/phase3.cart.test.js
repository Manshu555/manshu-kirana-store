import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { Cart } from '../src/models/Cart.js';

let app;
let attaVid;
let sugarVid;
let pohaVid;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaVid = String(atta.variants[0]._id); // 1 kg, ₹66 (6600 paise)

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarVid = String(sugar.variants[0]._id); // ₹50/kg (5000 paise/1000g)

  const poha = await Product.findOne({ slug: 'loose-poha' }).lean();
  pohaVid = String(poha.variants[0]._id); // ₹60/kg, stock 1800g
});

afterAll(teardown);

async function registerAgent(email) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Cart Tester', email, password: 'Password123' })
    .expect(201);
  return agent;
}

describe('server cart authorization & isolation', () => {
  it('requires authentication for persistent cart endpoints and isolates carts per user', async () => {
    await request(app).get('/api/v1/cart').expect(401);
    await request(app).post('/api/v1/cart/items').send({ variantId: attaVid, qty: 1 }).expect(401);
    await request(app).patch(`/api/v1/cart/items/${attaVid}`).send({ qty: 1 }).expect(401);
    await request(app).delete(`/api/v1/cart/items/${attaVid}`).expect(401);
    await request(app).put('/api/v1/cart').send({ items: [] }).expect(401);

    const userA = await registerAgent('carta@example.com');
    const userB = await registerAgent('cartb@example.com');

    await userA.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 2 }).expect(200);
    const bCart = await userB.get('/api/v1/cart').expect(200);
    expect(bCart.body.data.items).toEqual([]);
  });
});

describe('server cart pricing, loose rules & tampering prevention', () => {
  it('persists mixed packaged + loose items and computes integer paise totals server-side', async () => {
    const agent = await registerAgent('cartmix@example.com');

    // Add packaged item with tampered client price/discount/stock
    const r1 = await agent
      .post('/api/v1/cart/items')
      .send({ variantId: attaVid, qty: 1, price: 1, mrp: 1, lineTotal: 1, discountPct: 99, stock: 999 })
      .expect(200);
    expect(r1.body.data.items[0]).toMatchObject({
      variantId: attaVid,
      kind: 'packaged',
      qty: 1,
      price: 6600,
      lineTotal: 6600,
    });

    // Add loose Sugar 750 g -> ₹37.50 (3750 paise)
    const r2 = await agent
      .post('/api/v1/cart/items')
      .send({ variantId: sugarVid, qty: 750, price: 10 })
      .expect(200);

    expect(r2.body.data.items).toHaveLength(2);
    expect(r2.body.data.summary).toMatchObject({
      itemCount: 2,
      itemsTotal: 10350, // 6600 + 3750
      deliveryFee: 3000, // below ₹499 free threshold
      belowMinOrder: true, // below ₹199 min order
      grandTotal: 13350,
    });

    // Updating loose item replaces qty cleanly on the same line (no duplicates)
    const r3 = await agent
      .patch(`/api/v1/cart/items/${sugarVid}`)
      .send({ qty: 5000 })
      .expect(200);
    expect(r3.body.data.items).toHaveLength(2);
    expect(r3.body.data.summary).toMatchObject({
      itemsTotal: 31600, // 6600 + 25000
      belowMinOrder: false,
      deliveryFee: 3000,
      grandTotal: 34600,
    });

    // Adding packaged item again increments qty on single line (no duplicates)
    const r4 = await agent
      .post('/api/v1/cart/items')
      .send({ variantId: attaVid, qty: 3 })
      .expect(200);
    expect(r4.body.data.items).toHaveLength(2);
    expect(r4.body.data.items.find((i) => i.variantId === attaVid).qty).toBe(4);
  });

  it('rejects invalid quantities, tampered values, duplicate lines and out-of-stock adds', async () => {
    const agent = await registerAgent('cartbad@example.com');

    for (const badQty of [0, -1, 12.5, '500', null, 1e20, Number.MAX_SAFE_INTEGER + 1]) {
      const r = await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: badQty }).expect(400);
      expect(r.body.code).toBe('QTY_NOT_INTEGER');
    }

    expect((await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 200 }).expect(400)).body.code).toBe('QTY_BELOW_MIN');
    expect((await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 275 }).expect(400)).body.code).toBe('QTY_BAD_STEP');
    expect((await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 10050 }).expect(400)).body.code).toBe('QTY_ABOVE_MAX');
    expect((await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 51 }).expect(400)).body.code).toBe('QTY_ABOVE_MAX');

    // Duplicate variantId rejected on PUT /cart and Mongoose model
    const dup = await agent
      .put('/api/v1/cart')
      .send({ items: [{ variantId: attaVid, qty: 1 }, { variantId: attaVid, qty: 2 }] })
      .expect(400);
    expect(dup.body.code).toBe('DUPLICATE_CART_LINE');

    await expect(
      Cart.create({
        user: '656f11111111111111111111',
        items: [
          { product: '656f11111111111111111112', variantId: attaVid, qty: 1 },
          { product: '656f11111111111111111112', variantId: attaVid, qty: 2 },
        ],
      }),
    ).rejects.toThrow();

    // Insufficient stock on loose poha (stock 1800g)
    const oos = await agent.post('/api/v1/cart/items').send({ variantId: pohaVid, qty: 2000 }).expect(409);
    expect(oos.body.code).toBe('INSUFFICIENT_STOCK');
    expect(oos.body.params).toMatchObject({ available: 1800, unit: 'g' });
  });
});

describe('server cart stock/price revalidation & unavailable products', () => {
  it('revalidates live prices, stock drops and deleted/inactive products on GET /cart', async () => {
    const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
    const tempProd = await Product.create({
      name: 'Temp Rice Pack',
      nameHi: 'टेम्प चावल',
      slug: 'temp-rice-pack',
      brand: 'TestBrand',
      category: cat._id,
      variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: 'TEMP-RICE-1', mrp: 10000, price: 8000, stock: 5 }],
    });
    const tempVid = String(tempProd.variants[0]._id);

    const agent = await registerAgent('cartreval@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: tempVid, qty: 4 }).expect(200);

    // Price increases and stock drops below cart qty (5 -> 2)
    await Product.updateOne(
      { _id: tempProd._id, 'variants._id': tempProd.variants[0]._id },
      { $set: { 'variants.$.price': 9000, 'variants.$.stock': 2 } },
    );

    const reval1 = await agent.get('/api/v1/cart').expect(200);
    expect(reval1.body.data.items[0]).toMatchObject({
      price: 9000,
      available: false,
      stock: 2,
      flags: [{ code: 'INSUFFICIENT_STOCK', params: { available: 2, unit: 'pack' } }],
    });
    expect(reval1.body.data.summary.hasIssues).toBe(true);
    expect(reval1.body.data.summary.canCheckout).toBe(false);

    // Update qty to 2 -> becomes valid with new ₹90 price
    const fixed = await agent.patch(`/api/v1/cart/items/${tempVid}`).send({ qty: 2 }).expect(200);
    expect(fixed.body.data.items[0]).toMatchObject({ qty: 2, price: 9000, lineTotal: 18000, available: true });

    // Soft-delete product -> cart flags UNAVAILABLE cleanly and excludes from itemsTotal
    await Product.updateOne({ _id: tempProd._id }, { $set: { isActive: false } });
    const deactivated = await agent.get('/api/v1/cart').expect(200);
    expect(deactivated.body.data.items[0]).toMatchObject({
      unavailable: true,
      available: false,
      flags: [{ code: 'UNAVAILABLE', params: {} }],
    });
    expect(deactivated.body.data.summary.itemsTotal).toBe(0);
    expect(deactivated.body.data.summary.hasIssues).toBe(true);

    // Hard-delete product -> still handled safely and removable
    await Product.deleteOne({ _id: tempProd._id });
    const deleted = await agent.get('/api/v1/cart').expect(200);
    expect(deleted.body.data.items[0].unavailable).toBe(true);

    const afterRemove = await agent.delete(`/api/v1/cart/items/${tempVid}`).expect(200);
    expect(afterRemove.body.data.items).toEqual([]);
  });
});

describe('concurrent cart updates', () => {
  it('prevents overselling and duplicate lines under parallel POST /cart/items', async () => {
    const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
    const scarce = await Product.create({
      name: 'Scarce Dal Pack',
      slug: 'scarce-dal-pack',
      brand: 'TestBrand',
      category: cat._id,
      variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: 'SCARCE-DAL-1', mrp: 15000, price: 12000, stock: 3 }],
    });
    const scarceVid = String(scarce.variants[0]._id);

    const agent = await registerAgent('cartconc@example.com');
    const results = await Promise.all(
      Array.from({ length: 8 }, () => agent.post('/api/v1/cart/items').send({ variantId: scarceVid, qty: 1 })),
    );

    const okCount = results.filter((r) => r.status === 200).length;
    const conflictCount = results.filter((r) => r.status === 409).length;
    expect(okCount).toBe(3);
    expect(conflictCount).toBe(5);

    const cart = await agent.get('/api/v1/cart').expect(200);
    expect(cart.body.data.items).toHaveLength(1);
    expect(cart.body.data.items[0].qty).toBe(3);
  });
});
