import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { migrateProducts } from '../src/scripts/migrate-rev3.js';

let app;
let sugarVariantId;
let oilVariantId;
let pohaVariantId;
let packedVariantId;
let presetsOnlyVariantId;
let oddRateVariantId;

beforeAll(async () => {
  app = await setupTestApp();

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarVariantId = String(sugar.variants[0]._id);

  const oil = await Product.findOne({ slug: 'loose-kachi-ghani-mustard-oil' }).lean();
  oilVariantId = String(oil.variants[0]._id);

  const poha = await Product.findOne({ slug: 'loose-poha' }).lean();
  pohaVariantId = String(poha.variants[0]._id);

  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  packedVariantId = String(atta.variants[0]._id);

  const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
  const created = await Product.create([
    {
      name: 'Presets Only Loose Dal',
      nameHi: 'प्रीसेट दाल',
      slug: 'presets-only-loose-dal',
      brand: 'Manshu Staples',
      category: cat._id,
      variants: [
        {
          kind: 'loose',
          label: '1 kg',
          unitValue: 1,
          unit: 'kg',
          sku: 'TEST-PRESETS-LOOSE',
          mrp: 12000,
          price: 12000,
          stock: 5000,
          loose: {
            baseUnit: 'g',
            displayUnit: 'kg',
            rate: { pricePaise: 12000, perQty: 1000 },
            minQty: 250,
            stepQty: 50,
            maxQty: 5000,
            presetQtys: [250, 500, 1000],
            allowCustomQty: false,
          },
        },
      ],
    },
    {
      name: 'Odd Rate Spice',
      nameHi: 'मसाला टेस्ट',
      slug: 'odd-rate-spice',
      brand: 'Manshu Staples',
      category: cat._id,
      variants: [
        {
          kind: 'loose',
          label: '1 kg',
          unitValue: 1,
          unit: 'kg',
          sku: 'TEST-ODD-LOOSE',
          mrp: 12345,
          price: 12345,
          stock: 5000,
          loose: {
            baseUnit: 'g',
            displayUnit: 'kg',
            rate: { pricePaise: 12345, perQty: 1000 },
            mrpRate: { pricePaise: 15000, perQty: 1000 },
            minQty: 100,
            stepQty: 50,
            maxQty: 50000,
            presetQtys: [250, 500, 1000],
            allowCustomQty: true,
          },
        },
      ],
    },
  ]);
  presetsOnlyVariantId = String(created[0].variants[0]._id);
  oddRateVariantId = String(created[1].variants[0]._id);
});

afterAll(teardown);

const quote = (body) => request(app).post('/api/v1/cart/line-quote').send(body);

describe('loose product catalogue DTOs', () => {
  it('exposes loose config, baseUnit stock, displayUnit rate and low-stock status', async () => {
    const res = await request(app).get('/api/v1/products/loose-pure-sugar').expect(200);
    const { product } = res.body.data;
    expect(product.nameHi).toBe('खुली शुद्ध चीनी');
    const v = product.variants[0];
    expect(v.kind).toBe('loose');
    expect(v.stockUnit).toBe('g');
    expect(v.price).toBe(5000);
    expect(v.unitPrice).toEqual({ per: 'kg', value: 5000 });
    expect(v.loose.presetQtys).toEqual([250, 500, 750, 1000, 2000, 5000]);

    // Loose Poha has 1800 g stock (< 2000 g loose default low-stock threshold)
    const pohaRes = await request(app).get('/api/v1/products/loose-poha').expect(200);
    expect(pohaRes.body.data.product.variants[0].stockStatus).toBe('low_stock');
    expect(pohaRes.body.data.product.variants[0].id).toBe(pohaVariantId);
  });

  it('supports mixed packaged + loose variants on the same product', async () => {
    const res = await request(app).get('/api/v1/products/chana-dal').expect(200);
    const kinds = res.body.data.product.variants.map((v) => v.kind);
    expect(kinds).toEqual(['packaged', 'loose']);
  });
});

describe('loose pricing & line-quote validation', () => {
  it('calculates fixed preset quantities accurately for ₹50/kg Sugar', async () => {
    const expected = [
      [250, 1250],
      [500, 2500],
      [750, 3750],
      [1000, 5000],
      [2000, 10000],
      [5000, 25000],
    ];
    for (const [qty, paise] of expected) {
      const res = await quote({ variantId: sugarVariantId, qty }).expect(200);
      expect(res.body.data).toMatchObject({ ok: true, qty, lineTotal: paise, kind: 'loose' });
    }
  });

  it('calculates custom quantities and volume (ml/L) accurately', async () => {
    const gRes = await quote({ variantId: sugarVariantId, qty: 1350 }).expect(200);
    expect(gRes.body.data).toMatchObject({ ok: true, qty: 1350, lineTotal: 6750, qtyLabel: '1.35 kg' });

    const mlRes = await quote({ variantId: oilVariantId, qty: 750 }).expect(200);
    expect(mlRes.body.data).toMatchObject({ ok: true, qty: 750, lineTotal: 12000, stockUnit: 'ml', qtyLabel: '750 ml' });
  });

  it('rounds half-up once per line with exact integer paise precision', async () => {
    // 250 × 12345 / 1000 = 3086.25 -> 3086 paise; MRP 250 × 15000 / 1000 = 3750
    const res = await quote({ variantId: oddRateVariantId, qty: 250 }).expect(200);
    expect(res.body.data).toMatchObject({ ok: true, lineTotal: 3086, lineMrp: 3750 });
  });

  it('ignores any client-supplied price and recalculates independently on the server', async () => {
    const res = await quote({ variantId: sugarVariantId, qty: 1000, price: 1, lineTotal: 1 }).expect(200);
    expect(res.body.data.lineTotal).toBe(5000);
  });

  it.each([0, -1, -250, 12.5, '500', '1e3', null, 1e20, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid non-safe-integer quantity %s with QTY_NOT_INTEGER',
    async (badQty) => {
      const res = await quote({ variantId: sugarVariantId, qty: badQty }).expect(400);
      expect(res.body.code).toBe('QTY_NOT_INTEGER');
    },
  );

  it('rejects quantities violating min, step, max, global ceiling and preset-only rules', async () => {
    const belowMin = await quote({ variantId: sugarVariantId, qty: 200 }).expect(400);
    expect(belowMin.body.code).toBe('QTY_BELOW_MIN');

    const badStep = await quote({ variantId: sugarVariantId, qty: 275 }).expect(400);
    expect(badStep.body.code).toBe('QTY_BAD_STEP');

    const aboveMax = await quote({ variantId: sugarVariantId, qty: 10050 }).expect(400);
    expect(aboveMax.body.code).toBe('QTY_ABOVE_MAX');

    const aboveGlobal = await quote({ variantId: oddRateVariantId, qty: 50050 }).expect(400);
    expect(aboveGlobal.body.code).toBe('QTY_ABOVE_MAX');

    const notPreset = await quote({ variantId: presetsOnlyVariantId, qty: 750 }).expect(400);
    expect(notPreset.body.code).toBe('QTY_NOT_PRESET');
  });

  it('flags insufficient stock without allowing overselling', async () => {
    // Loose Poha has 1800 g in stock, maxQty 5000 g
    const res = await quote({ variantId: pohaVariantId, qty: 2000 }).expect(200);
    expect(res.body.data).toMatchObject({
      ok: false,
      available: 1800,
      stockUnit: 'g',
      errors: [{ code: 'INSUFFICIENT_STOCK', params: { available: 1800, unit: 'g' } }],
    });
  });

  it('keeps packaged variant quotes working without regression', async () => {
    const res = await quote({ variantId: packedVariantId, qty: 2 }).expect(200);
    expect(res.body.data).toMatchObject({ ok: true, kind: 'packaged', qty: 2, lineTotal: 13200 });
  });
});

describe('schema guards and migration', () => {
  it('rejects invalid loose configs and >1 loose variant at Mongoose level', async () => {
    const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
    await expect(
      Product.create({
        name: 'Bad Loose',
        slug: 'bad-loose-product',
        category: cat._id,
        variants: [
          {
            kind: 'loose',
            label: '1 kg',
            unitValue: 1,
            unit: 'kg',
            sku: 'BAD-LOOSE-1',
            mrp: 1000,
            price: 1000,
            stock: 1000,
            loose: {
              baseUnit: 'g',
              displayUnit: 'l', // measure mismatch!
              rate: { pricePaise: 5000, perQty: 1000 },
              minQty: 250,
              stepQty: 50,
              maxQty: 5000,
              presetQtys: [250, 500],
            },
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      Product.create({
        name: 'Two Loose',
        slug: 'two-loose-product',
        category: cat._id,
        variants: [
          {
            kind: 'loose',
            label: '1 kg',
            unitValue: 1,
            unit: 'kg',
            sku: 'TWO-LOOSE-1',
            mrp: 5000,
            price: 5000,
            stock: 1000,
            loose: { baseUnit: 'g', displayUnit: 'kg', rate: { pricePaise: 5000, perQty: 1000 }, minQty: 250, stepQty: 50, maxQty: 5000, presetQtys: [250] },
          },
          {
            kind: 'loose',
            label: '1 kg',
            unitValue: 1,
            unit: 'kg',
            sku: 'TWO-LOOSE-2',
            mrp: 6000,
            price: 6000,
            stock: 1000,
            loose: { baseUnit: 'g', displayUnit: 'kg', rate: { pricePaise: 6000, perQty: 1000 }, minQty: 250, stepQty: 50, maxQty: 5000, presetQtys: [250] },
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('migrateProducts is idempotent across dry-run and apply', async () => {
    const dry = await migrateProducts({ apply: false, quiet: true });
    expect(dry.total).toBeGreaterThan(100);
    const applied = await migrateProducts({ apply: true, quiet: true });
    expect(applied.applied).toBe(true);
    const second = await migrateProducts({ apply: false, quiet: true });
    expect(second.updated).toBe(0);
  });
});
