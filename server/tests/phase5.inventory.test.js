import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, currentStock, movementsFor, pickLoose, pickPackaged, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import {
  change,
  reconcileAll,
  reconcileVariant,
  reserveOrderLines,
  restoreOrderLines,
  withInventoryTransaction,
} from '../src/services/inventory.service.js';

let app;
const oid = () => String(new mongoose.Types.ObjectId());

beforeAll(async () => {
  app = await setupTestApp();
  await InventoryMovement.init();
  await Product.init();
}, 120_000);
afterAll(teardown);

const settle = (promises) => Promise.allSettled(promises);
const codeOf = (r) => r.reason?.code;

describe('packaged stock — concurrency, no overselling', () => {
  it('20 parallel order decrements against stock 5: exactly 5 succeed, stock 0, ledger reconciles', async () => {
    const { variantId } = await pickPackaged(0);
    await setStock(variantId, 5);
    const results = await settle(
      Array.from({ length: 20 }, (_, i) =>
        change({ variantId, delta: -1, reason: 'order_placed', reference: `T-CONC-${i}`, actor: { type: 'customer' } }),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(5);
    expect(failed).toHaveLength(15);
    expect(failed.every((r) => codeOf(r) === 'INSUFFICIENT_STOCK' && r.reason.status === 409)).toBe(true);
    expect(failed[0].reason.params).toMatchObject({ available: 0, unit: 'pack' });
    expect(await currentStock(variantId)).toBe(0);

    const placed = (await movementsFor(variantId)).filter((m) => m.reason === 'order_placed');
    expect(placed).toHaveLength(5);
    expect(placed.every((m) => m.newStock >= 0 && m.kind === 'packaged' && m.stockUnit === 'pack')).toBe(true);
    const report = await reconcileVariant(variantId);
    expect(report).toMatchObject({ ok: true, currentStock: 0, issues: [] });
    expect(report.baseline + report.sumDelta).toBe(0);
  }, 120_000);

  it('concurrent admin adjustments (setTo + delta mix) stay consistent and reconcile', async () => {
    const { variantId } = await pickPackaged(1);
    await setStock(variantId, 50);
    const admin = { type: 'system' };
    const ops = [
      ...Array.from({ length: 6 }, () => change({ variantId, delta: 3, reason: 'restock', actor: admin })),
      ...Array.from({ length: 6 }, (_, i) => change({ variantId, delta: -2, reason: 'order_placed', reference: `T-MIX-${i}`, actor: { type: 'customer' } })),
      change({ variantId, setTo: 40, reason: 'restock', actor: admin }),
      change({ variantId, setTo: 25, reason: 'restock', actor: admin }),
    ];
    const results = await settle(ops);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const ms = await movementsFor(variantId);
    const final = await currentStock(variantId);
    expect(ms.at(-1).newStock).toBe(final);
    expect(final).toBeGreaterThanOrEqual(0);
    // setTo movements record the exact value they replaced
    for (const m of ms.filter((x) => x.reason === 'restock' && [40, 25].includes(x.newStock))) {
      expect(m.previousStock + m.delta).toBe(m.newStock);
    }
    expect((await reconcileVariant(variantId)).ok).toBe(true);
  }, 120_000);
});

describe('negative stock prevention', () => {
  it('rejects a decrement larger than stock, a negative setTo, and a direct negative write', async () => {
    const { variantId, productId } = await pickPackaged(2);
    await setStock(variantId, 3);
    const err = await change({ variantId, delta: -4, reason: 'order_placed', reference: 'T-NEG', actor: { type: 'customer' } }).catch((e) => e);
    expect(err).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', params: { available: 3, unit: 'pack' } });
    expect((await change({ variantId, setTo: -1, reason: 'restock', actor: { type: 'system' } }).catch((e) => e)).code).toBe('STOCK_VALUE_INVALID');
    for (const bad of [0, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN, '1']) {
      expect((await change({ variantId, delta: bad, reason: 'restock', actor: { type: 'system' } }).catch((e) => e)).code).toBe('STOCK_DELTA_INVALID');
    }
    const doc = await Product.findById(productId);
    doc.variants.id(variantId).stock = -1;
    await expect(doc.save()).rejects.toThrow();
    expect(await currentStock(variantId)).toBe(3);
  });

  it('rejects stock above the maximum', async () => {
    const { variantId } = await pickPackaged(2);
    await setStock(variantId, 9_999_999);
    const err = await change({ variantId, delta: 2, reason: 'restock', actor: { type: 'system' } }).catch((e) => e);
    expect(err.code).toBe('STOCK_TOO_LARGE');
    await setStock(variantId, 3);
  });
});

describe('idempotency', () => {
  it('a retried key applies once and replays the original movement', async () => {
    const { variantId } = await pickPackaged(3);
    await setStock(variantId, 10);
    const input = { variantId, delta: -2, reason: 'order_placed', reference: 'T-IDEM-1', idempotencyKey: 'test:idem:1', actor: { type: 'customer' } };
    const first = await change(input);
    const second = await change(input);
    expect(first.replayed).toBe(false);
    expect(second).toMatchObject({ replayed: true, movementId: first.movementId, newStock: 8 });
    expect(await currentStock(variantId)).toBe(8);
    expect(await InventoryMovement.countDocuments({ idempotencyKey: 'test:idem:1' })).toBe(1);
  });

  it('10 parallel requests with one key change stock once', async () => {
    const { variantId } = await pickPackaged(3);
    await setStock(variantId, 10);
    const input = { variantId, delta: -3, reason: 'order_placed', reference: 'T-IDEM-2', idempotencyKey: 'test:idem:parallel', actor: { type: 'customer' } };
    const results = await settle(Array.from({ length: 10 }, () => change(input)));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(results.filter((r) => !r.value.replayed)).toHaveLength(1);
    expect(await currentStock(variantId)).toBe(7);
    expect(await InventoryMovement.countDocuments({ idempotencyKey: 'test:idem:parallel' })).toBe(1);
    expect((await reconcileVariant(variantId)).ok).toBe(true);
  }, 60_000);

  it('the same key for a different change is refused', async () => {
    const { variantId } = await pickPackaged(3);
    const err = await change({ variantId, delta: -1, reason: 'order_placed', reference: 'T-IDEM-1', idempotencyKey: 'test:idem:1', actor: { type: 'customer' } }).catch((e) => e);
    expect(err).toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});

describe('transactions', () => {
  it('rolls back the stock change and the movement when the transaction aborts', async () => {
    const { variantId } = await pickPackaged(4);
    await setStock(variantId, 12);
    const before = await InventoryMovement.countDocuments({ variantId });
    await expect(
      withInventoryTransaction(async (session) => {
        await change({ variantId, delta: -5, reason: 'order_placed', reference: 'T-RB', actor: { type: 'customer' } }, { session });
        throw new Error('simulated failure after the stock change');
      }),
    ).rejects.toThrow('simulated failure');
    expect(await currentStock(variantId)).toBe(12);
    expect(await InventoryMovement.countDocuments({ variantId })).toBe(before);
  });

  it('a multi-line order reservation is all-or-nothing', async () => {
    const a = await pickPackaged(5);
    const b = await pickPackaged(6);
    await setStock(a.variantId, 10);
    await setStock(b.variantId, 1);
    const orderId = oid();
    await expect(
      withInventoryTransaction((session) =>
        reserveOrderLines(
          [
            { variantId: a.variantId, qty: 4, kind: 'packaged', stockUnit: 'pack' },
            { variantId: b.variantId, qty: 2, kind: 'packaged', stockUnit: 'pack' },
          ],
          { orderId, session },
        ),
      ),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect(await currentStock(a.variantId)).toBe(10);
    expect(await currentStock(b.variantId)).toBe(1);
    expect(await InventoryMovement.countDocuments({ order: orderId })).toBe(0);
  });
});

describe('loose products — same atomic path, integer base units', () => {
  it('10 parallel 500 g orders against 2000 g: exactly 4 succeed, movements in grams reconcile', async () => {
    const { variantId, variant } = await pickLoose(0);
    expect(variant.loose.baseUnit).toBe('g');
    await setStock(variantId, 2000);
    const results = await settle(
      Array.from({ length: 10 }, (_, i) =>
        change({ variantId, delta: -500, reason: 'order_placed', reference: `T-LOOSE-${i}`, actor: { type: 'customer' } }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected.every((r) => codeOf(r) === 'INSUFFICIENT_STOCK' && r.reason.params.unit === 'g')).toBe(true);
    expect(await currentStock(variantId)).toBe(0);
    const placed = (await movementsFor(variantId)).filter((m) => m.reason === 'order_placed');
    expect(placed.every((m) => m.kind === 'loose' && m.stockUnit === 'g' && m.delta === -500)).toBe(true);
    expect((await reconcileVariant(variantId)).ok).toBe(true);
  }, 120_000);

  it('mixed 250/750 g orders never oversell: final = 2000 − Σsold', async () => {
    const { variantId } = await pickLoose(1);
    await setStock(variantId, 2000);
    const sizes = [750, 250, 750, 250, 750, 250, 750, 250, 750, 250];
    const results = await settle(
      sizes.map((qty, i) => change({ variantId, delta: -qty, reason: 'order_placed', reference: `T-MIXL-${i}`, actor: { type: 'customer' } })),
    );
    const sold = results.reduce((s, r, i) => s + (r.status === 'fulfilled' ? sizes[i] : 0), 0);
    expect(sold).toBeLessThanOrEqual(2000);
    expect(await currentStock(variantId)).toBe(2000 - sold);
    expect((await reconcileVariant(variantId)).ok).toBe(true);
  }, 120_000);

  it('order reservation counts a loose line as one sale; restore uses the snapshot exactly once', async () => {
    const { variantId, productId, variant } = await pickLoose(2);
    await setStock(variantId, 5000);
    const soldBefore = (await Product.findById(productId).lean()).soldCount;
    const orderId = oid();
    const lines = [{ variantId, qty: 750, kind: 'loose', stockUnit: variant.loose.baseUnit }];
    await withInventoryTransaction((session) => reserveOrderLines(lines, { orderId, session }));
    expect(await currentStock(variantId)).toBe(4250);
    expect((await Product.findById(productId).lean()).soldCount).toBe(soldBefore + 1);

    // Admin changes the step/display config after the order: restore still uses +750 g.
    await Product.updateOne({ _id: productId, 'variants._id': variantId }, { $set: { 'variants.$.loose.stepQty': 250, 'variants.$.loose.minQty': 250 } });

    // Cancellation and a retried cancellation (or a racing expiry) restore once.
    const r1 = await withInventoryTransaction((session) => restoreOrderLines(lines, { orderId, reason: 'order_cancelled', session }));
    const r2 = await withInventoryTransaction((session) => restoreOrderLines(lines, { orderId, reason: 'payment_expired', session }));
    expect(r1.status).toBe('restored');
    expect(r1.results[0].replayed).toBe(false);
    expect(r2.results[0].replayed).toBe(true);
    expect(await currentStock(variantId)).toBe(5000);
    expect((await Product.findById(productId).lean()).soldCount).toBe(soldBefore);
    const restoreMoves = await InventoryMovement.find({ order: orderId, delta: { $gt: 0 } }).lean();
    expect(restoreMoves).toHaveLength(1);
    expect(restoreMoves[0]).toMatchObject({ reason: 'order_cancelled', delta: 750, stockUnit: 'g', kind: 'loose' });
  });

  it('restore refuses to guess when the variant no longer matches the snapshot', async () => {
    const { variantId } = await pickPackaged(7);
    await setStock(variantId, 4);
    const orderId = oid();
    const outcome = await withInventoryTransaction((session) =>
      restoreOrderLines([{ variantId, qty: 750, kind: 'loose', stockUnit: 'g' }, { variantId: oid(), qty: 1, kind: 'packaged', stockUnit: 'pack' }], {
        orderId,
        session,
      }),
    );
    expect(outcome.status).toBe('failed');
    expect(outcome.failed.map((f) => f.code)).toEqual(['VARIANT_UNIT_MISMATCH', 'VARIANT_NOT_FOUND']);
    expect(await currentStock(variantId)).toBe(4);
  });
});

describe('weighing_variance (§21.4) — stock-only adjustment', () => {
  it('admin records a loose variance from a quantity string; note required; packaged and order-linked refused', async () => {
    const { agent, userId } = await registerAdmin(app);
    const { variantId } = await pickLoose(3);
    await setStock(variantId, 3000);

    const noNote = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send({ variantId, delta: '-150 g', reason: 'weighing_variance' });
    expect(noNote.status).toBe(400);
    expect(noNote.body.code).toBe('STOCK_NOTE_REQUIRED');

    const res = await agent
      .post('/api/v1/admin/inventory/adjust')
      .set('Origin', ORIGIN)
      .send({ variantId, delta: '-150 g', reason: 'weighing_variance', note: 'Stock count: spillage' })
      .expect(201);
    expect(res.body.data).toMatchObject({ previousStock: 3000, newStock: 2850, delta: -150, stockUnit: 'g', kind: 'loose' });
    const m = await InventoryMovement.findById(res.body.data.movementId).lean();
    expect(m).toMatchObject({ reason: 'weighing_variance', actorType: 'admin', note: 'Stock count: spillage' });
    expect(String(m.performedBy)).toBe(userId);
    expect(m.order).toBeUndefined();

    const wrongUnit = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send({ variantId, delta: '-1 piece', reason: 'weighing_variance', note: 'x' });
    expect(wrongUnit.body.code).toBe('QTY_UNIT_MISMATCH');

    const packaged = await pickPackaged(8);
    const pk = await agent
      .post('/api/v1/admin/inventory/adjust')
      .set('Origin', ORIGIN)
      .send({ variantId: packaged.variantId, delta: -1, reason: 'weighing_variance', note: 'x' });
    expect(pk.body.code).toBe('WEIGHING_VARIANCE_LOOSE_ONLY');

    const linked = await change({ variantId, delta: -10, reason: 'weighing_variance', note: 'x', orderId: oid(), actor: { type: 'admin', userId } }).catch((e) => e);
    expect(linked.code).toBe('WEIGHING_VARIANCE_NO_ORDER');
    const bySystem = await change({ variantId, delta: -10, reason: 'weighing_variance', note: 'x', actor: { type: 'system' } }).catch((e) => e);
    expect(bySystem.code).toBe('STOCK_ACTOR_INVALID');
    expect(await currentStock(variantId)).toBe(2850);
  });
});

describe('admin inventory API', () => {
  it('requires login (401) and the admin role (403)', async () => {
    const { variantId } = await pickPackaged(9);
    const anon = await (await import('supertest')).default(app).get('/api/v1/admin/inventory/low-stock');
    expect(anon.status).toBe(401);
    const { agent } = await registerAgent(app, 'cust');
    for (const [method, path, body] of [
      ['get', '/api/v1/admin/inventory/low-stock'],
      ['get', '/api/v1/admin/inventory/movements'],
      ['get', '/api/v1/admin/inventory/verify'],
      ['post', '/api/v1/admin/inventory/adjust', { variantId, delta: 5, reason: 'restock' }],
    ]) {
      const r = await agent[method](path).set('Origin', ORIGIN).send(body);
      expect(r.status).toBe(403);
    }
  });

  it('adjust (setTo, mark out of stock), movement history filters, verify', async () => {
    const { agent } = await registerAdmin(app);
    const { variantId, variant } = await pickPackaged(10);
    await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send({ variantId, setTo: 20, reason: 'restock' }).expect(201);
    await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send({ variantId, reason: 'mark_out_of_stock' }).expect(201);
    expect(await currentStock(variantId)).toBe(0);
    const bad = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send({ variantId, delta: 1, reason: 'order_placed' });
    expect(bad.status).toBe(400); // customers' order reasons are not admin reasons
    const evil = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', 'https://evil.example').send({ variantId, delta: 1, reason: 'restock' });
    expect(evil.status).toBe(403);

    const hist = await agent.get(`/api/v1/admin/inventory/movements?sku=${variant.sku}`).expect(200);
    expect(hist.body.data.items.map((m) => m.reason).slice(0, 2)).toEqual(['mark_out_of_stock', 'restock']);
    const byReason = await agent.get(`/api/v1/admin/inventory/movements?variantId=${variantId}&reason=mark_out_of_stock`).expect(200);
    expect(byReason.body.data.total).toBe(1);

    const verify = await agent.get(`/api/v1/admin/inventory/verify?variantId=${variantId}`).expect(200);
    expect(verify.body.data.ok).toBe(true);
  });

  it('idempotency key on the adjust endpoint', async () => {
    const { agent } = await registerAdmin(app);
    const { variantId } = await pickPackaged(11);
    await setStock(variantId, 5);
    const body = { variantId, delta: 7, reason: 'restock', idempotencyKey: 'adjust-retry-0001' };
    const a = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send(body);
    const b = await agent.post('/api/v1/admin/inventory/adjust').set('Origin', ORIGIN).send(body);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.data.replayed).toBe(true);
    expect(await currentStock(variantId)).toBe(12);
  });
});

describe('ledger integrity', () => {
  it('movements are append-only', async () => {
    const m = await InventoryMovement.findOne().lean();
    await expect(InventoryMovement.updateOne({ _id: m._id }, { $set: { delta: 0 } })).rejects.toThrow('append-only');
    await expect(InventoryMovement.deleteOne({ _id: m._id })).rejects.toThrow('append-only');
  });

  it('every variant touched in this file reconciles: Σdelta == current − initial', async () => {
    const report = await reconcileAll();
    expect(report.problems).toEqual([]);
    expect(report.checked).toBeGreaterThan(10);
  });
});
