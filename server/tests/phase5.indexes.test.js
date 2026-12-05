import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { pickPackaged, setStock } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { Review } from '../src/models/Review.js';
import { InventoryMovement, byIdempotencyKey, byOrder } from '../src/models/InventoryMovement.js';

beforeAll(async () => {
  await setupTestApp();
  await Promise.all([Product.syncIndexes(), Review.syncIndexes(), InventoryMovement.syncIndexes()]);
}, 120_000);
afterAll(teardown);

const keysOf = async (model) => (await model.collection.indexes()).map((i) => JSON.stringify(i.key));

/** All stages of the winning plan, flattened. */
function stages(plan, out = []) {
  if (!plan || typeof plan !== 'object') return out;
  if (plan.stage) out.push({ stage: plan.stage, indexName: plan.indexName });
  for (const k of ['inputStage', 'queryPlan']) stages(plan[k], out);
  for (const s of plan.inputStages || []) stages(s, out);
  return out;
}
async function planOf(query) {
  const ex = await query.explain('queryPlanner');
  const winning = ex.queryPlanner?.winningPlan ?? ex[0]?.queryPlanner?.winningPlan;
  return stages(winning);
}
const usesIndex = (st, name) => st.some((s) => s.stage === 'IXSCAN' && (!name || s.indexName === name)) && !st.some((s) => s.stage === 'COLLSCAN');

describe('index audit', () => {
  it('InventoryMovement has exactly the indexes its queries need', async () => {
    expect((await keysOf(InventoryMovement)).sort()).toEqual(
      [
        '{"_id":1}',
        '{"product":1,"variantId":1,"createdAt":-1}',
        '{"variantId":1,"stockVersion":1}',
        '{"reason":1,"createdAt":-1}',
        '{"order":1}',
        '{"idempotencyKey":1}',
      ].sort(),
    );
  });

  it('Review has no redundant single-field product index; Product gains variants._id', async () => {
    const rk = await keysOf(Review);
    expect(rk).not.toContain('{"product":1}');
    expect(rk).toContain('{"product":1,"isPublished":1,"createdAt":-1}');
    expect(rk).toContain('{"user":1,"product":1}');
    expect(await keysOf(Product)).toContain('{"variants._id":1}');
  });

  it('hot queries use an index, not a collection scan', async () => {
    const { variantId, productId } = await pickPackaged(50);
    await setStock(variantId, 77);
    const vid = new mongoose.Types.ObjectId(variantId);
    const pid = new mongoose.Types.ObjectId(productId);

    expect(usesIndex(await planOf(Product.find({ 'variants._id': vid })), 'variants._id_1')).toBe(true);
    expect(usesIndex(await planOf(InventoryMovement.find({ variantId: vid }).sort({ stockVersion: 1 })), 'variantId_1_stockVersion_1')).toBe(true);
    expect(usesIndex(await planOf(InventoryMovement.find({ product: pid, variantId: vid }).sort({ createdAt: -1 })))).toBe(true);
    expect(usesIndex(await planOf(InventoryMovement.find({ reason: 'restock' }).sort({ createdAt: -1 })), 'reason_1_createdAt_-1')).toBe(true);
    expect(usesIndex(await planOf(InventoryMovement.find(byIdempotencyKey('k'))), 'idempotencyKey_1')).toBe(true);
    expect(usesIndex(await planOf(InventoryMovement.find(byOrder(new mongoose.Types.ObjectId()))), 'order_1')).toBe(true);
    // Why the helpers exist: a plain equality does not imply the partial filter and scans the collection.
    expect((await planOf(InventoryMovement.find({ idempotencyKey: 'k' }))).some((s) => s.stage === 'COLLSCAN')).toBe(true);
    expect(usesIndex(await planOf(Review.find({ product: pid, isPublished: true }).sort({ createdAt: -1 })))).toBe(true);
    expect(usesIndex(await planOf(Review.find({ user: new mongoose.Types.ObjectId(), product: pid })), 'user_1_product_1')).toBe(true);
  });

  it('uniqueness: idempotency key and {variantId, stockVersion}; nulls do not collide', async () => {
    const base = {
      product: new mongoose.Types.ObjectId(),
      variantId: new mongoose.Types.ObjectId(),
      sku: 'IDX-TEST',
      productName: 'Index test',
      kind: 'packaged',
      stockUnit: 'pack',
      previousStock: 0,
      newStock: 1,
      delta: 1,
      reason: 'restock',
      actorType: 'system',
    };
    await InventoryMovement.create({ ...base, stockVersion: 1, idempotencyKey: 'idx:unique:1' });
    await expect(InventoryMovement.create({ ...base, stockVersion: 2, idempotencyKey: 'idx:unique:1' })).rejects.toThrow(/E11000/);
    await expect(InventoryMovement.create({ ...base, stockVersion: 1 })).rejects.toThrow(/E11000/);
    // many movements without a key or an order are fine (partial indexes)
    await InventoryMovement.create({ ...base, stockVersion: 2 });
    await InventoryMovement.create({ ...base, stockVersion: 3 });
    expect(await InventoryMovement.countDocuments({ sku: 'IDX-TEST' })).toBe(3);
  });

  it('newStock must equal previousStock + delta (schema guard)', async () => {
    await expect(
      InventoryMovement.create({
        product: new mongoose.Types.ObjectId(),
        variantId: new mongoose.Types.ObjectId(),
        sku: 'BAD',
        productName: 'x',
        kind: 'packaged',
        stockUnit: 'pack',
        previousStock: 5,
        newStock: 9,
        delta: 1,
        stockVersion: 1,
        reason: 'restock',
        actorType: 'system',
      }),
    ).rejects.toThrow(/previousStock \+ delta/);
  });
});
