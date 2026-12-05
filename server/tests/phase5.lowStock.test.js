import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { movementsFor, pickLoose, pickPackaged, setStock } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { realtimeBus } from '../src/realtime/index.js';
import { change } from '../src/services/inventory.service.js';
import { effectiveThreshold, listLowStock } from '../src/services/lowStock.service.js';

beforeAll(async () => {
  await setupTestApp();
  await InventoryMovement.init();
}, 120_000);
afterAll(teardown);

/** Collects realtime emits (what Socket.IO would send) while a test runs. */
function capture() {
  const events = [];
  const fn = (e) => events.push(e);
  realtimeBus.on('emit', fn);
  return { events, stop: () => realtimeBus.off('emit', fn) };
}

describe('low-stock thresholds', () => {
  it('store default (packs): one inventory:low event exactly when stock crosses to ≤ 5', async () => {
    const { variantId } = await pickPackaged(20);
    await setStock(variantId, 7);
    const cap = capture();
    for (let i = 0; i < 4; i += 1) {
      await change({ variantId, delta: -1, reason: 'order_placed', reference: `LS-${i}`, actor: { type: 'customer' } });
    } // 7→6, 6→5 (cross), 5→4, 4→3
    cap.stop();
    const lows = cap.events.filter((e) => e.event === 'inventory:low');
    expect(lows).toHaveLength(1);
    expect(lows[0].room).toBe('admin');
    expect(lows[0].payload).toMatchObject({ variantId, stock: 5, threshold: 5, stockUnit: 'pack', status: 'low_stock' });
    expect(cap.events.filter((e) => e.event === 'stock:update')).toHaveLength(4);
    // restocking above and dropping again crosses again
    await setStock(variantId, 9);
    const cap2 = capture();
    await change({ variantId, delta: -6, reason: 'order_placed', reference: 'LS-X', actor: { type: 'customer' } });
    cap2.stop();
    expect(cap2.events.filter((e) => e.event === 'inventory:low')).toHaveLength(1);
  });

  it('per-variant threshold overrides the store default', async () => {
    const { variantId, productId } = await pickPackaged(21);
    await Product.updateOne({ _id: productId, 'variants._id': variantId }, { $set: { 'variants.$.lowStockThreshold': 12 } });
    await setStock(variantId, 15);
    const cap = capture();
    await change({ variantId, delta: -3, reason: 'order_placed', reference: 'LS-V', actor: { type: 'customer' } });
    cap.stop();
    expect(cap.events.find((e) => e.event === 'inventory:low')?.payload).toMatchObject({ stock: 12, threshold: 12 });
  });

  it('loose thresholds are compared in grams against the loose default, and the store default is respected', async () => {
    const { variantId, variant } = await pickLoose(4);
    expect(effectiveThreshold({ ...variant, lowStockThreshold: null })).toBe(2000);
    await setStock(variantId, 2500);
    const cap = capture();
    await change({ variantId, delta: -600, reason: 'order_placed', reference: 'LS-L', actor: { type: 'customer' } }); // 2500 g → 1900 g
    cap.stop();
    expect(cap.events.find((e) => e.event === 'inventory:low')?.payload).toMatchObject({ stock: 1900, threshold: 2000, stockUnit: 'g', kind: 'loose' });

    const rows = await listLowStock();
    const row = rows.find((r) => r.variantId === variantId);
    expect(row).toMatchObject({ stock: 1900, stockUnit: 'g', threshold: 2000, status: 'low_stock', usesStoreDefault: true });
    expect(row.stockLabel).toMatch(/^1\.9 kg$/);

    // Store owner lowers the loose default to 1 kg: 1.9 kg is no longer low.
    const s = await StoreSettings.get();
    s.defaultLooseLowStock.g = 1000;
    await s.save();
    expect((await listLowStock()).some((r) => r.variantId === variantId)).toBe(false);
    s.defaultLooseLowStock.g = 2000;
    await s.save();
  });

  it('low-stock list puts out-of-stock first and can exclude it', async () => {
    const { variantId } = await pickPackaged(22);
    await setStock(variantId, 0);
    const all = await listLowStock();
    expect(all[0].stock).toBe(0);
    expect(all.find((r) => r.variantId === variantId)?.status).toBe('out_of_stock');
    expect((await listLowStock({ includeOutOfStock: false })).some((r) => r.variantId === variantId)).toBe(false);
  });
});

describe('movements carry kind/stockUnit snapshots', () => {
  it('every movement in this file has a valid unit for its kind', async () => {
    const all = await InventoryMovement.find().lean();
    expect(all.length).toBeGreaterThan(0);
    for (const m of all) {
      if (m.kind === 'packaged') expect(m.stockUnit).toBe('pack');
      else expect(['g', 'ml', 'piece']).toContain(m.stockUnit);
    }
    const { variantId } = await pickLoose(4);
    expect((await movementsFor(variantId)).every((m) => m.kind === 'loose')).toBe(true);
  });
});
