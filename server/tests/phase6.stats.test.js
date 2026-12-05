// Phase 6.1 — admin overview numbers (GET /api/v1/admin/stats). Expected values are hand-computed from the
// fixture table below, not from the code under test.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { registerAdmin, registerAgent } from './phase5.helpers.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { listLowStock } from '../src/services/lowStock.service.js';
import { getAdminStats, zonedDayStart } from '../src/services/adminStats.service.js';

// "Now" for every test: 5 Dec 2026, 15:30 IST. Today (IST) starts 4 Dec 18:30 UTC.
const NOW = new Date('2026-12-05T10:00:00.000Z');
const TODAY_START = '2026-12-04T18:30:00.000Z';

let app;
let admin;
let seq = 0;

/** A schema-valid order inserted with an exact createdAt (timestamps would overwrite it on create). */
async function insertOrder({ createdAt, status, method, payStatus = 'pending', grandTotal, refund, cancelReason }) {
  seq += 1;
  const doc = new Order({
    orderId: `MKS-TEST-${String(seq).padStart(4, '0')}`,
    user: new mongoose.Types.ObjectId(),
    idempotencyKey: `stats-test-${seq}`,
    items: [
      {
        product: new mongoose.Types.ObjectId(),
        variantId: new mongoose.Types.ObjectId(),
        sku: `SKU-${seq}`,
        name: 'Test item',
        stockUnit: 'pack',
        qty: 1,
        price: grandTotal,
        mrp: grandTotal,
        lineTotal: grandTotal,
        lineMrp: grandTotal,
      },
    ],
    shippingAddress: { name: 'Asha', phone: '9876543210', line1: 'Lane 1', city: 'Indore', pincode: '452001' },
    deliveryMethod: 'home_delivery',
    deliverySlot: { date: '2026-12-05', windowId: 'morning', label: 'Morning' },
    pricing: { itemsTotal: grandTotal, mrpTotal: grandTotal, deliveryFee: 0, grandTotal },
    payment: { method, status: payStatus },
    status,
    ...(refund ? { refund } : {}),
    ...(cancelReason ? { cancellation: { reasonCode: cancelReason, actorType: cancelReason.startsWith('payment') ? 'system' : 'admin' } } : {}),
  });
  await doc.validate();
  const raw = doc.toObject();
  await Order.collection.insertOne({ ...raw, createdAt: new Date(createdAt), updatedAt: new Date(createdAt) });
  return raw;
}

const T = '2026-12-05T05:00:00.000Z'; // 10:30 IST today

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
}, 180_000);
afterAll(teardown);

describe('zonedDayStart (IST day boundaries)', () => {
  it('today starts at 18:30 UTC the previous calendar day', () => {
    expect(zonedDayStart('Asia/Kolkata', NOW, 0).toISOString()).toBe(TODAY_START);
    expect(zonedDayStart('Asia/Kolkata', NOW, 6).toISOString()).toBe('2026-11-28T18:30:00.000Z');
  });
  it('just after IST midnight belongs to the new day', () => {
    expect(zonedDayStart('Asia/Kolkata', new Date('2026-12-04T18:31:00Z'), 0).toISOString()).toBe(TODAY_START);
    expect(zonedDayStart('Asia/Kolkata', new Date('2026-12-04T18:29:00Z'), 0).toISOString()).toBe('2026-12-03T18:30:00.000Z');
  });
});

describe('GET /admin/stats — access and validation', () => {
  it('401 without a session, 403 for a customer, 200 for an admin', async () => {
    expect((await request(app).get('/api/v1/admin/stats')).status).toBe(401);
    const c = await registerAgent(app, 'statscust');
    expect((await c.agent.get('/api/v1/admin/stats')).status).toBe(403);
    expect((await admin.agent.get('/api/v1/admin/stats')).status).toBe(200);
  });

  it('rejects an unknown range and unknown query keys with 400', async () => {
    const bad = await admin.agent.get('/api/v1/admin/stats?range=forever');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    expect((await admin.agent.get('/api/v1/admin/stats?range=today&userId=x')).status).toBe(400);
  });
});

describe('empty order book', () => {
  it('returns zeros (not null/NaN) and integer paise', async () => {
    const s = await getAdminStats({ range: 'today', now: NOW });
    expect(s.orders).toMatchObject({ placed: 0, cancelled: 0, awaitingOnlinePayment: 0, paymentNotCompleted: 0 });
    expect(s.revenue).toEqual({ orderCount: 0, grossPaise: 0, refundedPaise: 0, netPaise: 0 });
    expect(s.queue).toEqual({ toConfirm: 0, toPack: 0, packed: 0, outForDelivery: 0, refundsNeedingAttention: 0 });
    expect(Object.values(s.orders.byStatus).every((n) => n === 0)).toBe(true);
    expect(s.from).toBe(TODAY_START);
    expect(s.timezone).toBe('Asia/Kolkata');
  });
});

describe('with fixture orders', () => {
  beforeAll(async () => {
    // Today (IST)                                                                     placed  revenue(gross / refunded)
    await insertOrder({ createdAt: T, status: 'Confirmed', method: 'razorpay', payStatus: 'paid', grandTotal: 25000 }); // A ✓ 25000
    await insertOrder({ createdAt: T, status: 'Delivered', method: 'cod', grandTotal: 30050 }); //                         B ✓ 30050
    await insertOrder({ createdAt: T, status: 'Pending', method: 'cod', grandTotal: 40000 }); //                           C ✓ — (COD not delivered)
    await insertOrder({ //                                                                                                 D ✓ 20000 / 20000, cancelled
      createdAt: T, status: 'Cancelled', method: 'razorpay', payStatus: 'refunded', grandTotal: 20000, cancelReason: 'out_of_stock',
      refund: { status: 'processed', amount: 20000, mode: 'razorpay' },
    });
    await insertOrder({ //                                                                                                 E ✓ 50000 / 10000
      createdAt: T, status: 'Delivered', method: 'razorpay', payStatus: 'partially_refunded', grandTotal: 50000,
      refund: { status: 'processed', amount: 10000, mode: 'manual' },
    });
    await insertOrder({ createdAt: T, status: 'pending_payment', method: 'razorpay', grandTotal: 99900 }); //              F ✗ awaiting payment
    await insertOrder({ //                                                                                                 G ✗ payment never completed
      createdAt: T, status: 'Cancelled', method: 'razorpay', payStatus: 'failed', grandTotal: 88800, cancelReason: 'payment_timeout',
    });
    await insertOrder({ createdAt: '2026-12-04T18:31:00Z', status: 'Delivered', method: 'cod', grandTotal: 21000 }); //   I ✓ 21000 (00:01 IST today)
    await insertOrder({ //                                                                                                 K ✓ 15000 / 0 (refund failed), cancelled
      createdAt: T, status: 'Cancelled', method: 'razorpay', payStatus: 'paid', grandTotal: 15000, cancelReason: 'customer_request',
      refund: { status: 'failed', amount: 15000, mode: 'razorpay', failureReason: 'test' },
    });
    // Yesterday (IST 23:59) — only in 7d / 30d
    await insertOrder({ createdAt: '2026-12-04T18:29:00Z', status: 'Out for Delivery', method: 'razorpay', payStatus: 'paid', grandTotal: 26000 }); // H
    // 40 days ago — outside every range, but still in the current queue
    await insertOrder({ createdAt: '2026-10-26T05:00:00Z', status: 'Packed', method: 'cod', grandTotal: 33300 }); // Z
    // A future-dated order (clock skew) is outside "until now"
    await insertOrder({ createdAt: '2026-12-05T11:00:00Z', status: 'Pending', method: 'cod', grandTotal: 77700 });
  });

  it('today: exact counts and paise sums', async () => {
    const s = await getAdminStats({ range: 'today', now: NOW });
    expect(s.orders.placed).toBe(7); // A B C D E I K
    expect(s.orders.cancelled).toBe(2); // D K (G is a payment that never completed)
    expect(s.orders.awaitingOnlinePayment).toBe(1); // F
    expect(s.orders.paymentNotCompleted).toBe(1); // G
    expect(s.orders.byStatus).toMatchObject({ Pending: 1, Confirmed: 1, Delivered: 3, Cancelled: 3, pending_payment: 1 });
    expect(s.revenue).toEqual({
      orderCount: 6, // A B D E I K
      grossPaise: 25000 + 30050 + 20000 + 50000 + 21000 + 15000, // 161050
      refundedPaise: 20000 + 10000, // processed only
      netPaise: 161050 - 30000,
    });
  });

  it('order count and revenue are different numbers (a COD order not yet delivered is an order, not revenue)', async () => {
    const s = await getAdminStats({ range: 'today', now: NOW });
    expect(s.orders.placed).not.toBe(s.revenue.orderCount);
  });

  it('7d includes yesterday-IST orders; 30d excludes 40-day-old orders', async () => {
    const week = await getAdminStats({ range: '7d', now: NOW });
    expect(week.orders.placed).toBe(8);
    expect(week.revenue.grossPaise).toBe(161050 + 26000);
    const month = await getAdminStats({ range: '30d', now: NOW });
    expect(month.orders.placed).toBe(8); // Z (40 days old) is outside
    expect(month.from).toBe('2026-11-05T18:30:00.000Z');
  });

  it('queue counts are current totals, independent of the range', async () => {
    const s = await getAdminStats({ range: 'today', now: NOW });
    expect(s.queue).toEqual({
      toConfirm: 2, // C + the future-dated Pending order
      toPack: 1, // A
      packed: 1, // Z
      outForDelivery: 1, // H
      refundsNeedingAttention: 1, // K (failed)
    });
  });

  it('all money values are safe integers', async () => {
    for (const range of ['today', '7d', '30d']) {
      const { revenue } = await getAdminStats({ range, now: NOW });
      for (const v of Object.values(revenue)) expect(Number.isSafeInteger(v)).toBe(true);
    }
  });

  it('the HTTP response carries the same numbers and no customer data', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    let res;
    try {
      res = await admin.agent.get('/api/v1/admin/stats?range=today');
    } finally {
      vi.useRealTimers();
    }
    expect(res.status).toBe(200);
    expect(res.body.data.revenue.grossPaise).toBe(161050);
    const text = JSON.stringify(res.body);
    for (const forbidden of ['email', 'phone', 'password', 'address', 'token', 'Asha', '9876543210', 'pincode']) {
      expect(text).not.toContain(forbidden);
    }
  });
});

describe('catalogue and customer counts', () => {
  it('match independent counts over the seeded catalogue', async () => {
    const products = await Product.find({}).lean();
    const active = products.filter((p) => p.isActive);
    const expected = {
      active: active.length,
      inactive: products.length - active.length,
      missingHindi: products.filter((p) => !p.nameHi).length,
      missingImage: products.filter((p) => !p.images?.length || !p.images[0].url).length,
      outOfStockVariants: active.flatMap((p) => p.variants).filter((v) => v.isActive && v.stock === 0).length,
      lowStockVariants: (await listLowStock({ limit: 100_000 })).length,
    };
    const s = await getAdminStats({ range: 'today', now: NOW });
    expect(s.products).toEqual(expected);
    expect(s.products.active).toBeGreaterThan(0);
  });

  it('removing a Hindi name shows up in missingHindi straight away', async () => {
    const before = await getAdminStats({ range: 'today', now: NOW });
    const p = await Product.findOne({ isActive: true, nameHi: { $ne: '' } }).lean();
    await Product.collection.updateOne({ _id: p._id }, { $set: { nameHi: '' } });
    const after = await getAdminStats({ range: 'today', now: NOW });
    expect(after.products.missingHindi).toBe(before.products.missingHindi + 1);
  });

  it('customers: total and new in range exclude admins', async () => {
    const customers = await User.countDocuments({ role: 'customer' });
    const s = await getAdminStats({ range: '30d', now: new Date() });
    expect(s.customers.total).toBe(customers);
    expect(s.customers.newInRange).toBe(customers); // all test customers were created just now
  });
});

describe('read-only', () => {
  it('calling stats changes no documents', async () => {
    const snapshot = async () => ({
      orders: await Order.find({}, { updatedAt: 1, status: 1 }).sort({ _id: 1 }).lean(),
      products: await Product.find({}, { updatedAt: 1 }).sort({ _id: 1 }).lean(),
      users: await User.find({}, { updatedAt: 1 }).sort({ _id: 1 }).lean(),
    });
    const before = await snapshot();
    await admin.agent.get('/api/v1/admin/stats?range=30d');
    expect(await snapshot()).toEqual(before);
  });
});
