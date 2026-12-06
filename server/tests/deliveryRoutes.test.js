import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { east, north, pendingStops, routeFixtures } from './deliveryRoutes.helpers.js';
import { Order } from '../src/models/Order.js';
import { DeliveryPerson } from '../src/models/DeliveryPerson.js';
import { DeliveryRoute } from '../src/models/DeliveryRoute.js';
import {
  completeStop,
  failStop,
  keepOrderPlanner,
  recalculateRoute,
  recordDriverLocation,
  setRoutePlanner,
  startRoute,
} from '../src/services/deliveryRoute.service.js';

let app;
let admin;
let makeOrder;
let makeDriver;
let createRoute;
let count;

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  ({ makeOrder, makeDriver, createRoute, count } = await routeFixtures(app, admin, 'route'));
});
afterAll(teardown);
afterEach(() => setRoutePlanner(keepOrderPlanner));

describe('delivery persons (admin only)', () => {
  it('admin creates and lists delivery persons; customers and guests cannot', async () => {
    const d = await makeDriver('Suresh');
    expect(d).toMatchObject({ name: 'Suresh', active: true, telegramLinked: false });
    const list = await admin.agent.get('/api/v1/admin/delivery-persons').expect(200);
    expect(list.body.data.items.some((x) => x.id === d.id)).toBe(true);

    const customer = await registerAgent(app, 'route-nonadmin');
    const denied = await customer.agent.post('/api/v1/admin/delivery-persons').set('Origin', ORIGIN).send({ name: 'Hacker' });
    expect([401, 403, 404]).toContain(denied.status);
    const anon = await request(app).get('/api/v1/admin/routes');
    expect([401, 403, 404]).toContain(anon.status);
  });
});

describe('route creation', () => {
  it('lists only packed home-delivery orders with a map pin as eligible', async () => {
    const packed = await makeOrder(north(2000));
    const confirmed = await makeOrder(north(2100), 'Confirmed');
    const res = await admin.agent.get('/api/v1/admin/routes/eligible-orders').expect(200);
    const ids = res.body.data.items.map((o) => o.id);
    expect(ids).toContain(packed.id);
    expect(ids).not.toContain(confirmed.id);
    const item = res.body.data.items.find((o) => o.id === packed.id);
    expect(item.coordinates).toEqual(north(2000));
  });

  it('previews without saving, then creates a route that claims the orders', async () => {
    const orders = [await makeOrder(north(1000)), await makeOrder(east(1500))];
    const driver = await makeDriver();
    const before = await DeliveryRoute.countDocuments();
    const preview = await admin.agent.post('/api/v1/admin/routes/preview').set('Origin', ORIGIN).send({ orderIds: orders.map((o) => o.id) }).expect(200);
    expect(preview.body.data.route).toMatchObject({ status: 'preview', progress: { total: 2, remaining: 2 } });
    expect(await DeliveryRoute.countDocuments()).toBe(before);

    const body = await createRoute(orders, driver);
    const route = body.data.route;
    expect(route).toMatchObject({ status: 'assigned', version: 1, progress: { total: 2, remaining: 2 } });
    expect(route.routeId).toMatch(/^ROUTE-\d{4}$/);
    const claimed = await Order.find({ _id: { $in: orders.map((o) => o.id) } }).lean();
    expect(claimed.every((o) => String(o.deliveryRoute) === route.id)).toBe(true);
  });

  it('refuses an order that is already on an active route, and a second route for a busy driver', async () => {
    const o1 = await makeOrder(north(1200));
    const o2 = await makeOrder(north(1300));
    const d1 = await makeDriver('Driver One');
    const d2 = await makeDriver('Driver Two');
    await createRoute([o1], d1);
    const taken = await createRoute([o1], d2, 409);
    expect(taken.code).toBe('ORDER_NOT_ASSIGNABLE');
    const busy = await createRoute([o2], d1, 409);
    expect(busy.code).toBe('DELIVERY_PERSON_BUSY');
    // o2 must not stay claimed by the refused route
    expect((await Order.findById(o2.id).lean()).deliveryRoute).toBeNull();
  });

  it('two admins assigning the same order at the same time: exactly one wins', async () => {
    const o = await makeOrder(north(1400));
    const [a, b] = [await makeDriver('Race A'), await makeDriver('Race B')];
    const send = (d) => admin.agent.post('/api/v1/admin/routes').set('Origin', ORIGIN).send({ orderIds: [o.id], deliveryPersonId: d.id });
    const results = await Promise.all([send(a), send(b)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await DeliveryRoute.countDocuments({ 'stops.order': o.id, status: { $in: ['assigned', 'in_progress'] } })).toBe(1);
  });

  it('rejects duplicates, too many stops and invalid ids', async () => {
    const o = await makeOrder(north(1500));
    const d = await makeDriver();
    const dup = await admin.agent.post('/api/v1/admin/routes').set('Origin', ORIGIN).send({ orderIds: [o.id, o.id], deliveryPersonId: d.id });
    expect(dup.status).toBe(400);
    const tooMany = await admin.agent.post('/api/v1/admin/routes').set('Origin', ORIGIN).send({ orderIds: Array(26).fill(o.id), deliveryPersonId: d.id });
    expect(tooMany.status).toBe(400);
    const junk = await admin.agent.post('/api/v1/admin/routes').set('Origin', ORIGIN).send({ orderIds: ['$where'], deliveryPersonId: d.id });
    expect(junk.status).toBe(400);
  });
});

describe('driving a route', () => {
  let orders;
  let driver;
  let route;

  beforeEach(async () => {
    orders = [await makeOrder(north(1000)), await makeOrder(north(3000)), await makeOrder(east(2000))];
    driver = await makeDriver(`Driver ${count()}`);
    route = (await createRoute(orders, driver)).data.route;
  });

  it('starting moves orders Out for Delivery, recorded as the delivery person', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    const docs = await Order.find({ _id: { $in: orders.map((o) => o.id) } }).lean();
    expect(docs.every((o) => o.status === 'Out for Delivery')).toBe(true);
    const last = docs[0].statusHistory.at(-1);
    expect(last).toMatchObject({ status: 'Out for Delivery', actorType: 'delivery' });
    expect(String(last.deliveryPerson)).toBe(driver.id);
  });

  it('cannot complete before start; another driver cannot touch the route', async () => {
    const stop = pendingStops(route)[0];
    await expect(completeStop(route.id, stop.id, { deliveryPersonId: driver.id })).rejects.toMatchObject({ code: 'ROUTE_NOT_STARTED' });
    const other = await makeDriver('Intruder');
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await expect(completeStop(route.id, stop.id, { deliveryPersonId: other.id })).rejects.toMatchObject({ code: 'ROUTE_NOT_FOUND' });
  });

  it('marks delivered through the order lifecycle (COD collected) and is idempotent', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    const stop = pendingStops(route)[0];
    const first = await completeStop(route.id, stop.id, { deliveryPersonId: driver.id });
    expect(first.alreadyDone).toBe(false);
    const order = await Order.findById(orders[0].id).lean();
    expect(order).toMatchObject({ status: 'Delivered', payment: { status: 'paid', codCollected: true } });
    const historyLen = order.statusHistory.length;

    const again = await completeStop(route.id, stop.id, { deliveryPersonId: driver.id });
    expect(again.alreadyDone).toBe(true);
    expect((await Order.findById(orders[0].id).lean()).statusHistory.length).toBe(historyLen);

    // Two taps at the same moment: one delivery, one "already done"
    const s2 = pendingStops(route)[1];
    const both = await Promise.all([
      completeStop(route.id, s2.id, { deliveryPersonId: driver.id }),
      completeStop(route.id, s2.id, { deliveryPersonId: driver.id }),
    ]);
    expect(both.filter((r) => r.alreadyDone).length).toBe(1);
    const deliveredEntries = (await Order.findById(orders[1].id).lean()).statusHistory.filter((h) => h.status === 'Delivered');
    expect(deliveredEntries.length).toBe(1);
  });

  it('re-plans the remaining stops from the driver’s current location, never re-adding finished stops', async () => {
    const calls = [];
    setRoutePlanner(async (input) => {
      calls.push(input);
      const order = [...input.stops].reverse().map((s) => s.key);
      return { order, legs: order.map(() => ({ distanceMeters: 1000, durationSeconds: 120 })), unreachable: [] };
    });
    await startRoute(route.id, { deliveryPersonId: driver.id });
    const here = north(1100);
    expect((await recordDriverLocation(driver.id, { ...here, source: 'telegram_once' })).stored).toBe(true);

    const first = pendingStops(route)[0];
    const res = await completeStop(route.id, first.id, { deliveryPersonId: driver.id });
    expect(res.recalculation).toMatchObject({ recalculated: true, origin: 'driver' });
    const call = calls.at(-1);
    expect(call.origin).toEqual(here);
    expect(call.stops.map((s) => s.key)).not.toContain(first.id);
    expect(call.stops).toHaveLength(2);

    const saved = await DeliveryRoute.findById(route.id).lean();
    const done = saved.stops.find((s) => String(s._id) === first.id);
    expect(done).toMatchObject({ status: 'delivered', sequence: 1 });
    const remaining = saved.stops.filter((s) => s.status === 'pending').sort((a, b) => a.sequence - b.sequence);
    expect(remaining.map((s) => s.sequence)).toEqual([2, 3]);
    expect(saved.remainingDistanceMeters).toBe(2000);
    expect(saved.remainingDurationSeconds).toBe(240);
    // 2 km at ₹5/km = ₹10 = 1000 paise (integer paise)
    expect(saved.remainingCostPaise).toBe(1000);
  });

  it('never uses a stale location as current: keeps the sequence and asks for a fresh location', async () => {
    let called = 0;
    setRoutePlanner(async (input) => {
      called += 1;
      return keepOrderPlanner(input);
    });
    await startRoute(route.id, { deliveryPersonId: driver.id });
    const old = new Date(Date.now() - 30 * 60_000);
    await recordDriverLocation(driver.id, { ...north(900), source: 'telegram_once', at: old });
    const before = (await DeliveryRoute.findById(route.id).lean()).stops.map((s) => [String(s._id), s.sequence]);
    const res = await recalculateRoute(route.id);
    expect(res).toMatchObject({ recalculated: false, reason: 'LOCATION_STALE' });
    expect(called).toBe(0);
    const after = await DeliveryRoute.findById(route.id).lean();
    expect(after.stops.map((s) => [String(s._id), s.sequence])).toEqual(before);
    expect(after.lastOptimizationError).toBe('LOCATION_STALE');
  });

  it('a routing outage keeps the last valid route and never undoes the delivery', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await recordDriverLocation(driver.id, { ...north(1000), source: 'telegram_once' });
    setRoutePlanner(async () => {
      throw new Error('OSRM down');
    });
    const before = await DeliveryRoute.findById(route.id).lean();
    const stop = pendingStops(route)[0];
    const res = await completeStop(route.id, stop.id, { deliveryPersonId: driver.id });
    expect(res.recalculation).toMatchObject({ recalculated: false, reason: 'ROUTING_FAILED' });
    expect((await Order.findById(orders[0].id).lean()).status).toBe('Delivered');
    const after = await DeliveryRoute.findById(route.id).lean();
    expect(after.lastOptimizationError).toBe('ROUTING_FAILED');
    const seq = (r) => r.stops.filter((s) => s.status === 'pending').map((s) => [String(s._id), s.sequence]);
    expect(seq(after)).toEqual(seq(before).filter(([id]) => id !== stop.id));
  });

  it('a plan computed against an older route version is dropped', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await recordDriverLocation(driver.id, { ...north(1000), source: 'telegram_once' });
    setRoutePlanner(async (input) => {
      // Something else changes the route while the plan is being computed
      await DeliveryRoute.updateOne({ _id: route.id }, { $inc: { routeVersion: 1 } });
      return keepOrderPlanner(input);
    });
    const res = await recalculateRoute(route.id);
    expect(res).toMatchObject({ recalculated: false, reason: 'ROUTE_CHANGED' });
  });

  it('a failed delivery needs a reason, stays visible, is not delivered, and the order can be re-routed', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    const stop = pendingStops(route)[0];
    await expect(failStop(route.id, stop.id, { deliveryPersonId: driver.id, reason: 'bogus' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(failStop(route.id, stop.id, { deliveryPersonId: driver.id, reason: 'other', note: '' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await failStop(route.id, stop.id, { deliveryPersonId: driver.id, reason: 'customer_unreachable', note: 'Phone off' });

    const order = await Order.findById(orders[0].id).lean();
    expect(order.status).toBe('Out for Delivery');
    expect(order.deliveryRoute).toBeNull();
    expect(order.lastDeliveryFailure).toMatchObject({ reason: 'customer_unreachable', note: 'Phone off', routeId: route.routeId });

    const saved = (await admin.agent.get(`/api/v1/admin/routes/${route.routeId}`).expect(200)).body.data.route;
    expect(saved.stops.find((s) => s.id === stop.id)).toMatchObject({ status: 'failed', failureReason: 'customer_unreachable' });
    expect(saved.progress).toMatchObject({ failed: 1, delivered: 0, remaining: 2 });

    const eligible = (await admin.agent.get('/api/v1/admin/routes/eligible-orders').expect(200)).body.data.items;
    expect(eligible.find((o) => o.id === orders[0].id)?.lastDeliveryFailure?.reason).toBe('customer_unreachable');
  });

  it('finishing the last stop completes the route, clears the location and frees the driver', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await recordDriverLocation(driver.id, { ...north(1000), source: 'telegram_live', liveUntil: new Date(Date.now() + 3600_000) });
    for (const s of pendingStops(route)) await completeStop(route.id, s.id, { deliveryPersonId: driver.id });
    const done = await DeliveryRoute.findById(route.id).lean();
    expect(done).toMatchObject({ status: 'completed', activeDriverKey: null, currentLocation: null, lastLocationAt: null });
    const next = await makeOrder(north(800));
    await createRoute([next], driver); // driver is free again
  });

  it('admin closing an order from the orders screen keeps the route in step', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await admin.agent.patch(`/api/v1/admin/orders/${orders[1].orderId}/status`).set('Origin', ORIGIN).send({ status: 'Delivered' }).expect(200);
    await admin.agent
      .post(`/api/v1/admin/orders/${orders[2].orderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reasonCode: 'customer_unreachable', reasonNote: '' })
      .expect(200);
    const saved = await DeliveryRoute.findById(route.id).lean();
    const byOrder = (id) => saved.stops.find((s) => String(s.order) === id).status;
    expect(byOrder(orders[1].id)).toBe('delivered');
    expect(byOrder(orders[2].id)).toBe('cancelled');
    expect(byOrder(orders[0].id)).toBe('pending');
  });

  it('cancelling a route releases unfinished orders for another route', async () => {
    await startRoute(route.id, { deliveryPersonId: driver.id });
    await completeStop(route.id, pendingStops(route)[0].id, { deliveryPersonId: driver.id });
    const res = await admin.agent.post(`/api/v1/admin/routes/${route.id}/cancel`).set('Origin', ORIGIN).expect(200);
    expect(res.body.data.route.status).toBe('cancelled');
    const released = await Order.find({ _id: { $in: [orders[1].id, orders[2].id] } }).lean();
    expect(released.every((o) => o.deliveryRoute === null && o.status === 'Out for Delivery')).toBe(true);
    expect((await Order.findById(orders[0].id).lean()).status).toBe('Delivered');
  });
});

describe('driver location', () => {
  it('rejects invalid coordinates, future timestamps and out-of-order updates', async () => {
    const o = await makeOrder(north(1000));
    const driver = await makeDriver('Loc Driver');
    await createRoute([o], driver);
    expect((await recordDriverLocation(driver.id, { lat: 95, lng: 81, source: 'telegram_once' })).reason).toBe('INVALID_LOCATION');
    expect((await recordDriverLocation(driver.id, { lat: 0, lng: 0, source: 'telegram_once' })).reason).toBe('INVALID_LOCATION');
    expect((await recordDriverLocation(driver.id, { ...north(10), source: 'telegram_once', at: new Date(Date.now() + 3600_000) })).reason).toBe('INVALID_TIME');
    expect((await recordDriverLocation(driver.id, { ...north(10), source: 'telegram_once' })).stored).toBe(true);
    expect((await recordDriverLocation(driver.id, { ...north(20), source: 'telegram_once', at: new Date(Date.now() - 60_000) })).reason).toBe('OUT_OF_ORDER');
    const lonely = await DeliveryPerson.create({ name: 'No Route' });
    expect((await recordDriverLocation(lonely._id, { ...north(10), source: 'telegram_once' })).reason).toBe('NO_ACTIVE_ROUTE');
  });
});

describe('routing settings', () => {
  it('admin sets the optimisation goal and integer-paise cost rates', async () => {
    const body = { storeName: 'Manshu Kirana Store', routing: { objective: 'cost', costPerKmPaise: 700, costPerHourPaise: 5000, staleLocationMinutes: 15 } };
    const res = await admin.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send(body).expect(200);
    expect(res.body.data.settings.routing).toEqual(body.routing);
    await admin.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send({ storeName: 'Manshu Kirana Store', routing: { ...body.routing, costPerKmPaise: 7.5 } }).expect(400);
    await admin.agent.put('/api/v1/admin/settings').set('Origin', ORIGIN).send({ storeName: 'Manshu Kirana Store', routing: { ...body.routing, objective: 'random' } }).expect(400);
    await admin.agent
      .put('/api/v1/admin/settings')
      .set('Origin', ORIGIN)
      .send({ storeName: 'Manshu Kirana Store', routing: { objective: 'duration', costPerKmPaise: 500, costPerHourPaise: 0, staleLocationMinutes: 10 } })
      .expect(200);
  });
});
