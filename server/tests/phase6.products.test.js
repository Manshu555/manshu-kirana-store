import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Category } from '../src/models/Category.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { reconcileVariant } from '../src/services/inventory.service.js';
import { resetCloudinaryUploader, setCloudinaryUploader } from '../src/services/cloudinary.service.js';

let app;
let admin;
let customer;
let cat;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Product.init(), InventoryMovement.init(), Order.init()]);
  admin = await registerAdmin(app);
  customer = await registerAgent(app, 'p6prod_cust');
  cat = await Category.create({
    name: 'Pulses & Grains',
    nameHi: 'दाल और अनाज',
    slug: 'pulses-grains',
    isActive: true,
  });
});

afterAll(async () => {
  resetCloudinaryUploader();
  await teardown();
});

beforeEach(async () => {
  resetCloudinaryUploader();
  await Product.deleteMany({});
  await InventoryMovement.collection.deleteMany({});
  await Order.deleteMany({});
});

describe('Phase 6.2 — Admin products CRUD, loose config, quick edits, uploads', () => {
  it('blocks non-admin access on product endpoints', async () => {
    const res1 = await customer.agent.get('/api/v1/admin/products');
    expect(res1.status).toBe(403);
    const res2 = await request(app).post('/api/v1/admin/products').set('Origin', ORIGIN).send({});
    expect(res2.status).toBe(401);
  });

  it('previews loose pricing accurately via @mks/shared', async () => {
    const res = await admin.agent
      .post('/api/v1/admin/products/preview-price')
      .set('Origin', ORIGIN)
      .send({
        loose: {
          baseUnit: 'g',
          displayUnit: 'kg',
          rate: { pricePaise: 12000, perQty: 1000 },
          mrpRate: { pricePaise: 14000, perQty: 1000 },
          minQty: 250,
          stepQty: 50,
          maxQty: 10000,
          presetQtys: [250, 500, 1000, 2000],
          allowCustomQty: true,
        },
        sampleQtys: [250, 750],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.pricePerDisplayUnit).toBe(12000);
    expect(res.body.data.mrpPerDisplayUnit).toBe(14000);
    expect(res.body.data.samples).toEqual([
      { qty: 250, label: '250 g', lineTotal: 3000, lineMrp: 3500 },
      { qty: 750, label: '750 g', lineTotal: 9000, lineMrp: 10500 },
    ]);
  });

  it('creates packaged & loose products with initial InventoryMovement and filters cleanly', async () => {
    const packagedRes = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Tata Salt',
        nameHi: '',
        brand: 'Tata',
        category: String(cat._id),
        images: [],
        variants: [
          {
            kind: 'packaged',
            label: '1 kg',
            unitValue: 1,
            unit: 'kg',
            sku: 'TATA-SALT-1KG',
            mrp: 2800,
            price: 2500,
            stock: 40,
            lowStockThreshold: 5,
            isActive: true,
          },
        ],
      });
    expect(packagedRes.status).toBe(201);
    const salt = packagedRes.body.data.product;
    expect(salt.variants[0].stock).toBe(40);
    const rec1 = await reconcileVariant(salt.variants[0].id);
    expect(rec1.ok).toBe(true);
    expect(rec1.movements).toBe(1);

    const looseRes = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Toor Dal Loose',
        nameHi: 'तूर दाल',
        category: String(cat._id),
        images: [{ url: 'https://example.com/toor.jpg', altEn: 'Toor Dal', altHi: 'तूर दाल' }],
        searchKeywordsHi: ['अरहर'],
        variants: [
          {
            kind: 'loose',
            sku: 'TOOR-LOOSE-01',
            stock: 25000,
            lowStockThreshold: 2000,
            loose: {
              baseUnit: 'g',
              displayUnit: 'kg',
              rate: { pricePaise: 12000, perQty: 1000 },
              mrpRate: { pricePaise: 14000, perQty: 1000 },
              minQty: 250,
              stepQty: 50,
              maxQty: 10000,
              presetQtys: [250, 500, 1000, 2000],
              allowCustomQty: true,
            },
          },
        ],
      });
    expect(looseRes.status).toBe(201);
    const dal = looseRes.body.data.product;
    expect(dal.variants[0].price).toBe(12000);
    expect(dal.variants[0].stockUnit).toBe('g');
    expect((await reconcileVariant(dal.variants[0].id)).ok).toBe(true);

    // Filters
    const missingHi = await admin.agent.get('/api/v1/admin/products?missingHindi=true');
    expect(missingHi.body.data.items.map((p) => p.slug)).toEqual(['tata-salt']);

    const missingImg = await admin.agent.get('/api/v1/admin/products?missingImage=true');
    expect(missingImg.body.data.items.map((p) => p.slug)).toEqual(['tata-salt']);

    const looseOnly = await admin.agent.get('/api/v1/admin/products?type=loose');
    expect(looseOnly.body.data.items.map((p) => p.slug)).toEqual(['toor-dal-loose']);

    const skuSearch = await admin.agent.get('/api/v1/admin/products?q=TOOR-LOOSE');
    expect(skuSearch.body.data.items).toHaveLength(1);
  });

  it('rejects duplicate SKU, price > MRP, and > 1 loose variant', async () => {
    const badPrice = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Bad Price Item',
        category: String(cat._id),
        variants: [{ kind: 'packaged', label: '1 pc', unitValue: 1, unit: 'piece', sku: 'BAD-1', mrp: 1000, price: 1500, stock: 5 }],
      });
    expect(badPrice.status).toBe(400);
    expect(badPrice.body.code).toBe('PRICE_ABOVE_MRP');

    const twoLoose = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Two Loose',
        category: String(cat._id),
        variants: [
          {
            kind: 'loose',
            sku: 'L-1',
            loose: { baseUnit: 'g', displayUnit: 'kg', rate: { pricePaise: 10000, perQty: 1000 }, minQty: 250, stepQty: 50, maxQty: 5000, presetQtys: [250, 500] },
          },
          {
            kind: 'loose',
            sku: 'L-2',
            loose: { baseUnit: 'g', displayUnit: 'kg', rate: { pricePaise: 10000, perQty: 1000 }, minQty: 250, stepQty: 50, maxQty: 5000, presetQtys: [250, 500] },
          },
        ],
      });
    expect(twoLoose.status).toBe(400);

    await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Item One',
        category: String(cat._id),
        variants: [{ kind: 'packaged', label: '1 pc', unitValue: 1, unit: 'piece', sku: 'UNIQ-1', mrp: 2000, price: 1800, stock: 5 }],
      });

    const dupSku = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Item Two',
        category: String(cat._id),
        variants: [{ kind: 'packaged', label: '1 pc', unitValue: 1, unit: 'piece', sku: 'uniq-1', mrp: 2000, price: 1800, stock: 5 }],
      });
    expect(dupSku.status).toBe(409);
    expect(dupSku.body.code).toBe('SKU_TAKEN');
  });

  it('updates metadata safely, locks variant kind when in use, and supports price-only / stock-only patches', async () => {
    const created = await admin.agent
      .post('/api/v1/admin/products')
      .set('Origin', ORIGIN)
      .send({
        name: 'Moong Dal',
        category: String(cat._id),
        variants: [
          {
            kind: 'loose',
            sku: 'MOONG-LOOSE',
            stock: 5000,
            loose: {
              baseUnit: 'g',
              displayUnit: 'kg',
              rate: { pricePaise: 11000, perQty: 1000 },
              minQty: 250,
              stepQty: 50,
              maxQty: 10000,
              presetQtys: [250, 500, 1000],
              allowCustomQty: true,
            },
          },
        ],
      });
    const prod = created.body.data.product;
    const vid = prod.variants[0].id;

    // Kind change is locked because initial InventoryMovement exists
    const kindChange = await admin.agent
      .put(`/api/v1/admin/products/${prod.id}`)
      .set('Origin', ORIGIN)
      .send({
        name: 'Moong Dal',
        nameHi: 'मूंग दाल',
        category: String(cat._id),
        variants: [
          {
            id: vid,
            kind: 'packaged',
            label: '1 kg',
            unitValue: 1,
            unit: 'kg',
            sku: 'MOONG-LOOSE',
            mrp: 12000,
            price: 11000,
          },
        ],
      });
    expect(kindChange.status).toBe(409);
    expect(kindChange.body.code).toBe('VARIANT_KIND_LOCKED');

    // Removing locked variant is blocked
    const removeLocked = await admin.agent
      .put(`/api/v1/admin/products/${prod.id}`)
      .set('Origin', ORIGIN)
      .send({
        name: 'Moong Dal',
        category: String(cat._id),
        variants: [
          { kind: 'packaged', label: '1 kg Pkt', unitValue: 1, unit: 'kg', sku: 'MOONG-1KG', mrp: 13000, price: 12000, stock: 10 },
        ],
      });
    expect(removeLocked.status).toBe(409);
    expect(removeLocked.body.code).toBe('VARIANT_IN_USE');

    // Adding Hindi name + a packaged variant preserves loose stock and records initial stock on the new variant
    const updated = await admin.agent
      .put(`/api/v1/admin/products/${prod.id}`)
      .set('Origin', ORIGIN)
      .send({
        name: 'Moong Dal',
        nameHi: 'मूंग दाल',
        category: String(cat._id),
        variants: [
          {
            id: vid,
            kind: 'loose',
            sku: 'MOONG-LOOSE',
            stock: 999999, // ignored for existing variant
            loose: {
              baseUnit: 'g',
              displayUnit: 'kg',
              rate: { pricePaise: 11000, perQty: 1000 },
              minQty: 250,
              stepQty: 50,
              maxQty: 10000,
              presetQtys: [250, 500, 1000],
              allowCustomQty: true,
            },
          },
          { kind: 'packaged', label: '1 kg Packet', unitValue: 1, unit: 'kg', sku: 'MOONG-PKT-1KG', mrp: 13000, price: 12000, stock: 12 },
        ],
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.product.nameHi).toBe('मूंग दाल');
    expect(updated.body.data.product.variants[0].stock).toBe(5000);
    expect(updated.body.data.product.variants[1].stock).toBe(12);

    // Price-only PATCH for loose
    const pricePatch = await admin.agent
      .patch(`/api/v1/admin/products/${prod.id}/variants/${vid}/price`)
      .set('Origin', ORIGIN)
      .send({ rate: { pricePaise: 12500, perQty: 1000 }, mrpRate: { pricePaise: 14000, perQty: 1000 } });
    expect(pricePatch.status).toBe(200);
    expect(pricePatch.body.data.product.variants[0].price).toBe(12500);

    // Stock-only PATCH using quantity string
    const stockPatch = await admin.agent
      .patch(`/api/v1/admin/products/${prod.id}/variants/${vid}/stock`)
      .set('Origin', ORIGIN)
      .send({ delta: '2.5 kg', reason: 'restock', note: 'New sack' });
    expect(stockPatch.status).toBe(200);
    expect(stockPatch.body.data.newStock).toBe(7500);
    expect((await reconcileVariant(vid)).ok).toBe(true);

    // Toggle product status
    const hide = await admin.agent
      .patch(`/api/v1/admin/products/${prod.id}/status`)
      .set('Origin', ORIGIN)
      .send({ isActive: false });
    expect(hide.status).toBe(200);
    expect(hide.body.data.product.isActive).toBe(false);
  });

  it('handles Cloudinary upload unavailability, bad magic bytes, and stubbed success', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

    const unconfigured = await admin.agent
      .post('/api/v1/admin/uploads/image')
      .set('Origin', ORIGIN)
      .attach('image', pngHeader, { filename: 'test.png', contentType: 'image/png' });
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body.code).toBe('UPLOAD_UNAVAILABLE');

    const badMagic = await admin.agent
      .post('/api/v1/admin/uploads/image')
      .set('Origin', ORIGIN)
      .attach('image', Buffer.from('not-really-a-png-file-at-all'), { filename: 'fake.png', contentType: 'image/png' });
    expect(badMagic.status).toBe(400);
    expect(badMagic.body.code).toBe('INVALID_IMAGE_FILE');

    setCloudinaryUploader({
      async upload() {
        return { url: 'https://res.cloudinary.com/demo/image/upload/v1/manshu-kirana/products/sample.png', publicId: 'manshu-kirana/products/sample' };
      },
    });
    const ok = await admin.agent
      .post('/api/v1/admin/uploads/image')
      .set('Origin', ORIGIN)
      .attach('image', pngHeader, { filename: 'test.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.publicId).toBe('manshu-kirana/products/sample');
  });
});
