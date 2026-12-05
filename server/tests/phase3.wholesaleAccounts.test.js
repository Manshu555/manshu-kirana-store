import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { WholesaleAccount } from '../src/models/WholesaleAccount.js';

let app;
let admin;
let cat;
let prod;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Product.init(), WholesaleAccount.init()]);
  admin = await registerAdmin(app);
  cat = await Category.create({ name: 'Beverages Dist', slug: 'beverages-dist-p3', isActive: true });

  const create = await admin.agent
    .post('/api/v1/admin/products')
    .set('Origin', ORIGIN)
    .send({
      name: 'Campa Cola 2L',
      brand: 'Campa',
      category: String(cat._id),
      variants: [
        {
          kind: 'packaged',
          label: 'Case (9 Bottles)',
          unit: 'case',
          sku: 'CMPA-2L-CS',
          mrp: 81000,
          price: 76000,
          stock: 30,
          wholesaleEnabled: true,
          sellingUnit: 'Case',
          packagingType: 'case',
          unitsPerPack: 9,
          minimumOrderQuantity: 2,
          quantityIncrement: 1,
          wholesalePrice: 68000,
          bulkPricingTiers: [{ minQty: 5, pricePaise: 65000 }],
        },
      ],
    })
    .expect(201);
  prod = create.body.data.product;
});

afterAll(teardown);

beforeEach(async () => {
  await WholesaleAccount.deleteMany({});
  await User.updateMany({ role: 'customer' }, { $set: { customerType: 'retail' } });
});

describe('Phase 3 — Wholesale customer accounts, approval & price permission gating', () => {
  it('enforces approval gating from registration through application, approval and suspension', async () => {
    const cust = await registerAgent(app, 'p3_shopkeeper');
    const variantId = prod.variants[0].id;

    // 1. Retail customer cannot elevate customerType via preferences or see wholesale prices
    const prefRes = await cust.agent
      .patch('/api/v1/users/me/preferences')
      .set('Origin', ORIGIN)
      .send({ customerType: 'wholesale' })
      .expect(200);
    expect(prefRes.body.data.user.customerType).toBe('retail');

    const retailPdp = await cust.agent.get(`/api/v1/products/${prod.slug}`).expect(200);
    expect(retailPdp.body.data.product.variants[0].wholesalePrice).toBeUndefined();
    expect(retailPdp.body.data.product.variants[0].bulkPricingTiers).toBeUndefined();

    // 2. Apply for wholesale without GSTIN (optional) -> pending status; still retail pricing
    const applyRes = await cust.agent
      .post('/api/v1/wholesale/account/apply')
      .set('Origin', ORIGIN)
      .send({
        businessName: 'Sharma Kirana & Cold Drinks',
        contactPerson: 'Rakesh Sharma',
        phone: '9876543210',
        businessAddress: 'Main Bazar Chowk, Shop 12',
        pincode: '110001',
        businessType: 'kirana',
      })
      .expect(200);
    expect(applyRes.body.data.allowWholesale).toBe(false);
    expect(applyRes.body.data.customerType).toBe('retail');
    expect(applyRes.body.data.account.status).toBe('pending');
    expect(applyRes.body.data.account.paymentTerms.allowPostpaid).toBe(false);

    // Pending account cannot access restricted wholesale prices or line-quote wholesale pricing
    const pendingQuote = await cust.agent
      .post('/api/v1/cart/line-quote')
      .set('Origin', ORIGIN)
      .send({ variantId, qty: 5, mode: 'wholesale' })
      .expect(200);
    expect(pendingQuote.body.data.priceMode).toBe('retail');
    expect(pendingQuote.body.data.lineTotal).toBe(76000 * 5);

    // 3. Non-admin blocked from admin wholesale endpoints
    await cust.agent.get('/api/v1/admin/wholesale/accounts').expect(403);

    // 4. Admin lists & approves account
    const listRes = await admin.agent.get('/api/v1/admin/wholesale/accounts?status=pending').expect(200);
    expect(listRes.body.data.items).toHaveLength(1);
    const accountId = listRes.body.data.items[0].id;

    const approveRes = await admin.agent
      .patch(`/api/v1/admin/wholesale/accounts/${accountId}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'approved', adminNote: 'Verified shopkeeper' })
      .expect(200);
    expect(approveRes.body.data.account.status).toBe('approved');
    expect(approveRes.body.data.account.paymentTerms.allowPostpaid).toBe(false);

    // 5. Approved customer now sees wholesalePrice, bulkPricingTiers & gets tier pricing on line-quote
    const wsMe = await cust.agent.get('/api/v1/wholesale/account').expect(200);
    expect(wsMe.body.data.allowWholesale).toBe(true);
    expect(wsMe.body.data.customerType).toBe('wholesale');

    const wsPdp = await cust.agent.get(`/api/v1/products/${prod.slug}`).expect(200);
    expect(wsPdp.body.data.product.variants[0].wholesalePrice).toBe(68000);
    expect(wsPdp.body.data.product.variants[0].bulkPricingTiers).toEqual([{ minQty: 5, pricePaise: 65000 }]);

    const wsList = await cust.agent.get('/api/v1/products?wholesale=true').expect(200);
    expect(wsList.body.data.items.some((x) => x.id === prod.id)).toBe(true);

    const wsQuote = await cust.agent
      .post('/api/v1/cart/line-quote')
      .set('Origin', ORIGIN)
      .send({ variantId, qty: 5, mode: 'wholesale' })
      .expect(200);
    expect(wsQuote.body.data.priceMode).toBe('tier');
    expect(wsQuote.body.data.unitPrice).toBe(65000);
    expect(wsQuote.body.data.lineTotal).toBe(65000 * 5);

    // 6. Admin suspends account -> wholesale pricing immediately revoked
    const suspendRes = await admin.agent
      .patch(`/api/v1/admin/wholesale/accounts/${accountId}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'suspended', adminNote: 'Account under review' })
      .expect(200);
    expect(suspendRes.body.data.account.status).toBe('suspended');

    const suspendedPdp = await cust.agent.get(`/api/v1/products/${prod.slug}`).expect(200);
    expect(suspendedPdp.body.data.product.variants[0].wholesalePrice).toBeUndefined();
  });
});
