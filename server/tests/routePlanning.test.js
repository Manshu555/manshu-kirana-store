import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin } from './phase5.helpers.js';
import { STORE, north, pendingStops, routeFixtures } from './deliveryRoutes.helpers.js';
import { DeliveryRoute } from '../src/models/DeliveryRoute.js';
import { completeStop, keepOrderPlanner, recordDriverLocation, setRoutePlanner, startRoute } from '../src/services/deliveryRoute.service.js';
import { createMatrixPlanner } from '../src/services/routing/planner.js';
import { RoutingError } from '../src/services/routing/osrmProvider.js';

/**
 * Route planning end to end with a fake road-matrix provider (no network): road distance here is
 * straight-line metres along a north-south street, duration = distance / 10 m/s.
 */
const metres = (a, b) => Math.round(Math.abs(a.lat - b.lat) * 111_195);
let unreachableLat = null;
let providerDown = false;
const calls = [];
const fakeProvider = {
  async table(points) {
    calls.push(points);
    if (providerDown) throw new RoutingError('OSRM down', { retryable: true });
    const d = points.map((a) => points.map((b) => metres(a, b)));
    const m = { distances: d, durations: d.map((r) => r.map((v) => Math.round(v / 10))) };
    if (unreachableLat != null) {
      points.forEach((p, j) => {
        if (Math.abs(p.lat - unreachableLat) < 1e-9) {
          for (let i = 0; i < points.length; i += 1) if (i !== j) m.distances[i][j] = m.durations[i][j] = m.distances[j][i] = m.durations[j][i] = null;
        }
      });
    }
    return m;
  },
};

let app;
let admin;
let fx;
const distanceFromStore = (s) => metres(STORE, s.coordinates);

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  fx = await routeFixtures(app, admin, 'plan');
  setRoutePlanner(createMatrixPlanner(fakeProvider));
});
afterAll(async () => {
  setRoutePlanner(keepOrderPlanner);
  await teardown();
});
afterEach(() => {
  unreachableLat = null;
  providerDown = false;
});

describe('route planning on road distances', () => {
  it('orders the stops along the road from the store, with integer totals and cost', async () => {
    const orders = [await fx.makeOrder(north(3000)), await fx.makeOrder(north(1000)), await fx.makeOrder(north(2000))];
    const preview = await admin.agent.post('/api/v1/admin/routes/preview').set('Origin', ORIGIN).send({ orderIds: orders.map((o) => o.id), objective: 'distance' }).expect(200);
    const route = (await fx.createRoute(orders, await fx.makeDriver('Planner One'))).data.route;
    for (const r of [preview.body.data.route, route]) {
      const seq = pendingStops(r).map(distanceFromStore);
      expect(seq).toEqual([...seq].sort((a, b) => a - b));
      expect(r.totals.distanceMeters).toBeGreaterThan(2900);
      expect(r.totals.distanceMeters).toBeLessThan(3100);
      expect(Number.isInteger(r.totals.durationSeconds)).toBe(true);
      expect(Number.isInteger(r.totals.costPaise)).toBe(true);
      expect(r.lastOptimizationError).toBe('');
    }
    // ₹5/km default → about 3 km = about 1500 paise
    expect(route.totals.costPaise).toBeGreaterThan(1400);
    expect(route.totals.costPaise).toBeLessThan(1600);
  });

  it('re-plans from where the driver is after a delivery, not from the store', async () => {
    const orders = [await fx.makeOrder(north(1000)), await fx.makeOrder(north(2000)), await fx.makeOrder(north(3000)), await fx.makeOrder(north(4000))];
    const driver = await fx.makeDriver('Planner Two');
    const route = (await fx.createRoute(orders, driver)).data.route;
    const first = pendingStops(route)[0];
    expect(distanceFromStore(first)).toBeLessThan(1100);
    await startRoute(route.id, { deliveryPersonId: driver.id });
    // The driver went to the far end first (e.g. a customer asked), and shares a fresh location there.
    await recordDriverLocation(driver.id, { ...north(4100), source: 'telegram_once' });
    calls.length = 0;
    const res = await completeStop(route.id, first.id, { deliveryPersonId: driver.id });
    expect(res.recalculation).toMatchObject({ recalculated: true, origin: 'driver' });
    expect(calls[0][0].lat).toBeCloseTo(north(4100).lat, 9);
    expect(calls[0]).toHaveLength(4); // driver + 3 remaining stops; the delivered stop is not re-added
    const saved = await DeliveryRoute.findById(route.id).lean();
    const remaining = saved.stops.filter((s) => s.status === 'pending').sort((a, b) => a.sequence - b.sequence);
    expect(remaining.map((s) => distanceFromStore(s))).toEqual([...remaining.map((s) => distanceFromStore(s))].sort((a, b) => b - a));
    expect(remaining.map((s) => s.sequence)).toEqual([2, 3, 4]);
  });

  it('flags a stop with no road route, puts it last and still counts the others', async () => {
    const cut = north(1500);
    unreachableLat = cut.lat;
    const orders = [await fx.makeOrder(cut), await fx.makeOrder(north(2500)), await fx.makeOrder(north(500))];
    const route = (await fx.createRoute(orders, await fx.makeDriver('Planner Three'))).data.route;
    const stops = pendingStops(route);
    expect(stops.at(-1)).toMatchObject({ unreachable: true, legDistanceMeters: null });
    expect(stops.slice(0, 2).every((s) => !s.unreachable && s.legDistanceMeters > 0)).toBe(true);
    expect(route.totals.distanceMeters).toBeGreaterThan(2400);
  });

  it('when the routing service is down: route still created in the chosen order, preview says unavailable', async () => {
    providerDown = true;
    const orders = [await fx.makeOrder(north(3000)), await fx.makeOrder(north(1000))];
    const preview = await admin.agent.post('/api/v1/admin/routes/preview').set('Origin', ORIGIN).send({ orderIds: orders.map((o) => o.id) });
    expect(preview.status).toBe(503);
    expect(preview.body.code).toBe('ROUTING_UNAVAILABLE');
    const route = (await fx.createRoute(orders, await fx.makeDriver('Planner Four'))).data.route;
    expect(route.lastOptimizationError).toBe('ROUTING_UNAVAILABLE');
    expect(pendingStops(route).map((s) => s.orderId)).toEqual(orders.map((o) => o.orderId));
  });
});
