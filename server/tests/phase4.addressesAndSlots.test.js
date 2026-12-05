import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { DeliverySlotBooking } from '../src/models/DeliverySlotBooking.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { listAvailableSlots, validateSlotSelection } from '../src/services/slot.service.js';

let app;
let attaVid;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaVid = String(atta.variants[0]._id);
});

afterAll(teardown);

async function registerAgent(email) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Address Tester', email, password: 'Password123' })
    .expect(201);
  return agent;
}

const sampleAddress = (overrides = {}) => ({
  label: 'Home',
  name: 'Ramesh Verma',
  phone: '9876543210',
  line1: 'House 42, Main Bazaar Road',
  line2: 'Sector 2',
  landmark: 'Near Shiv Mandir',
  city: 'Delhi',
  pincode: '110001',
  deliveryInstructions: 'Call on arrival',
  ...overrides,
});

describe('customer address book CRUD, validation & isolation', () => {
  it('requires authentication and isolates addresses per user', async () => {
    await request(app).get('/api/v1/users/me/addresses').expect(401);
    await request(app).post('/api/v1/users/me/addresses').send(sampleAddress()).expect(401);

    const userA = await registerAgent('addra@example.com');
    const userB = await registerAgent('addrb@example.com');

    const created = await userA.post('/api/v1/users/me/addresses').send(sampleAddress()).expect(201);
    const addrId = created.body.data.address.id;
    expect(created.body.data.address.isDefault).toBe(true);

    // User B cannot see, update, set default, or delete User A's address
    const bList = await userB.get('/api/v1/users/me/addresses').expect(200);
    expect(bList.body.data.addresses).toEqual([]);
    await userB.patch(`/api/v1/users/me/addresses/${addrId}`).send({ city: 'Noida' }).expect(404);
    await userB.patch(`/api/v1/users/me/addresses/${addrId}/default`).expect(404);
    await userB.delete(`/api/v1/users/me/addresses/${addrId}`).expect(404);
  });

  it('supports default promotion, updates, deletion, validation & max address limit', async () => {
    const agent = await registerAgent('addrcrud@example.com');

    // Invalid phone & pincode rejected
    await agent.post('/api/v1/users/me/addresses').send(sampleAddress({ phone: '12345' })).expect(400);
    await agent.post('/api/v1/users/me/addresses').send(sampleAddress({ pincode: '1100' })).expect(400);

    const r1 = await agent.post('/api/v1/users/me/addresses').send(sampleAddress({ label: 'Home' })).expect(201);
    const id1 = r1.body.data.address.id;
    expect(r1.body.data.address.isDefault).toBe(true);

    const r2 = await agent
      .post('/api/v1/users/me/addresses')
      .send(sampleAddress({ label: 'Work', pincode: '110002', isDefault: true }))
      .expect(201);
    const id2 = r2.body.data.address.id;
    expect(r2.body.data.addresses.find((a) => a.id === id2).isDefault).toBe(true);
    expect(r2.body.data.addresses.find((a) => a.id === id1).isDefault).toBe(false);

    // Update address fields
    const updated = await agent
      .patch(`/api/v1/users/me/addresses/${id1}`)
      .send({ line1: 'Shop 99, Grain Market' })
      .expect(200);
    expect(updated.body.data.address.line1).toBe('Shop 99, Grain Market');

    // Deleting current default promotes the remaining address to default
    const afterDel = await agent.delete(`/api/v1/users/me/addresses/${id2}`).expect(200);
    expect(afterDel.body.data.addresses).toHaveLength(1);
    expect(afterDel.body.data.addresses[0]).toMatchObject({ id: id1, isDefault: true });

    // Max 10 addresses enforced
    for (let i = 2; i <= 10; i += 1) {
      await agent.post('/api/v1/users/me/addresses').send(sampleAddress({ label: `Addr ${i}` })).expect(201);
    }
    const over = await agent.post('/api/v1/users/me/addresses').send(sampleAddress({ label: 'Addr 11' })).expect(400);
    expect(over.body.code).toBe('ADDRESS_LIMIT_REACHED');
  });
});

describe('delivery availability, fees, pickup & slot selection', () => {
  it('checks pincode deliverability, pickup fee=0 and quote validation', async () => {
    const unservedSlots = await request(app)
      .get('/api/v1/store/slots?method=home_delivery&pincode=999999')
      .expect(200);
    expect(unservedSlots.body.data.delivery.ok).toBe(false);
    expect(unservedSlots.body.data.delivery.code).toBe('PINCODE_NOT_SERVED');
    expect(unservedSlots.body.data.slots.every((s) => !s.available && s.reason === 'PINCODE_NOT_SERVED')).toBe(true);

    const pickupSlots = await request(app)
      .get('/api/v1/store/slots?method=store_pickup&pincode=999999')
      .expect(200);
    expect(pickupSlots.body.data.delivery).toMatchObject({ ok: true, deliveryFee: 0, code: 'PICKUP_AVAILABLE' });
    expect(pickupSlots.body.data.slots.length).toBeGreaterThan(0);

    // Cart quote with unserved pincode sets pincodeServed=false and canCheckout=false
    const unservedQuote = await request(app)
      .post('/api/v1/cart/quote')
      .send({ items: [{ variantId: attaVid, qty: 4 }], deliveryMethod: 'home_delivery', pincode: '999999' })
      .expect(200);
    expect(unservedQuote.body.data.summary.pincodeServed).toBe(false);
    expect(unservedQuote.body.data.summary.canCheckout).toBe(false);

    // Pickup ignores pincode delivery restriction and sets deliveryFee=0
    const pickupQuote = await request(app)
      .post('/api/v1/cart/quote')
      .send({ items: [{ variantId: attaVid, qty: 4 }], deliveryMethod: 'store_pickup', pincode: '999999' })
      .expect(200);
    expect(pickupQuote.body.data.summary.deliveryFee).toBe(0);
    expect(pickupQuote.body.data.summary.canCheckout).toBe(true);
  });

  it('enforces slot cutoffs, full slot capacity and paused store state', async () => {
    // Use fixed morning time: 2026-12-07 06:30 AM IST (01:00 UTC)
    // Morning window starts 07:00 with cutoff 60 min (cutoff 06:00) -> past cutoff on day 0
    // Midday starts 11:00 (cutoff 10:00) -> available on day 0
    const fixedNow = new Date('2026-12-07T01:00:00.000Z');
    const result = await listAvailableSlots({ method: 'home_delivery', pincode: '110001', now: fixedNow });

    const todayMorning = result.slots.find((s) => s.dayOffset === 0 && s.windowId === 'morning');
    const todayMidday = result.slots.find((s) => s.dayOffset === 0 && s.windowId === 'midday');
    const tomorrowMorning = result.slots.find((s) => s.dayOffset === 1 && s.windowId === 'morning');

    expect(todayMorning.available).toBe(false);
    expect(todayMorning.reason).toBe('SLOT_PAST_CUTOFF');
    expect(todayMidday.available).toBe(true);
    expect(tomorrowMorning.available).toBe(true);

    // Fill tomorrowMorning capacity (capacity: 25 in seed)
    await DeliverySlotBooking.create({
      date: tomorrowMorning.date,
      windowId: 'morning',
      method: 'home_delivery',
      count: tomorrowMorning.capacity,
    });

    const afterFull = await listAvailableSlots({ method: 'home_delivery', pincode: '110001', now: fixedNow });
    const fullSlot = afterFull.slots.find((s) => s.date === tomorrowMorning.date && s.windowId === 'morning');
    expect(fullSlot.available).toBe(false);
    expect(fullSlot.remaining).toBe(0);
    expect(fullSlot.reason).toBe('SLOT_FULL');

    await expect(
      validateSlotSelection({
        method: 'home_delivery',
        pincode: '110001',
        date: tomorrowMorning.date,
        windowId: 'morning',
        now: fixedNow,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SLOT_FULL' });

    // Paused store blocks slots
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { ordersPaused: true, pauseMessage: 'Stock count' } });
    try {
      await expect(
        validateSlotSelection({
          method: 'home_delivery',
          pincode: '110001',
          date: todayMidday.date,
          windowId: 'midday',
          now: fixedNow,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'STORE_PAUSED' });
    } finally {
      await StoreSettings.updateOne({ _id: 'store' }, { $set: { ordersPaused: false, pauseMessage: '' } });
    }
  });

  it('offers the standard windows when the store has configured none (unseeded live database)', async () => {
    const saved = await StoreSettings.findById('store').lean();
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { deliveryWindows: [], pickupWindows: [] } });
    try {
      const fixedNow = new Date('2026-12-07T01:00:00.000Z'); // 06:30 IST
      const delivery = await listAvailableSlots({ method: 'home_delivery', now: fixedNow });
      const pickup = await listAvailableSlots({ method: 'store_pickup', now: fixedNow });
      // One daily 5–8 PM delivery run with no capacity limit
      expect(new Set(delivery.slots.map((s) => s.windowId))).toEqual(new Set(['evening']));
      expect(delivery.slots.every((s) => s.start === '17:00' && s.end === '20:00' && s.remaining === null)).toBe(true);
      expect(pickup.slots.map((s) => s.windowId)).toContain('pickup-day');
      expect(pickup.slots.some((s) => s.available)).toBe(true);

      // Morning: today's evening run is open, and an order validates against it
      const today = delivery.slots.find((s) => s.dayOffset === 0);
      expect(today.available).toBe(true);
      await expect(
        validateSlotSelection({ method: 'home_delivery', date: today.date, windowId: 'evening', now: fixedNow }),
      ).resolves.toMatchObject({ windowId: 'evening', start: '17:00' });

      // 4:59 PM IST still makes today's run; 5:00 PM moves to tomorrow
      const at459 = await listAvailableSlots({ method: 'home_delivery', now: new Date('2026-12-07T11:29:00.000Z') });
      expect(at459.slots.find((s) => s.dayOffset === 0).available).toBe(true);
      const at500 = await listAvailableSlots({ method: 'home_delivery', now: new Date('2026-12-07T11:30:00.000Z') });
      expect(at500.slots.find((s) => s.dayOffset === 0).reason).toBe('SLOT_PAST_CUTOFF');
      expect(at500.slots.find((s) => s.dayOffset === 1).available).toBe(true);

      // Public settings show the same windows customers see
      const pub = await request(app).get('/api/v1/settings/public').expect(200);
      expect(pub.body.data.deliveryWindows.map((w) => w.id)).toEqual(['evening']);
    } finally {
      await StoreSettings.updateOne(
        { _id: 'store' },
        { $set: { deliveryWindows: saved.deliveryWindows, pickupWindows: saved.pickupWindows } },
      );
    }
  });
});
