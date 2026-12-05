import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { EARTH_RADIUS_M, distanceMeters } from '@mks/shared/geo';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { Order } from '../src/models/Order.js';

// Test-only store pin (not the real shop location).
const STORE = { lat: 22.1106, lng: 81.8229 };
/** Point `meters` due north of the store. */
const north = (meters) => ({ lat: STORE.lat + ((meters / EARTH_RADIUS_M) * 180) / Math.PI, lng: STORE.lng });

let app;
let admin;
let attaVid;
let n = 0;

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaVid = String(atta.variants[0]._id);
});

afterAll(teardown);

beforeEach(async () => {
  await StoreSettings.updateOne(
    { _id: 'store' },
    { $set: { storeCoordinates: STORE, deliveryRadiusKm: 10, geofenceEnabled: true, deliveryEnabled: true, pickupEnabled: true } },
  );
});

async function customerWith(coordinates) {
  n += 1;
  const c = await registerAgent(app, `geo${n}`);
  const body = { label: 'Home', name: 'Geo Tester', phone: '9876501234', line1: 'Bus Stand Road', city: 'Jarhagaon', pincode: '495330' };
  if (coordinates !== undefined) body.coordinates = coordinates;
  const addr = await c.agent.post('/api/v1/users/me/addresses').set('Origin', ORIGIN).send(body).expect(201);
  await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId: attaVid, qty: 4 }).expect(200);
  return { ...c, address: addr.body.data.address };
}

async function nextSlot(method) {
  const res = await request(app).get(`/api/v1/store/slots?method=${method}${method === 'home_delivery' ? '&pincode=495330' : ''}`).expect(200);
  const s = res.body.data.slots.find((x) => x.available);
  return { date: s.date, windowId: s.windowId };
}

function expectStatus(res, status) {
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
}

async function placeOrder(c, extra = {}) {
  return c.agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({
      deliveryMethod: 'home_delivery',
      addressId: c.address.id,
      slot: await nextSlot('home_delivery'),
      paymentMethod: 'cod',
      idempotencyKey: `geo-${n}-${Math.random()}`,
      ...extra,
    });
}

describe('distance arithmetic', () => {
  it('measures the test points to the metre', () => {
    expect(distanceMeters(STORE, north(10_000))).toBe(10_000);
    expect(distanceMeters(STORE, north(10_001))).toBe(10_001);
    expect(distanceMeters(STORE, north(5_000))).toBe(5_000);
  });
});

describe('delivery geofence — map check', () => {
  it('exactly 10 km is inside; 10.001 km is outside', async () => {
    const at = await request(app).get('/api/v1/delivery/check-location').query(north(10_000)).expect(200);
    expect(at.body.data).toMatchObject({ active: true, deliverable: true, code: 'INSIDE_DELIVERY_AREA', distanceKm: 10, radiusKm: 10 });
    const over = await request(app).get('/api/v1/delivery/check-location').query(north(10_001)).expect(200);
    expect(over.body.data).toMatchObject({ deliverable: false, code: 'OUTSIDE_DELIVERY_AREA', pickupEnabled: true });
  });

  it('rejects invalid coordinates', async () => {
    for (const q of [{ lat: 91, lng: 81 }, { lat: 22, lng: 181 }, { lat: 'abc', lng: 81 }, { lat: 0, lng: 0 }, {}]) {
      const res = await request(app).get('/api/v1/delivery/check-location').query(q);
      expect(res.status).toBe(400);
    }
  });

  it('publishes the store pin and radius for the map', async () => {
    const res = await request(app).get('/api/v1/settings/public').expect(200);
    expect(res.body.data.geofence).toEqual({ active: true, radiusKm: 10, store: STORE });
  });
});

describe('delivery geofence — addresses and orders', () => {
  it('saves the pin and returns a server-computed distance', async () => {
    const c = await customerWith(north(5_000));
    expect(c.address.coordinates).toEqual(north(5_000));
    expect(c.address.serviceability).toMatchObject({ deliverable: true, distanceKm: 5, radiusKm: 10 });
  });

  it('accepts home delivery inside 10 km and records the distance on the order', async () => {
    const c = await customerWith(north(5_000));
    const res = expectStatus(await placeOrder(c), 201);
    const order = await Order.findOne({ orderId: res.body.data.order.orderId }).lean();
    expect(order.shippingAddress.distanceKm).toBe(5);
    expect(order.shippingAddress.coordinates).toEqual(north(5_000));
  });

  it('accepts home delivery at exactly 10 km', async () => {
    const c = await customerWith(north(10_000));
    expectStatus(await placeOrder(c), 201);
  });

  it('blocks home delivery outside 10 km with the real distance', async () => {
    const c = await customerWith(north(12_345));
    expect(c.address.serviceability).toMatchObject({ deliverable: false, code: 'OUTSIDE_DELIVERY_AREA', distanceKm: 12.3 });
    const res = expectStatus(await placeOrder(c), 400);
    expect(res.body.code).toBe('OUTSIDE_DELIVERY_AREA');
    expect(res.body.params).toMatchObject({ distanceKm: 12.3, radiusKm: 10 });
  });

  it('still allows store pickup outside the radius', async () => {
    const c = await customerWith(north(25_000));
    const res = await c.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({ deliveryMethod: 'store_pickup', slot: await nextSlot('store_pickup'), paymentMethod: 'cod', idempotencyKey: `geo-pickup-${n}` })
      .expect(201);
    expect(res.body.data.order.deliveryMethod).toBe('store_pickup');
  });

  it('requires a map pin for home delivery', async () => {
    const c = await customerWith(undefined);
    const res = expectStatus(await placeOrder(c), 400);
    expect(res.body.code).toBe('ADDRESS_LOCATION_REQUIRED');
  });

  it('ignores client-sent distance or eligibility (bypass attempts)', async () => {
    const c = await customerWith(north(30_000));
    // Fake "inside" claims on the address and on the order are dropped or rejected; the stored pin decides.
    const patched = await c.agent
      .patch(`/api/v1/users/me/addresses/${c.address.id}`)
      .set('Origin', ORIGIN)
      .send({ distanceKm: 1, serviceability: { deliverable: true }, deliverable: true });
    expect([200, 400]).toContain(patched.status);
    const order = await placeOrder(c, { distanceKm: 1, deliverable: true });
    expect(order.status).toBe(400);
    expect(['OUTSIDE_DELIVERY_AREA', 'VALIDATION_FAILED']).toContain(order.body.code);
    // Moving the pin needs valid coordinates; junk is refused.
    await c.agent.patch(`/api/v1/users/me/addresses/${c.address.id}`).set('Origin', ORIGIN).send({ coordinates: { lat: 999, lng: 81 } }).expect(400);
    await c.agent.patch(`/api/v1/users/me/addresses/${c.address.id}`).set('Origin', ORIGIN).send({ coordinates: { lat: '22.1', lng: 81 } }).expect(400);
    const again = expectStatus(await placeOrder(c), 400);
    expect(again.body.code).toBe('OUTSIDE_DELIVERY_AREA');
  });

  it('turning the geofence off restores the pincode rules', async () => {
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { geofenceEnabled: false } });
    const res = await request(app).get('/api/v1/delivery/check-location').query(north(30_000)).expect(200);
    expect(res.body.data).toMatchObject({ active: false, code: 'GEOFENCE_OFF' });
  });
});

describe('delivery geofence — admin settings', () => {
  it('only admins can change the store pin and radius', async () => {
    const customer = await registerAgent(app, 'geo-nonadmin');
    const body = { storeName: 'Manshu Kirana Store', storeCoordinates: { lat: 23, lng: 82 }, deliveryRadiusKm: 50, geofenceEnabled: false };
    const denied = await customer.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send(body);
    expect([401, 403, 404]).toContain(denied.status);
    const anon = await request(app).put('/api/v1/admin/settings').set('Origin', ORIGIN).send(body);
    expect([401, 403, 404]).toContain(anon.status);
    const s = await StoreSettings.findById('store').lean();
    expect(s.storeCoordinates).toMatchObject(STORE);

    const ok = await admin.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send({ ...body, deliveryRadiusKm: 12 }).expect(200);
    expect(ok.body.data.settings).toMatchObject({ storeCoordinates: { lat: 23, lng: 82 }, deliveryRadiusKm: 12, geofenceEnabled: false });
  });

  it('rejects invalid store coordinates and radius', async () => {
    for (const bad of [{ storeCoordinates: { lat: 95, lng: 82 } }, { storeCoordinates: { lat: 0, lng: 0 } }, { deliveryRadiusKm: 0 }, { deliveryRadiusKm: 500 }]) {
      await admin.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send({ storeName: 'Manshu Kirana Store', ...bad }).expect(400);
    }
  });
});
