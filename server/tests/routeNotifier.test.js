import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { north, pendingStops, routeFixtures } from './deliveryRoutes.helpers.js';
import { DeliveryPerson } from '../src/models/DeliveryPerson.js';
import { DeliveryRoute } from '../src/models/DeliveryRoute.js';
import { attachRealtime, closeRealtime } from '../src/realtime/index.js';
import { completeStop, failStop, startRoute } from '../src/services/deliveryRoute.service.js';
import { startRouteNotifier, stopRouteNotifier } from '../src/services/routeNotifier.service.js';
import { setTelegramTransport } from '../src/services/telegram/botApi.js';
import { startDriverBot, stopDriverBot } from '../src/services/telegram/driverBot.service.js';
import { signInitData } from '../src/utils/telegramInitData.js';

// Fake values only; a fake transport records Bot API calls (nothing reaches Telegram).
const FAKE = { TELEGRAM_BOT_TOKEN: '000000:fake-test-token-not-real', TELEGRAM_CHAT_ID: '-1000000000001' };
const OWNER = FAKE.TELEGRAM_CHAT_ID;

let app;
let server;
let url;
let admin;
let fx;
let calls = [];
let msgId = 500;
let failNext = 0; // fail the next N Bot API calls
let editError = null;
let tg = 990000;
const sockets = [];
const silent = { error: () => {} };

beforeAll(async () => {
  Object.assign(process.env, FAKE);
  setTelegramTransport(async (method, params) => {
    calls.push({ method, params });
    if (failNext > 0) {
      failNext -= 1;
      throw new Error('Telegram 502: Bad Gateway');
    }
    if (method === 'editMessageText' && editError) throw new Error(editError);
    return method === 'sendMessage' ? { message_id: ++msgId } : true;
  });
  app = await setupTestApp();
  server = http.createServer(app);
  attachRealtime(server, { origins: [ORIGIN] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  admin = await registerAdmin(app);
  fx = await routeFixtures(app, admin, 'notify');
  startDriverBot({ logger: silent });
  startRouteNotifier({ logger: silent, debounce: 20, retry: 80 });
}, 180_000);

afterAll(async () => {
  stopRouteNotifier();
  stopDriverBot();
  setTelegramTransport();
  for (const s of sockets) s.close();
  await closeRealtime();
  for (const k of Object.keys(FAKE)) process.env[k] = '';
  await teardown();
});

beforeEach(() => {
  calls = [];
  failNext = 0;
  editError = null;
});

const of = (method, chat) => calls.filter((c) => c.method === method && (!chat || String(c.params.chat_id) === String(chat))).map((c) => c.params);

async function linkedDriver(name) {
  tg += 1;
  const d = await fx.makeDriver(name);
  await DeliveryPerson.updateOne({ _id: d.id }, { $set: { telegramUserId: String(tg), telegramChatId: String(tg), linkedAt: new Date(), language: 'en' } });
  return { ...d, tg };
}

/** A linked driver with an assigned route of `n` stops, after the assignment message went out. */
async function assigned(name, n = 2) {
  const d = await linkedDriver(name);
  const orders = [];
  for (let i = 0; i < n; i += 1) orders.push(await fx.makeOrder(north(1000 * (i + 1))));
  const route = (await fx.createRoute(orders, d)).data.route;
  await vi.waitFor(async () => expect((await DeliveryRoute.findById(route.id).lean()).telegramMessage.messageId).toBeTruthy());
  calls = [];
  return { d, orders, route };
}

function connect(auth) {
  const s = ioClient(url, { path: '/socket.io', transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: { Origin: ORIGIN }, auth });
  sockets.push(s);
  return s;
}
const connected = (s) => new Promise((res, rej) => (s.once('connect', () => res(s)), s.once('connect_error', rej)));
const refused = (s) => new Promise((res, rej) => (s.once('connect', () => rej(new Error('should not connect'))), s.once('connect_error', res)));

async function driverToken(d) {
  const initData = signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: d.tg, first_name: 'T' }) }, FAKE.TELEGRAM_BOT_TOKEN);
  return (await request(app).post('/api/v1/driver/session').set('Origin', ORIGIN).send({ initData }).expect(201)).body.data.token;
}
async function driverTicket(token) {
  return (await request(app).post('/api/v1/driver/realtime-ticket').set({ Authorization: `Bearer ${token}`, Origin: ORIGIN }).expect(200)).body.data.ticket;
}

describe('live route signals', () => {
  it('the driver’s socket gets only their own route signals; admins get all of them', async () => {
    const a = await linkedDriver('Socket A');
    const b = await linkedDriver('Socket B');
    const sa = await connected(connect({ driverTicket: await driverTicket(await driverToken(a)) }));
    const sb = await connected(connect({ driverTicket: await driverTicket(await driverToken(b)) }));
    const adminTicket = (await admin.agent.post('/api/v1/realtime/ticket').set('Origin', ORIGIN).expect(200)).body.data.ticket;
    const sAdmin = await connected(connect({ ticket: adminTicket }));
    const got = { a: [], b: [], admin: [] };
    sa.on('route:update', (p) => got.a.push(p));
    sb.on('route:update', (p) => got.b.push(p));
    sAdmin.on('route:update', (p) => got.admin.push(p));

    const o = await fx.makeOrder(north(1200));
    const route = (await fx.createRoute([o], a)).data.route;
    await vi.waitFor(() => expect(got.a.some((p) => p.id === route.id && p.kind === 'assigned')).toBe(true));
    await vi.waitFor(() => expect(got.admin.some((p) => p.id === route.id)).toBe(true));
    expect(got.b).toHaveLength(0);
    const payload = got.a[0];
    expect(Object.keys(payload).sort()).toEqual(['id', 'kind', 'reason', 'routeId', 'status', 'version']);
  });

  it('refuses reused, forged and revoked driver tickets', async () => {
    const d = await linkedDriver('Ticket Driver');
    const token = await driverToken(d);
    const ticket = await driverTicket(token);
    await connected(connect({ driverTicket: ticket }));
    expect((await refused(connect({ driverTicket: ticket }))).data.code).toBe('REALTIME_TICKET_USED');
    const customer = await registerAgent(app, 'notify-cust');
    const custTicket = (await customer.agent.post('/api/v1/realtime/ticket').set('Origin', ORIGIN).expect(200)).body.data.ticket;
    expect((await refused(connect({ driverTicket: custTicket }))).data.code).toBe('REALTIME_TICKET_INVALID');
    const second = await driverTicket(token);
    await DeliveryPerson.updateOne({ _id: d.id }, { $set: { active: false } });
    expect((await refused(connect({ driverTicket: second }))).data.code).toBe('REALTIME_TICKET_INVALID');
  });
});

describe('driver Telegram card stays in step', () => {
  it('edits the one route card as the route moves on, instead of sending new messages', async () => {
    const { d, route } = await assigned('Card Driver');
    const cardId = (await DeliveryRoute.findById(route.id).lean()).telegramMessage.messageId;
    await startRoute(route.id, { deliveryPersonId: d.id }); // e.g. from the Mini App
    await vi.waitFor(() => expect(of('editMessageText', d.tg).length).toBeGreaterThan(0));
    const edit = of('editMessageText', d.tg).at(-1);
    expect(edit.message_id).toBe(cardId);
    expect(edit.text).toMatch(/Next stop 1\/2/);
    expect(of('sendMessage', d.tg)).toHaveLength(0);

    calls = [];
    await completeStop(route.id, pendingStops(route)[0].id, { deliveryPersonId: d.id });
    await vi.waitFor(() => expect(of('editMessageText', d.tg).some((e) => /Next stop 2\/2/.test(e.text))).toBe(true));
    expect(of('sendMessage', d.tg)).toHaveLength(0);
    expect((await DeliveryRoute.findById(route.id).lean()).telegramMessage.version).toBe((await DeliveryRoute.findById(route.id).lean()).routeVersion);
  });

  it('sends a new card when the old one cannot be edited; "not modified" sends nothing', async () => {
    const { d, route } = await assigned('Old Card Driver');
    editError = 'Telegram 400: Bad Request: message to edit not found';
    await startRoute(route.id, { deliveryPersonId: d.id });
    await vi.waitFor(() => expect(of('sendMessage', d.tg)).toHaveLength(1));
    const newId = msgId;
    expect((await DeliveryRoute.findById(route.id).lean()).telegramMessage.messageId).toBe(newId);

    calls = [];
    editError = 'Telegram 400: Bad Request: message is not modified';
    await DeliveryRoute.updateOne({ _id: route.id }, { $inc: { routeVersion: 1 } });
    const { scheduleProbe } = await import('../src/services/routeNotifier.service.js').then((m) => ({ scheduleProbe: m.syncDriverCard }));
    expect(await scheduleProbe(route.id)).toBe('edited');
    expect(of('sendMessage', d.tg)).toHaveLength(0);
  });

  it('retries once later when Telegram is down, and the delivery is never affected', async () => {
    const { d, route } = await assigned('Retry Driver');
    failNext = 1;
    await startRoute(route.id, { deliveryPersonId: d.id });
    expect((await DeliveryRoute.findById(route.id).lean()).status).toBe('in_progress');
    await vi.waitFor(() => expect(of('editMessageText', d.tg).length).toBeGreaterThanOrEqual(2), { timeout: 3000 });
    const r = await DeliveryRoute.findById(route.id).lean();
    expect(r.telegramMessage.version).toBe(r.routeVersion);
  });
});

describe('store-made changes notify the driver', () => {
  it('admin cancelling an order on the route: driver gets a new message and the old card loses its buttons', async () => {
    const { d, orders, route } = await assigned('Store Change Driver');
    const oldCard = (await DeliveryRoute.findById(route.id).lean()).telegramMessage.messageId;
    await startRoute(route.id, { deliveryPersonId: d.id });
    await vi.waitFor(() => expect(of('editMessageText', d.tg).length).toBeGreaterThan(0));
    calls = [];
    await admin.agent.post(`/api/v1/admin/orders/${orders[0].orderId}/cancel`).set('Origin', ORIGIN).send({ reasonCode: 'customer_unreachable', reasonNote: '' }).expect(200);
    await vi.waitFor(() => expect(of('sendMessage', d.tg).some((m) => /cancelled .*order/i.test(m.text))).toBe(true));
    const msg = of('sendMessage', d.tg).find((m) => /cancelled/i.test(m.text));
    expect(msg.text).toMatch(/Skip this stop/);
    expect(msg.text).not.toMatch(/Kumar|Bus Stand/);
    expect(of('editMessageReplyMarkup', d.tg).some((e) => e.message_id === oldCard)).toBe(true);
  });

  it('admin cancelling the route tells the driver to bring the orders back', async () => {
    const { d, route } = await assigned('Cancelled Driver');
    await admin.agent.post(`/api/v1/admin/routes/${route.id}/cancel`).set('Origin', ORIGIN).expect(200);
    await vi.waitFor(() => expect(of('sendMessage', d.tg).some((m) => m.text.includes(`cancelled route ${route.routeId}`))).toBe(true));
  });
});

describe('shop owner alerts', () => {
  it('a failed delivery and the finished route reach the owner chat, without the address', async () => {
    const { d, route } = await assigned('Owner Alert Driver');
    await startRoute(route.id, { deliveryPersonId: d.id });
    const [s1, s2] = pendingStops(route);
    await failStop(route.id, s1.id, { deliveryPersonId: d.id, reason: 'customer_not_home', note: 'Locked house' });
    await vi.waitFor(() => expect(of('sendMessage', OWNER).some((m) => m.text.includes(`Delivery failed: ${s1.orderId}`))).toBe(true));
    const alert = of('sendMessage', OWNER).find((m) => m.text.includes('Delivery failed'));
    expect(alert.text).toMatch(/customer not home — Locked house/);
    expect(alert.text).toContain('Owner Alert Driver');
    expect(alert.text).not.toMatch(/Bus Stand|9876501234|Kumar/);

    await completeStop(route.id, s2.id, { deliveryPersonId: d.id });
    await vi.waitFor(() => expect(of('sendMessage', OWNER).some((m) => m.text.includes(`Route ${route.routeId} finished`) && /delivered 1, failed 1/.test(m.text))).toBe(true));
  });
});
