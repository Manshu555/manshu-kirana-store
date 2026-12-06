import request from 'supertest';
import { EARTH_RADIUS_M } from '@mks/shared/geo';
import { ORIGIN, registerAgent, setStock } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { Order } from '../src/models/Order.js';

// Test-only store pin (not the real shop).
export const STORE = { lat: 22.1106, lng: 81.8229 };
export const north = (m) => ({ lat: STORE.lat + ((m / EARTH_RADIUS_M) * 180) / Math.PI, lng: STORE.lng });
export const east = (m) => ({ lat: STORE.lat, lng: STORE.lng + ((m / EARTH_RADIUS_M) * 180) / Math.PI / Math.cos((STORE.lat * Math.PI) / 180) });
export const pendingStops = (route) => route.stops.filter((s) => s.status === 'pending').sort((a, b) => a.sequence - b.sequence);

/** Order, driver and route builders for delivery-route tests. `prefix` keeps test accounts unique per file. */
export async function routeFixtures(app, admin, prefix = 'route') {
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  const attaVid = String(atta.variants[0]._id);
  await StoreSettings.updateOne(
    { _id: 'store' },
    { $set: { storeCoordinates: STORE, deliveryRadiusKm: 10, geofenceEnabled: true, deliveryEnabled: true, pickupEnabled: true } },
  );
  let n = 0;

  async function nextSlot() {
    const res = await request(app).get('/api/v1/store/slots?method=home_delivery&pincode=495330').expect(200);
    const s = res.body.data.slots.find((x) => x.available);
    return { date: s.date, windowId: s.windowId };
  }

  /** Places a COD home-delivery order at `coordinates` and moves it to `status` through the admin API. */
  async function makeOrder(coordinates, status = 'Packed') {
    n += 1;
    await setStock(attaVid, 500); // many orders of the same item: keep it in stock
    const c = await registerAgent(app, `${prefix}${n}`);
    const addr = await c.agent
      .post('/api/v1/users/me/addresses')
      .set('Origin', ORIGIN)
      .send({ label: 'Home', name: `Cust${n} Kumar`, phone: '9876501234', line1: `House ${n}, Bus Stand Road`, city: 'Jarhagaon', pincode: '495330', coordinates })
      .expect(201);
    await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId: attaVid, qty: 4 }).expect(200);
    const res = await c.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({ deliveryMethod: 'home_delivery', addressId: addr.body.data.address.id, slot: await nextSlot(), paymentMethod: 'cod', idempotencyKey: `${prefix}-${n}-${Math.random()}` });
    if (res.status !== 201) throw new Error(`order failed ${res.status} ${JSON.stringify(res.body)}`);
    const orderId = res.body.data.order.orderId;
    for (const s of ['Confirmed', 'Packed']) {
      if (status === 'Pending') break;
      await admin.agent.patch(`/api/v1/admin/orders/${orderId}/status`).set('Origin', ORIGIN).send({ status: s }).expect(200);
      if (s === status) break;
    }
    const doc = await Order.findOne({ orderId }).lean();
    return { id: String(doc._id), orderId };
  }

  async function makeDriver(name = 'Ravi Driver') {
    const res = await admin.agent.post('/api/v1/admin/delivery-persons').set('Origin', ORIGIN).send({ name, phone: '9876500000' }).expect(201);
    return res.body.data.deliveryPerson;
  }

  async function createRoute(orders, driver, expectStatus = 201) {
    const res = await admin.agent
      .post('/api/v1/admin/routes')
      .set('Origin', ORIGIN)
      .send({ orderIds: orders.map((o) => o.id), deliveryPersonId: driver.id });
    if (res.status !== expectStatus) throw new Error(`expected ${expectStatus}, got ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body;
  }

  return { makeOrder, makeDriver, createRoute, count: () => n };
}
