/**
 * Phase 4 ⇄ Phase 5 integration: real order placement, cancellation and payment expiry (Phase 4 code)
 * running on the unified inventory engine (Phase 5). Checks what neither phase's own tests cover alone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAgent } from './phase5.helpers.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { Review } from '../src/models/Review.js';
import { realtimeBus } from '../src/realtime/index.js';
import { sweepExpiredPendingOrders } from '../src/services/expirySweep.service.js';
import { reconcileVariant, reserveStockInTxn, restoreOrderStockInTxn } from '../src/services/inventory.service.js';
import { runInOrderTxn } from '../src/services/order.service.js';

const ATTA = 'aashirvaad-shudh-chakki-atta';
const SUGAR = 'loose-pure-sugar';

let app;
let slot;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([InventoryMovement.init(), Review.init()]);
  const slots = await request(app).get('/api/v1/store/slots?method=home_delivery&pincode=110001').expect(200);
  slot = slots.body.data.slots.find((s) => s.dayOffset >= 1 && s.available);
  // Online orders need Razorpay configured; no gateway call is made in these tests.
  process.env.RAZORPAY_KEY_ID = 'rzp_test_integration';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_integration_secret';
}, 120_000);

afterAll(async () => {
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  await teardown();
});

const variantOf = async (slug) => {
  const p = await Product.findOne({ slug }).lean();
  return { productId: String(p._id), variantId: String(p.variants[0]._id), stock: p.variants[0].stock };
};
const stockOf = async (variantId) =>
  (await Product.findOne({ 'variants._id': variantId }, { 'variants.$': 1 }).lean()).variants[0].stock;

/** Collects realtime emits (what Socket.IO would send). */
function capture() {
  const events = [];
  const fn = (e) => events.push(e);
  realtimeBus.on('emit', fn);
  return { events, stop: () => realtimeBus.off('emit', fn) };
}

let customerN = 0;
async function customer() {
  customerN += 1;
  const c = await registerAgent(app, `int${customerN}`);
  const addr = await c.agent
    .post('/api/v1/users/me/addresses')
    .set('Origin', ORIGIN)
    .send({ label: 'Home', name: 'Integration Tester', phone: '9876543210', line1: '15 Station Road', city: 'Delhi', pincode: '110001', isDefault: true })
    .expect(201);
  return { ...c, addressId: addr.body.data.address.id };
}

async function placeOrder(c, lines, { paymentMethod = 'cod', key = `int-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` } = {}) {
  for (const [variantId, qty] of lines) {
    await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId, qty }).expect(200);
  }
  return c.agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({ deliveryMethod: 'home_delivery', addressId: c.addressId, slot: { date: slot.date, windowId: slot.windowId }, paymentMethod, idempotencyKey: key });
}

describe('order placement on the unified engine', () => {
  it('writes versioned, idempotent order_placed movements, reconciles, and publishes stock only after commit', async () => {
    const atta = await variantOf(ATTA);
    const sugar = await variantOf(SUGAR);
    const c = await customer();
    const cap = capture();
    const res = await placeOrder(c, [
      [atta.variantId, 3],
      [sugar.variantId, 500],
    ]);
    cap.stop();
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const order = res.body.data.order;

    expect(await stockOf(atta.variantId)).toBe(atta.stock - 3);
    expect(await stockOf(sugar.variantId)).toBe(sugar.stock - 500);

    const moves = await InventoryMovement.find({ order: order.id }).sort({ createdAt: 1 }).lean();
    expect(moves).toHaveLength(2);
    for (const [i, m] of moves.entries()) {
      expect(m).toMatchObject({ reason: 'order_placed', actorType: 'customer', idempotencyKey: `order:${order.id}:place:${i}` });
      expect(m.stockVersion).toBeGreaterThan(0);
    }
    expect(moves.find((m) => String(m.variantId) === sugar.variantId)).toMatchObject({ kind: 'loose', stockUnit: 'g', delta: -500 });

    for (const v of [atta, sugar]) expect((await reconcileVariant(v.variantId)).ok).toBe(true);

    const updates = cap.events.filter((e) => e.event === 'stock:update');
    expect(updates.map((e) => e.payload.variantId).sort()).toEqual([atta.variantId, sugar.variantId].sort());
    expect(updates.find((e) => e.payload.variantId === atta.variantId).payload.stock).toBe(atta.stock - 3);
  });

  it('a failed placement keeps Phase 4 error codes, rolls back every line, writes no movement and publishes nothing', async () => {
    const atta = await variantOf(ATTA);
    const sugar = await variantOf(SUGAR);
    const c = await customer();
    // Line 1 (sugar) reserves fine; line 2 (atta) fails, so line 1's reservation must roll back unseen.
    await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId: sugar.variantId, qty: 1000 }).expect(200);
    await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId: atta.variantId, qty: 3 }).expect(200);
    await Product.updateOne({ 'variants._id': atta.variantId }, { $set: { 'variants.$.stock': 2 } }); // sold out meanwhile
    const movesBefore = await InventoryMovement.countDocuments({ variantId: { $in: [atta.variantId, sugar.variantId] } });

    const cap = capture();
    const res = await c.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({ deliveryMethod: 'home_delivery', addressId: c.addressId, slot: { date: slot.date, windowId: slot.windowId }, paymentMethod: 'cod', idempotencyKey: 'int-fail-1' });
    cap.stop();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.params).toMatchObject({ available: 2, unit: 'pack', name: expect.any(String) });
    expect(await stockOf(atta.variantId)).toBe(2);
    expect(await stockOf(sugar.variantId)).toBe(sugar.stock);
    expect(await InventoryMovement.countDocuments({ variantId: { $in: [atta.variantId, sugar.variantId] } })).toBe(movesBefore);
    expect(cap.events.filter((e) => e.event === 'stock:update')).toEqual([]);
    expect(await Order.countDocuments({ idempotencyKey: 'int-fail-1' })).toBe(0);

    // Checkout's quote step usually refuses before the transaction; drive the reservation itself too:
    // line 1 is reserved inside the transaction, line 2 fails, the transaction aborts — no event may leak.
    const cap2 = capture();
    await expect(
      runInOrderTxn((session) =>
        reserveStockInTxn({
          orderObjectId: new mongoose.Types.ObjectId(),
          items: [
            { product: sugar.productId, variantId: sugar.variantId, qty: 250, kind: 'loose', stockUnit: 'g', name: 'Sugar' },
            { product: atta.productId, variantId: atta.variantId, qty: 3, kind: 'packaged', stockUnit: 'pack', name: 'Atta' },
          ],
          session,
        }),
      ),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    cap2.stop();
    expect(cap2.events.filter((e) => e.event === 'stock:update')).toEqual([]);
    expect(await stockOf(sugar.variantId)).toBe(sugar.stock);
    expect(await InventoryMovement.countDocuments({ variantId: { $in: [atta.variantId, sugar.variantId] } })).toBe(movesBefore);

    // The reservation succeeds but a later step of the order transaction fails (slot full, order number…):
    // the stock change rolls back and its event must never reach shoppers.
    const cap3 = capture();
    await expect(
      runInOrderTxn(async (session) => {
        await reserveStockInTxn({
          orderObjectId: new mongoose.Types.ObjectId(),
          items: [{ product: sugar.productId, variantId: sugar.variantId, qty: 250, kind: 'loose', stockUnit: 'g', name: 'Sugar' }],
          session,
        });
        throw new Error('slot booking failed');
      }),
    ).rejects.toThrow('slot booking failed');
    cap3.stop();
    expect(cap3.events.filter((e) => e.event === 'stock:update')).toEqual([]);
    expect(await stockOf(sugar.variantId)).toBe(sugar.stock);
    expect(await InventoryMovement.countDocuments({ variantId: sugar.variantId })).toBe(
      movesBefore - (await InventoryMovement.countDocuments({ variantId: atta.variantId })),
    );
    await Product.updateOne({ 'variants._id': atta.variantId }, { $set: { 'variants.$.stock': atta.stock } });
  });
});

describe('restoration: exactly once across cancellation and expiry', () => {
  it('customer cancellation racing the expiry sweep restores each line once', async () => {
    const atta = await variantOf(ATTA);
    const sugar = await variantOf(SUGAR);
    const c = await customer();
    const res = await placeOrder(
      c,
      [
        [atta.variantId, 3],
        [sugar.variantId, 250],
      ],
      { paymentMethod: 'razorpay' },
    );
    expect(res.status).toBe(201);
    const order = res.body.data.order;
    await Order.updateOne({ _id: order.id }, { $set: { 'payment.expiresAt': new Date(Date.now() - 60_000) } });

    const [cancel] = await Promise.all([
      c.agent.post(`/api/v1/orders/${order.orderId}/cancel`).set('Origin', ORIGIN).send({ reasonCode: 'changed_mind' }),
      sweepExpiredPendingOrders(),
      sweepExpiredPendingOrders(),
    ]);
    expect([200, 409]).toContain(cancel.status);

    const doc = await Order.findById(order.id).lean();
    expect(doc.status).toBe('Cancelled');
    expect(doc.stockRestoration.status).toBe('restored');
    const restores = await InventoryMovement.find({ order: order.id, delta: { $gt: 0 } }).lean();
    expect(restores).toHaveLength(2); // one per line, whichever path won
    expect(await stockOf(atta.variantId)).toBe(atta.stock);
    expect(await stockOf(sugar.variantId)).toBe(sugar.stock);

    // A second restore path that ignores the order status (e.g. a buggy admin action) is still a no-op:
    // every restore reason shares the key order:<id>:restore:<line>.
    const again = await runInOrderTxn((session) =>
      restoreOrderStockInTxn({ order: { _id: doc._id, orderId: doc.orderId, items: doc.items }, reason: 'payment_failed', actorType: 'system', session }),
    );
    expect(again).toMatchObject({ alreadyRestored: true, status: 'restored' });
    expect(await InventoryMovement.countDocuments({ order: order.id, delta: { $gt: 0 } })).toBe(2);
    expect(await stockOf(atta.variantId)).toBe(atta.stock);
    for (const v of [atta, sugar]) expect((await reconcileVariant(v.variantId)).ok).toBe(true);
  });

  it('does not guess when an option changed kind since the order: that line fails, the rest restores', async () => {
    const atta = await variantOf(ATTA);
    const sugar = await variantOf(SUGAR);
    const c = await customer();
    const res = await placeOrder(c, [
      [atta.variantId, 3],
      [sugar.variantId, 250],
    ]);
    expect(res.status).toBe(201);
    const order = res.body.data.order;

    // The admin turns the atta option into a loose item after the order (bypassing validation on purpose)
    await Product.collection.updateOne({ 'variants._id': (await Product.findOne({ slug: ATTA }).lean()).variants[0]._id }, { $set: { 'variants.0.kind': 'loose' } });
    try {
      const cancel = await c.agent.post(`/api/v1/orders/${order.orderId}/cancel`).set('Origin', ORIGIN).send({ reasonCode: 'changed_mind' });
      expect(cancel.status).toBe(200);
      const doc = await Order.findById(order.id).lean();
      expect(doc.status).toBe('Cancelled');
      expect(doc.stockRestoration.status).toBe('failed');
      expect(await stockOf(atta.variantId)).toBe(atta.stock - 3); // not guessed
      expect(await stockOf(sugar.variantId)).toBe(sugar.stock); // restored
    } finally {
      await Product.collection.updateOne({ slug: ATTA }, { $set: { 'variants.0.kind': 'packaged' } });
      await Product.updateOne({ 'variants._id': atta.variantId }, { $set: { 'variants.$.stock': atta.stock } });
    }
  });
});

describe('reviews use real delivered orders', () => {
  it('only a customer with a Delivered order containing the product can review it', async () => {
    const atta = await variantOf(ATTA);
    const sugar = await variantOf(SUGAR);
    const c = await customer();
    const other = await Product.findOne({ slug: { $nin: [ATTA, SUGAR] }, isActive: true }).lean();
    const res = await placeOrder(c, [
      [atta.variantId, 3],
      [sugar.variantId, 1000],
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const order = res.body.data.order;
    const post = (productId) => c.agent.post(`/api/v1/products/${productId}/reviews`).set('Origin', ORIGIN).send({ rating: 5 });

    expect((await post(atta.productId)).body.code).toBe('REVIEW_NOT_ELIGIBLE'); // placed, not delivered yet
    await Order.updateOne({ _id: order.id }, { $set: { status: 'Delivered' } });
    const ok = await post(atta.productId);
    expect(ok.status).toBe(201);
    expect(ok.body.data.verifiedPurchase).toBe(true);
    expect((await post(String(other._id))).body.code).toBe('REVIEW_NOT_ELIGIBLE'); // not in that order
  });
});
