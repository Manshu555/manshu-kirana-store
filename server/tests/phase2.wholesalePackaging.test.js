import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Category } from '../src/models/Category.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Product } from '../src/models/Product.js';
import { toProductDetailDTO } from '../src/services/catalog.service.js';
import { reconcileVariant, reserveStockInTxn, restoreOrderLines } from '../src/services/inventory.service.js';

let app;
let admin;
let retailCustomer;
let beveragesCat;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Product.init(), InventoryMovement.init()]);
  admin = await registerAdmin(app);
  retailCustomer = await registerAgent(app, 'p2w_retail');
  beveragesCat = await Category.create({
    name: 'Beverage Distribution',
    nameHi: 'पेय पदार्थ',
    slug: 'beverage-dist',
    isActive: true,
  });
});

afterAll(teardown);

beforeEach(async () => {
  await Product.deleteMany({});
  await InventoryMovement.collection.deleteMany({});
});

describe('Phase 2 — Wholesale packaging variants, tiered pricing & shared inventory', () => {
  it('creates multi-packaging variants with MOQ/tiers/crate links and gates wholesale pricing from retail catalog', async () => {
    const createRes = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Cola Beverage 750ml',
        nameHi: 'कोला 750ml',
        brand: 'Coca-Cola',
        category: String(beveragesCat._id),
        variants: [
          {
            kind: 'packaged',
            label: '750 ml Bottle',
            unitValue: 750,
            unit: 'ml',
            sku: 'COLA-750-BTL',
            mrp: 4500,
            price: 4000,
            stock: 60,
            sellingUnit: 'Bottle',
            packagingType: 'bottle',
            unitsPerPack: 1,
          },
          {
            kind: 'packaged',
            label: 'Crate (24 Bottles)',
            unitValue: 1,
            unit: 'crate',
            sku: 'COLA-750-CRT',
            mrp: 108000,
            price: 96000,
            stock: 0,
            wholesaleEnabled: true,
            sellingUnit: 'Crate',
            packagingType: 'crate',
            unitsPerPack: 24,
            minimumOrderQuantity: 2,
            quantityIncrement: 1,
            wholesalePrice: 88000,
            bulkPricingTiers: [
              { minQty: 5, pricePaise: 85000 },
              { minQty: 10, pricePaise: 82000 },
            ],
            stockSourceSku: 'COLA-750-BTL',
            returnablePackagingEnabled: true,
            crateDeposit: 5000,
          },
        ],
      })
      .expect(201);

    const p = createRes.body.data.product;
    expect(p.variants).toHaveLength(2);
    const bottle = p.variants.find((v) => v.sku === 'COLA-750-BTL');
    const crate = p.variants.find((v) => v.sku === 'COLA-750-CRT');
    expect(crate.stockSourceVariantId).toBe(bottle.id);
    // 60 bottles / 24 bottles per crate = 2 whole crates available
    expect(crate.effectiveStock).toBe(2);
    expect(crate.wholesalePrice).toBe(88000);
    expect(crate.bulkPricingTiers).toHaveLength(2);
    expect(crate.crateDeposit).toBe(5000);

    // Public catalog (unauthenticated or retail) never exposes wholesale prices/tiers
    const pubRes = await retailCustomer.agent.get(`/api/v1/products/${p.slug}`).expect(200);
    const pubCrate = pubRes.body.data.product.variants.find((v) => v.sku === 'COLA-750-CRT');
    expect(pubCrate.price).toBe(96000);
    expect(pubCrate.stock).toBe(2);
    expect(pubCrate.wholesalePrice).toBeUndefined();
    expect(pubCrate.bulkPricingTiers).toBeUndefined();

    // Wholesale-permitted DTO exposes wholesale prices/tiers cleanly
    const rawProduct = await Product.findById(p.id).populate('category').lean();
    const wholesaleDto = toProductDetailDTO(rawProduct, 5, undefined, { allowWholesale: true });
    const wsCrate = wholesaleDto.variants.find((v) => v.sku === 'COLA-750-CRT');
    expect(wsCrate.wholesalePrice).toBe(88000);
    expect(wsCrate.bulkPricingTiers).toEqual([
      { minQty: 5, pricePaise: 85000 },
      { minQty: 10, pricePaise: 82000 },
    ]);

    // Updating wholesale price/tiers via PATCH keeps retail price/mrp intact
    const patchRes = await admin.agent
      .patch(`/api/v1/admin/products/${p.id}/variants/${crate.id}/price`)
      .set('Origin', ORIGIN)
      .send({
        wholesalePrice: 87000,
        returnablePackagingEnabled: false,
        crateDeposit: 9999, // ignored because returnablePackagingEnabled is false
      })
      .expect(200);
    const updatedCrate = patchRes.body.data.product.variants.find((v) => v.sku === 'COLA-750-CRT');
    expect(updatedCrate.price).toBe(96000);
    expect(updatedCrate.wholesalePrice).toBe(87000);
    expect(updatedCrate.returnablePackagingEnabled).toBe(false);
    expect(updatedCrate.crateDeposit).toBe(0);
  });

  it('rejects non-ascending tiers, initial stock on linked variants, and direct stock edits on linked variants', async () => {
    await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Water Pouch Bundle',
        category: String(beveragesCat._id),
        variants: [
          {
            kind: 'packaged',
            label: 'Single Pack',
            sku: 'WTR-1',
            mrp: 1000,
            price: 1000,
            stock: 50,
          },
          {
            kind: 'packaged',
            label: 'Bulk Bundle',
            sku: 'WTR-10',
            mrp: 9000,
            price: 9000,
            stock: 5, // forbidden: linked variant cannot have separate initial stock
            unitsPerPack: 10,
            stockSourceSku: 'WTR-1',
          },
        ],
      })
      .expect(400);

    await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Bad Tiers Rice',
        category: String(beveragesCat._id),
        variants: [
          {
            kind: 'packaged',
            label: '25 kg Bag',
            unit: 'bag',
            sku: 'RICE-25',
            mrp: 150000,
            price: 140000,
            stock: 10,
            wholesaleEnabled: true,
            bulkPricingTiers: [
              { minQty: 10, pricePaise: 130000 },
              { minQty: 5, pricePaise: 135000 },
            ],
          },
        ],
      })
      .expect(400);

    const created = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Campa Bottle & Crate',
        category: String(beveragesCat._id),
        variants: [
          { kind: 'packaged', label: 'Bottle', unit: 'bottle', sku: 'CMP-BTL', mrp: 2000, price: 2000, stock: 48 },
          {
            kind: 'packaged',
            label: 'Crate (24)',
            unit: 'crate',
            sku: 'CMP-CRT',
            mrp: 48000,
            price: 45000,
            unitsPerPack: 24,
            stockSourceSku: 'CMP-BTL',
          },
        ],
      })
      .expect(201);
    const prod = created.body.data.product;
    const crate = prod.variants.find((v) => v.sku === 'CMP-CRT');

    // Direct admin stock adjustment on linked crate must be rejected cleanly
    const directRes = await admin.agent
      .patch(`/api/v1/admin/products/${prod.id}/variants/${crate.id}/stock`)
      .set('Origin', ORIGIN)
      .send({ delta: 5, reason: 'restock' })
      .expect(409);
    expect(directRes.body.code).toBe('SHARED_STOCK_CONTROLLED');
  });

  it('reserves and restores shared underlying bottle stock atomically across retail + wholesale concurrent orders', async () => {
    const created = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Shared Stock Beverage',
        category: String(beveragesCat._id),
        variants: [
          { kind: 'packaged', label: 'Bottle', unit: 'bottle', sku: 'SH-BTL', mrp: 4000, price: 3800, stock: 30 },
          {
            kind: 'packaged',
            label: 'Crate (24 Bottles)',
            unit: 'crate',
            sku: 'SH-CRT',
            mrp: 96000,
            price: 90000,
            wholesaleEnabled: true,
            unitsPerPack: 24,
            minimumOrderQuantity: 1,
            stockSourceSku: 'SH-BTL',
          },
        ],
      })
      .expect(201);
    const prod = created.body.data.product;
    const bottle = prod.variants.find((v) => v.sku === 'SH-BTL');
    const crate = prod.variants.find((v) => v.sku === 'SH-CRT');

    // Race: retail orders 10 bottles (leaves 20) vs wholesale orders 1 crate (needs 24).
    // Only ONE can succeed; stock can never go negative.
    const placeOrder = async (variantId, qty, allowWholesale) => {
      const s = await mongoose.startSession();
      try {
        await s.withTransaction(async () => {
          await reserveStockInTxn({
            orderObjectId: new mongoose.Types.ObjectId(),
            items: [{ product: prod.id, variantId, qty, kind: 'packaged', stockUnit: 'pack', name: prod.name }],
            actorType: 'customer',
            allowWholesale,
            session: s,
          });
        });
        return 'ok';
      } catch (e) {
        return e.code || e.message;
      } finally {
        await s.endSession();
      }
    };

    const [r1, r2] = await Promise.all([
      placeOrder(bottle.id, 10, false),
      placeOrder(crate.id, 1, true),
    ]);
    const outcomes = [r1, r2].sort();
    expect(outcomes).toEqual(['INSUFFICIENT_STOCK', 'ok']);

    // Now test exact reserve + restore on a deterministic 1-crate deduction (on fresh stock)
    const afterDoc = await Product.findById(prod.id).lean();
    const afterBottle = afterDoc.variants.find((v) => String(v._id) === bottle.id);
    const stockBeforeCrate = afterBottle.stock;

    // Ensure at least 24 bottles exist
    if (stockBeforeCrate < 24) {
      await admin.agent
        .patch(`/api/v1/admin/products/${prod.id}/variants/${bottle.id}/stock`)
        .set('Origin', ORIGIN)
        .send({ delta: 24, reason: 'restock' })
        .expect(200);
    }

    const preDoc = await Product.findById(prod.id).lean();
    const preStock = preDoc.variants.find((v) => String(v._id) === bottle.id).stock;

    const orderId = new mongoose.Types.ObjectId();
    const sRes = await mongoose.startSession();
    try {
      await sRes.withTransaction(async () => {
        await reserveStockInTxn({
          orderObjectId: orderId,
          items: [{ product: prod.id, variantId: crate.id, qty: 1, kind: 'packaged', stockUnit: 'pack', name: prod.name }],
          actorType: 'customer',
          allowWholesale: true,
          session: sRes,
        });
      });
    } finally {
      await sRes.endSession();
    }

    const midDoc = await Product.findById(prod.id).lean();
    expect(midDoc.variants.find((v) => String(v._id) === bottle.id).stock).toBe(preStock - 24);

    // Restore using shared-source snapshot fields
    const sRest = await mongoose.startSession();
    try {
      await sRest.withTransaction(async () => {
        const res = await restoreOrderLines(
          [
            {
              variantId: crate.id,
              sku: crate.sku,
              qty: 1,
              kind: 'packaged',
              stockUnit: 'pack',
              stockSourceVariantId: bottle.id,
              stockSourceKind: 'packaged',
              stockSourceUnit: 'pack',
              unitsPerPack: 24,
            },
          ],
          { orderId, reference: 'MKS-CRT-1', reason: 'order_cancelled', session: sRest },
        );
        expect(res.status).toBe('restored');
      });
    } finally {
      await sRest.endSession();
    }

    const finalDoc = await Product.findById(prod.id).lean();
    expect(finalDoc.variants.find((v) => String(v._id) === bottle.id).stock).toBe(preStock);

    // Full ledger reconciliation on shared base variant passes with zero issues
    const report = await reconcileVariant(bottle.id);
    expect(report.ok).toBe(true);
    expect(report.issues).toEqual([]);
  });
});
