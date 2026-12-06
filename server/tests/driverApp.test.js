import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { north, pendingStops, routeFixtures } from './deliveryRoutes.helpers.js';
import { DeliveryPerson } from '../src/models/DeliveryPerson.js';
import { DeliveryRoute } from '../src/models/DeliveryRoute.js';
import { Order } from '../src/models/Order.js';
import { env } from '../src/config/env.js';
import { signInitData, verifyInitData } from '../src/utils/telegramInitData.js';

// Fake bot token: initData is signed with it locally, exactly as Telegram would. No network.
const BOT_TOKEN = '000000:fake-test-token-not-real';
const OTHER_TOKEN = '111111:another-fake-token';
const API = '/api/v1/driver';

let app;
let admin;
let fx;
let tgSeq = 880000;

const initData = (userId, { token = BOT_TOKEN, authDate = Math.floor(Date.now() / 1000), extra = {} } = {}) =>
  signInitData({ auth_date: String(authDate), query_id: 'AAE-test', user: JSON.stringify({ id: userId, first_name: 'Test', language_code: 'en' }), ...extra }, token);

/** A delivery person linked to Telegram user `tg`, plus a driver token from a real session exchange. */
async function driverWithSession(name) {
  const tg = ++tgSeq;
  const d = await fx.makeDriver(name);
  await DeliveryPerson.updateOne({ _id: d.id }, { $set: { telegramUserId: String(tg), telegramChatId: String(tg), linkedAt: new Date() } });
  const res = await request(app).post(`${API}/session`).set('Origin', ORIGIN).send({ initData: initData(tg) }).expect(201);
  return { ...d, tg, token: res.body.data.token };
}
const as = (token) => ({ Authorization: `Bearer ${token}`, Origin: ORIGIN });

beforeAll(async () => {
  process.env.TELEGRAM_BOT_TOKEN = BOT_TOKEN;
  app = await setupTestApp();
  admin = await registerAdmin(app);
  fx = await routeFixtures(app, admin, 'mini');
});
afterAll(async () => {
  process.env.TELEGRAM_BOT_TOKEN = '';
  await teardown();
});

describe('Mini App initData verification', () => {
  it('accepts data signed with the bot token and rejects tampering, other bots, old data and repeats', () => {
    const now = Date.now();
    const good = initData(42);
    expect(verifyInitData(good, BOT_TOKEN)).toMatchObject({ ok: true, user: { id: '42' } });
    expect(verifyInitData(good.replace('%22id%22%3A42', '%22id%22%3A43'), BOT_TOKEN).reason).toBe('BAD_HASH');
    expect(verifyInitData(initData(42, { token: OTHER_TOKEN }), BOT_TOKEN).reason).toBe('BAD_HASH');
    expect(verifyInitData(initData(42, { authDate: Math.floor(now / 1000) - 7200 }), BOT_TOKEN).reason).toBe('EXPIRED');
    expect(verifyInitData(`${good}&auth_date=1`, BOT_TOKEN).reason).toBe('BAD_HASH');
    expect(verifyInitData('', BOT_TOKEN).reason).toBe('MISSING');
    expect(verifyInitData(signInitData({ auth_date: String(Math.floor(now / 1000)) }, BOT_TOKEN), BOT_TOKEN).reason).toBe('NO_USER');
  });
});

describe('driver sessions', () => {
  it('needs a linked, active delivery person and valid Telegram data', async () => {
    const res = await request(app).post(`${API}/session`).set('Origin', ORIGIN).send({ initData: initData(999_999_001) });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DRIVER_NOT_LINKED');
    const bad = await request(app).post(`${API}/session`).set('Origin', ORIGIN).send({ initData: initData(1, { token: OTHER_TOKEN }) });
    expect(bad.status).toBe(401);
    const old = await request(app).post(`${API}/session`).set('Origin', ORIGIN).send({ initData: initData(1, { authDate: 1_600_000_000 }) });
    expect(old.body.code).toBe('DRIVER_SESSION_EXPIRED');
    const wrongOrigin = await request(app).post(`${API}/session`).set('Origin', 'https://evil.example').send({ initData: initData(1) });
    expect(wrongOrigin.status).toBe(403);
    process.env.TELEGRAM_BOT_TOKEN = '';
    const off = await request(app).post(`${API}/session`).set('Origin', ORIGIN).send({ initData: initData(1) });
    process.env.TELEGRAM_BOT_TOKEN = BOT_TOKEN;
    expect(off.status).toBe(503);
  });

  it('tokens work only as driver tokens, and stop working when the driver is unlinked or deactivated', async () => {
    const d = await driverWithSession('Session Driver');
    expect((await request(app).get(`${API}/route`).set(as(d.token))).status).toBe(200);
    expect((await request(app).get(`${API}/route`)).status).toBe(401);
    // A token signed with the customer/admin secret is not a driver token
    const forged = jwt.sign({ sub: d.id, tgu: String(d.tg), typ: 'drv' }, env.JWT_ACCESS_SECRET, { audience: 'mks-driver', expiresIn: 600 });
    expect((await request(app).get(`${API}/route`).set(as(forged))).status).toBe(401);
    // A customer's cookie session is not a driver session
    const customer = await registerAgent(app, 'mini-customer');
    expect((await customer.agent.get(`${API}/route`)).status).toBe(401);
    // Refresh gives a new token
    const refreshed = await request(app).post(`${API}/session/refresh`).set(as(d.token)).expect(200);
    expect(refreshed.body.data.token).toBeTruthy();
    // Unlinking ends the session at once, and leaves nothing from the old account behind
    await DeliveryPerson.updateOne(
      { _id: d.id },
      { $set: { pendingAction: { type: 'fail_note', routeId: 'r', stopId: 's', expiresAt: new Date(Date.now() + 60_000) }, linkCodeHash: 'x'.repeat(64), linkCodeExpiresAt: new Date(Date.now() + 60_000) } },
    );
    await admin.agent.patch(`/api/v1/admin/delivery-persons/${d.id}`).set('Origin', ORIGIN).send({ unlinkTelegram: true }).expect(200);
    expect((await request(app).get(`${API}/route`).set(as(d.token))).status).toBe(401);
    const after = await DeliveryPerson.findById(d.id).select('+linkCodeHash +linkCodeExpiresAt').lean();
    expect(after.pendingAction?.type ?? null).toBeNull();
    expect(after.linkCodeHash).toBeNull();
    expect(after.linkCodeExpiresAt).toBeNull();
  });
});

describe('driver route in the Mini App', () => {
  it('shows only the driver’s own route, with full details for stops still to deliver', async () => {
    const d = await driverWithSession('Mini Driver');
    const other = await driverWithSession('Other Mini Driver');
    expect((await request(app).get(`${API}/route`).set(as(d.token)).expect(200)).body.data.route).toBeNull();

    const orders = [await fx.makeOrder(north(1000)), await fx.makeOrder(north(2000))];
    const created = (await fx.createRoute(orders, d)).data.route;
    const route = (await request(app).get(`${API}/route`).set(as(d.token)).expect(200)).body.data.route;
    expect(route).toMatchObject({ id: created.id, status: 'assigned', version: 1 });
    expect(route.deliveryPerson).toBeUndefined();
    const stop = pendingStops(route)[0];
    expect(stop.customer).toMatchObject({ phone: '9876501234' });
    expect(stop.customer.line1).toMatch(/Bus Stand Road/);
    expect(stop.payment.codAmountPaise).toBeGreaterThan(0);

    const unchanged = await request(app).get(`${API}/route?since=1`).set(as(d.token)).expect(200);
    expect(unchanged.body.data).toEqual({ unchanged: true, version: 1 });
    expect((await request(app).get(`${API}/route`).set(as(other.token)).expect(200)).body.data.route).toBeNull();

    // Other driver cannot act on this route's stops
    await request(app).post(`${API}/route/start`).set(as(other.token)).expect(404);
    const steal = await request(app).post(`${API}/stops/${stop.id}/deliver`).set(as(other.token));
    expect(steal.status).toBe(404);

    // Start, deliver (idempotent), fail with validation
    const notStarted = await request(app).post(`${API}/stops/${stop.id}/deliver`).set(as(d.token));
    expect(notStarted.body.code).toBe('ROUTE_NOT_STARTED');
    await request(app).post(`${API}/route/start`).set(as(d.token)).expect(200);
    const done = await request(app).post(`${API}/stops/${stop.id}/deliver`).set(as(d.token)).expect(200);
    expect(done.body.data.alreadyDone).toBe(false);
    const again = await request(app).post(`${API}/stops/${stop.id}/deliver`).set(as(d.token)).expect(200);
    expect(again.body.data.alreadyDone).toBe(true);
    const finishedStop = again.body.data.route.stops.find((s) => s.id === stop.id);
    expect(finishedStop.customer).toEqual({ firstName: expect.stringMatching(/^Cust\d+$/), area: 'Jarhagaon' }); // no address/phone once done

    const s2 = pendingStops(again.body.data.route)[0];
    await request(app).post(`${API}/stops/${s2.id}/fail`).set(as(d.token)).send({ reason: 'other', note: '' }).expect(400);
    await request(app).post(`${API}/stops/${s2.id}/fail`).set(as(d.token)).send({ reason: 'bogus' }).expect(400);
    const failed = await request(app).post(`${API}/stops/${s2.id}/fail`).set(as(d.token)).send({ reason: 'address_not_found', note: 'No house number' }).expect(200);
    expect(failed.body.data.route.status).toBe('completed');
    expect((await Order.findById(orders[1].id).lean()).lastDeliveryFailure).toMatchObject({ reason: 'address_not_found', note: 'No house number' });
    expect((await Order.findById(orders[0].id).lean()).status).toBe('Delivered');
  });

  it('stores Mini App locations for the active route and rejects bad ones', async () => {
    const d = await driverWithSession('Location Mini');
    const o = await fx.makeOrder(north(1500));
    const route = (await fx.createRoute([o], d)).data.route;
    const here = north(300);
    const res = await request(app).post(`${API}/location`).set(as(d.token)).send({ ...here, accuracyMeters: 9 }).expect(200);
    expect(res.body.data.stored).toBe(true);
    expect(await DeliveryRoute.findById(route.id).lean()).toMatchObject({ locationSource: 'mini_app', locationAccuracyMeters: 9 });
    await request(app).post(`${API}/location`).set(as(d.token)).send({ lat: 0, lng: 0 }).expect(400);
    await request(app).post(`${API}/location`).set(as(d.token)).send({ lat: 'x', lng: 81 }).expect(400);
    await request(app).post(`${API}/location`).set(as(d.token)).send({ ...here, driverId: 'someone' }).expect(400);
  });
});
