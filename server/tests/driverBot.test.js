import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { north, pendingStops, routeFixtures } from './deliveryRoutes.helpers.js';
import { Order } from '../src/models/Order.js';
import { DeliveryPerson } from '../src/models/DeliveryPerson.js';
import { DeliveryRoute } from '../src/models/DeliveryRoute.js';
import { WebhookEvent } from '../src/models/WebhookEvent.js';
import { setTelegramTransport } from '../src/services/telegram/botApi.js';
import { startDriverBot, stopDriverBot } from '../src/services/telegram/driverBot.service.js';

// Fake values only. A fake transport records Bot API calls: nothing reaches Telegram.
const FAKE = {
  TELEGRAM_BOT_TOKEN: '000000:fake-test-token-not-real',
  TELEGRAM_WEBHOOK_SECRET: 'test_webhook_secret_0123456789_abcdefghij',
  TELEGRAM_BOT_USERNAME: 'TestKiranaBot',
};
const HOOK = '/api/v1/telegram/webhook';

let app;
let admin;
let fx;
let calls = [];
let failSend = false;
let updateId = 1000;
let msgId = 1;
const silent = { error: () => {} };

beforeAll(async () => {
  Object.assign(process.env, FAKE);
  setTelegramTransport(async (method, params) => {
    calls.push({ method, params });
    if (failSend && method === 'sendMessage') throw new Error('Telegram 502: Bad Gateway');
    return method === 'sendMessage' ? { message_id: msgId++ } : true;
  });
  app = await setupTestApp();
  admin = await registerAdmin(app);
  fx = await routeFixtures(app, admin, 'botcust');
  startDriverBot({ logger: silent });
});
afterAll(async () => {
  stopDriverBot();
  setTelegramTransport();
  for (const k of Object.keys(FAKE)) process.env[k] = '';
  await teardown();
});
beforeEach(() => {
  calls = [];
  failSend = false;
});

const sent = (method = 'sendMessage') => calls.filter((c) => c.method === method).map((c) => c.params);
const lastText = () => sent().at(-1)?.text || '';
const hook = (update, secret = FAKE.TELEGRAM_WEBHOOK_SECRET) => {
  const req = request(app).post(HOOK);
  if (secret !== null) req.set('X-Telegram-Bot-Api-Secret-Token', secret);
  return req.send({ update_id: ++updateId, ...update });
};
const tgUser = (id, extra = {}) => ({ id, is_bot: false, first_name: 'Test', language_code: 'en', ...extra });
const now = () => Math.floor(Date.now() / 1000);
const msg = (userId, fields, chat = { id: userId, type: 'private' }) => ({ message: { message_id: msgId++, date: now(), chat, from: tgUser(userId), ...fields } });
const text = (userId, t) => msg(userId, { text: t });
const press = (userId, data) => ({ callback_query: { id: `cb${msgId++}`, from: tgUser(userId), data, message: { message_id: msgId++, chat: { id: userId, type: 'private' } } } });

async function linkCode(driverId) {
  const res = await admin.agent.post(`/api/v1/admin/delivery-persons/${driverId}/link-code`).set('Origin', ORIGIN).expect(201);
  return res.body.data.link.split('start=')[1];
}

/** A driver with a linked Telegram account (user id = chat id = tgId). */
async function linkedDriver(tgId, name = `Driver ${tgId}`) {
  const d = await fx.makeDriver(name);
  await hook(text(tgId, `/start ${await linkCode(d.id)}`)).expect(200);
  return d;
}

describe('webhook authentication', () => {
  it('is off without a secret, and rejects a missing or wrong secret header', async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = '';
    await hook(text(1, '/help')).expect(404);
    process.env.TELEGRAM_WEBHOOK_SECRET = FAKE.TELEGRAM_WEBHOOK_SECRET;
    await hook(text(1, '/help'), null).expect(401);
    await hook(text(1, '/help'), 'wrong_secret_wrong_secret_wrong_secret').expect(401);
    expect(calls).toHaveLength(0);
    await hook(text(1, '/help')).expect(200);
  });

  it('handles a repeated update_id once', async () => {
    const update = { update_id: 99_000_001, ...text(2, '/help') };
    const post = () => request(app).post(HOOK).set('X-Telegram-Bot-Api-Secret-Token', FAKE.TELEGRAM_WEBHOOK_SECRET).send(update).expect(200);
    await post();
    const dup = await post();
    expect(dup.body.duplicate).toBe(true);
    expect(sent()).toHaveLength(1);
    expect(await WebhookEvent.countDocuments({ provider: 'telegram', eventId: 'tg:99000001' })).toBe(1);
  });
});

describe('linking a delivery person', () => {
  it('admin gets a one-time link; the code works once and only its hash is stored', async () => {
    const d = await fx.makeDriver('Mohan Lal');
    const res = await admin.agent.post(`/api/v1/admin/delivery-persons/${d.id}/link-code`).set('Origin', ORIGIN).expect(201);
    expect(res.body.data.link).toMatch(/^https:\/\/t\.me\/TestKiranaBot\?start=[A-Za-z0-9_-]{32}$/);
    const code = res.body.data.link.split('start=')[1];
    const stored = await DeliveryPerson.findById(d.id).select('+linkCodeHash').lean();
    expect(stored.linkCodeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.linkCodeHash).not.toContain(code);

    await hook(text(5001, `/start ${code}`)).expect(200);
    expect(lastText()).toContain('Mohan Lal');
    const linked = await DeliveryPerson.findById(d.id).select('+linkCodeHash').lean();
    expect(linked).toMatchObject({ telegramUserId: '5001', telegramChatId: '5001', linkCodeHash: null, language: 'en' });

    await hook(text(5002, `/start ${code}`)).expect(200); // second use
    expect(lastText()).toMatch(/expired|wrong/i);
    expect(await DeliveryPerson.countDocuments({ telegramUserId: '5002' })).toBe(0);
  });

  it('rejects expired codes, a Telegram account already linked to someone else, and group chats', async () => {
    const a = await fx.makeDriver('Expired Code');
    const code = await linkCode(a.id);
    await DeliveryPerson.updateOne({ _id: a.id }, { $set: { linkCodeExpiresAt: new Date(Date.now() - 1000) } });
    await hook(text(5101, `/start ${code}`)).expect(200);
    expect((await DeliveryPerson.findById(a.id).lean()).telegramUserId).toBeNull();

    await linkedDriver(5102, 'First Person');
    const b = await fx.makeDriver('Second Person');
    await hook(text(5102, `/start ${await linkCode(b.id)}`)).expect(200);
    expect(lastText()).toMatch(/already linked/i);
    expect((await DeliveryPerson.findById(b.id).lean()).telegramUserId).toBeNull();

    const c = await fx.makeDriver('Group Chat');
    calls = [];
    await hook(msg(5103, { text: `/start ${await linkCode(c.id)}` }, { id: -100123, type: 'group' })).expect(200);
    expect(calls).toHaveLength(0);
    expect((await DeliveryPerson.findById(c.id).lean()).telegramUserId).toBeNull();
  });

  it('tells strangers the bot is for staff, and refuses link codes without a configured bot username', async () => {
    await hook(text(5201, '/route')).expect(200);
    expect(lastText()).toMatch(/delivery staff/i);
    const d = await fx.makeDriver('No Username');
    process.env.TELEGRAM_BOT_USERNAME = '';
    const res = await admin.agent.post(`/api/v1/admin/delivery-persons/${d.id}/link-code`).set('Origin', ORIGIN);
    process.env.TELEGRAM_BOT_USERNAME = FAKE.TELEGRAM_BOT_USERNAME;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TELEGRAM_NOT_CONFIGURED');
    const customer = await registerAgent(app, 'botnotadmin');
    const denied = await customer.agent.post(`/api/v1/admin/delivery-persons/${d.id}/link-code`).set('Origin', ORIGIN);
    expect([401, 403, 404]).toContain(denied.status);
  });
});

describe('delivering through the bot', () => {
  let tg;
  let driver;
  let orders;
  let route;

  beforeEach(async () => {
    tg = 6000 + fx.count();
    driver = await linkedDriver(tg);
    orders = [await fx.makeOrder(north(1000)), await fx.makeOrder(north(2000))];
    calls = [];
    route = (await fx.createRoute(orders, driver)).data.route;
    await vi.waitFor(() => expect(sent().length).toBeGreaterThan(0));
  });

  it('sends the new route to the driver with first name and area only', async () => {
    const m = sent().at(-1);
    expect(m.chat_id).toBe(String(tg));
    expect(m.text).toContain(route.routeId);
    expect(m.text).toMatch(/Cust\d+/);
    expect(m.text).not.toContain('Kumar');
    expect(m.text).not.toContain('Bus Stand Road');
    expect(m.text).not.toContain('9876501234');
    expect(m.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === `st:${route.id}`)).toBe(true);
    expect((await DeliveryRoute.findById(route.id).lean()).telegramMessage).toMatchObject({ chatId: String(tg), version: 1 });
  });

  it('start, then delivered: orders move through the lifecycle and a duplicate tap changes nothing', async () => {
    await hook(press(tg, `dl:${pendingStops(route)[0].id}`)).expect(200);
    expect(sent('answerCallbackQuery').at(-1).text).toMatch(/Start delivery/);
    expect((await Order.findById(orders[0].id).lean()).status).toBe('Packed');

    await hook(press(tg, `st:${route.id}`)).expect(200);
    expect((await Order.findById(orders[0].id).lean()).status).toBe('Out for Delivery');
    const card = sent().at(-1);
    const deliverBtn = card.reply_markup.inline_keyboard.flat().find((b) => b.callback_data?.startsWith('dl:'));
    const nav = card.reply_markup.inline_keyboard.flat().find((b) => b.url);
    expect(nav.url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);

    await Promise.all([hook(press(tg, deliverBtn.callback_data)).expect(200), hook(press(tg, deliverBtn.callback_data)).expect(200)]);
    const stopId = deliverBtn.callback_data.slice(3);
    const stop = (await DeliveryRoute.findById(route.id).lean()).stops.find((s) => String(s._id) === stopId);
    const order = await Order.findById(stop.order).lean();
    expect(order).toMatchObject({ status: 'Delivered', payment: { codCollected: true } });
    expect(order.statusHistory.filter((h) => h.status === 'Delivered')).toHaveLength(1);
    expect(order.statusHistory.at(-1)).toMatchObject({ actorType: 'delivery' });
    expect(sent('answerCallbackQuery').map((a) => a.text)).toContain('This stop was already updated.');
  });

  it('other people cannot press a driver’s buttons', async () => {
    await hook(press(tg, `st:${route.id}`)).expect(200);
    const stopId = pendingStops(route)[0].id;
    await hook(press(777001, `dl:${stopId}`)).expect(200); // not linked
    const other = await linkedDriver(777002, 'Other Driver');
    await hook(press(777002, `dl:${stopId}`)).expect(200); // linked, but not their route
    await hook(press(777002, `st:${route.id}`)).expect(200);
    expect((await DeliveryRoute.findById(route.id).lean()).stops.every((s) => s.status === 'pending')).toBe(true);
    expect(other.id).not.toBe(driver.id);
  });

  it('failed delivery: reason buttons, and "other" asks for a note', async () => {
    await hook(press(tg, `st:${route.id}`)).expect(200);
    const [s1, s2] = pendingStops(route);
    await hook(press(tg, `fl:${s1.id}`)).expect(200);
    const reasons = sent().at(-1).reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
    expect(reasons[0]).toBe(`fr:${s1.id}:0`);
    expect(Math.max(...reasons.map((r) => Buffer.byteLength(r)))).toBeLessThanOrEqual(64);

    await hook(press(tg, `fr:${s1.id}:0`)).expect(200);
    let saved = await DeliveryRoute.findById(route.id).lean();
    expect(saved.stops.find((s) => String(s._id) === s1.id)).toMatchObject({ status: 'failed', failureReason: 'customer_unreachable' });
    expect((await Order.findById(saved.stops.find((s) => String(s._id) === s1.id).order).lean().then((o) => o.status))).toBe('Out for Delivery');

    await hook(press(tg, `fr:${s2.id}:6`)).expect(200); // other
    expect(lastText()).toMatch(/reason/i);
    await hook(text(tg, 'ok')).expect(200); // too short
    await hook(text(tg, 'Gate locked, dog in yard')).expect(200);
    saved = await DeliveryRoute.findById(route.id).lean();
    expect(saved.stops.find((s) => String(s._id) === s2.id)).toMatchObject({ status: 'failed', failureReason: 'other', failureNote: 'Gate locked, dog in yard' });
    expect(saved.status).toBe('completed');
  });

  it('one-time and live location are stored; forwarded, picked places and invalid points are not', async () => {
    const here = north(500);
    await hook(msg(tg, { location: { latitude: here.lat, longitude: here.lng, horizontal_accuracy: 12 } })).expect(200);
    let r = await DeliveryRoute.findById(route.id).lean();
    expect(r).toMatchObject({ locationSource: 'telegram_once', locationAccuracyMeters: 12 });
    expect(r.currentLocation.lat).toBeCloseTo(here.lat, 6);

    const before = r.lastLocationAt;
    await hook(msg(tg, { location: { latitude: 22.2, longitude: 81.9 }, forward_origin: { type: 'user' } })).expect(200);
    await hook(msg(tg, { location: { latitude: 22.2, longitude: 81.9 }, venue: { title: 'Shop' } })).expect(200);
    await hook(msg(tg, { location: { latitude: 0, longitude: 0 } })).expect(200);
    r = await DeliveryRoute.findById(route.id).lean();
    expect(r.lastLocationAt).toEqual(before);
    expect(r.currentLocation.lat).toBeCloseTo(here.lat, 6);

    const sentAt = now();
    const live = { message_id: 9_000_001, date: sentAt, chat: { id: tg, type: 'private' }, from: tgUser(tg) };
    await hook({ message: { ...live, location: { latitude: here.lat, longitude: here.lng, live_period: 900 } } }).expect(200);
    r = await DeliveryRoute.findById(route.id).lean();
    expect(r.locationSource).toBe('telegram_live');
    expect(new Date(r.liveLocationUntil).getTime()).toBe((sentAt + 900) * 1000);

    const moved = north(800);
    await hook({ edited_message: { ...live, edit_date: sentAt + 1, location: { latitude: moved.lat, longitude: moved.lng, live_period: 900 } } }).expect(200);
    r = await DeliveryRoute.findById(route.id).lean();
    expect(r.currentLocation.lat).toBeCloseTo(moved.lat, 6);

    await hook({ edited_message: { ...live, edit_date: sentAt + 2, location: { latitude: moved.lat, longitude: moved.lng } } }).expect(200); // stopped sharing
    r = await DeliveryRoute.findById(route.id).lean();
    expect(new Date(r.liveLocationUntil).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('a Telegram outage never undoes a delivery', async () => {
    await hook(press(tg, `st:${route.id}`)).expect(200);
    failSend = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stopId = pendingStops(route)[0].id;
    await hook(press(tg, `dl:${stopId}`)).expect(200);
    const stop = (await DeliveryRoute.findById(route.id).lean()).stops.find((s) => String(s._id) === stopId);
    expect(stop.status).toBe('delivered');
    expect((await Order.findById(stop.order).lean()).status).toBe('Delivered');
    const logged = errors.mock.calls.flat().join(' ');
    expect(logged).not.toContain(FAKE.TELEGRAM_BOT_TOKEN);
    expect(logged).not.toContain('Bus Stand');
    errors.mockRestore();
  });
});
