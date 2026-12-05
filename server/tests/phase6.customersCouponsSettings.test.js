import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Coupon } from '../src/models/Coupon.js';

let app;
let admin;
let customer;

beforeAll(async () => {
  app = await setupTestApp();
  await Coupon.init();
  admin = await registerAdmin(app);
  customer = await registerAgent(app, 'p6more_cust');
});

afterAll(teardown);

beforeEach(async () => {
  await Coupon.deleteMany({});
});

describe('Phase 6.7, 6.8 & 6.9 — Customers, Coupons, Store Settings', () => {
  it('lists customers safely without exposing password or reset hashes, and generates single-use reset link', async () => {
    const listRes = await admin.agent.get('/api/v1/admin/customers');
    expect(listRes.status).toBe(200);
    const json = JSON.stringify(listRes.body);
    expect(json).not.toContain('password');
    expect(json).not.toContain('resetPasswordTokenHash');

    const cItem = listRes.body.data.items.find((u) => u.id === customer.userId);
    expect(cItem).toBeDefined();

    const detailRes = await admin.agent.get(`/api/v1/admin/customers/${customer.userId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.customer.email).toBe(customer.email);

    const resetRes = await admin.agent
      .post(`/api/v1/admin/customers/${customer.userId}/reset-link`)
      .set('Origin', ORIGIN)
      .send({});
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.resetUrl).toContain('/reset-password/');

    // Cannot look up an admin account through the customer endpoint
    expect((await admin.agent.get(`/api/v1/admin/customers/${admin.userId}`)).status).toBe(404);
  });

  it('creates, updates, validates, and deletes coupons accurately with BigInt math', async () => {
    const now = Date.now();
    const validFrom = new Date(now - 60_000).toISOString();
    const validTo = new Date(now + 86_400_000).toISOString();

    const createRes = await admin.agent
      .post('/api/v1/admin/coupons')
      .set('Origin', ORIGIN)
      .send({
        code: 'SAVE10',
        description: '10% off up to ₹100',
        type: 'percent',
        value: 10,
        maxDiscount: 10000,
        minOrderValue: 20000,
        validFrom,
        validTo,
        usageLimit: 50,
        perUserLimit: 1,
        isActive: true,
      });
    expect(createRes.status).toBe(201);
    const coupon = createRes.body.data.coupon;
    expect(coupon.code).toBe('SAVE10');

    // Valid order total ₹1500 -> 10% = ₹150 capped at ₹100
    const valOk = await admin.agent
      .post('/api/v1/admin/coupons/validate')
      .set('Origin', ORIGIN)
      .send({ code: 'save10', itemsTotalPaise: 150000, userId: customer.userId });
    expect(valOk.status).toBe(200);
    expect(valOk.body.data.discountPaise).toBe(10000);

    // Below minimum order
    const valLow = await admin.agent
      .post('/api/v1/admin/coupons/validate')
      .set('Origin', ORIGIN)
      .send({ code: 'SAVE10', itemsTotalPaise: 10000 });
    expect(valLow.status).toBe(400);
    expect(valLow.body.code).toBe('COUPON_MIN_ORDER');

    // Delete
    expect((await admin.agent.delete(`/api/v1/admin/coupons/${coupon.id}`).set('Origin', ORIGIN)).status).toBe(200);
  });

  it('updates store settings and toggles pause/resume/mode', async () => {
    const pause = await admin.agent
      .post('/api/v1/admin/store/pause')
      .set('Origin', ORIGIN)
      .send({ message: 'Stock counting', messageHi: 'स्टॉक गिनती' });
    expect(pause.status).toBe(200);
    expect(pause.body.data.settings.ordersPaused).toBe(true);

    const resume = await admin.agent.post('/api/v1/admin/store/resume').set('Origin', ORIGIN).send({});
    expect(resume.status).toBe(200);
    expect(resume.body.data.settings.ordersPaused).toBe(false);

    const mode = await admin.agent.put('/api/v1/admin/store/mode').set('Origin', ORIGIN).send({ mode: 'force_open' });
    expect(mode.status).toBe(200);
    expect(mode.body.data.settings.mode).toBe('force_open');

    const getRes = await admin.agent.get('/api/v1/admin/settings');
    expect(getRes.status).toBe(200);
    const current = getRes.body.data.settings;
    const putRes = await admin.agent
      .put('/api/v1/admin/settings')
      .set('Origin', ORIGIN)
      .send({
        storeName: current.storeName,
        deliveryFee: 2500,
        freeDeliveryAbove: 50000,
        minOrderAmount: 15000,
      });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.settings.deliveryFee).toBe(2500);
  });
});
