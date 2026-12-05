import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, pickLoose, pickPackaged, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { User } from '../src/models/User.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { attachRealtime, closeRealtime, emitToAdmins, emitToUser } from '../src/realtime/index.js';
import { change } from '../src/services/inventory.service.js';

let app;
let server;
let url;
const sockets = [];

beforeAll(async () => {
  app = await setupTestApp();
  await InventoryMovement.init();
  server = http.createServer(app);
  attachRealtime(server, { origins: [ORIGIN] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
}, 120_000);

afterAll(async () => {
  for (const s of sockets) s.close();
  await closeRealtime();
  await teardown();
});

function connect(opts = {}) {
  const s = ioClient(url, { path: '/socket.io', transports: ['websocket'], reconnection: false, forceNew: true, ...opts });
  sockets.push(s);
  return s;
}
const connected = (s) =>
  new Promise((resolve, reject) => {
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const connectError = (s) =>
  new Promise((resolve, reject) => {
    s.once('connect', () => reject(new Error('should not connect')));
    s.once('connect_error', (e) => resolve(e));
  });
const nextEvent = (s, event, ms = 1500) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    s.once(event, (p) => {
      clearTimeout(t);
      resolve(p);
    });
  });
/** Resolves with all `event` payloads received within `ms`. */
const collect = (s, event, ms = 400) =>
  new Promise((resolve) => {
    const got = [];
    const fn = (p) => got.push(p);
    s.on(event, fn);
    setTimeout(() => {
      s.off(event, fn);
      resolve(got);
    }, ms);
  });
const subscribe = (s, ids) => new Promise((resolve) => s.emit('stock:subscribe', ids, resolve));

async function ticketFor(agent) {
  const r = await agent.post('/api/v1/realtime/ticket').set('Origin', ORIGIN).expect(200);
  expect(r.headers['cache-control']).toBe('no-store');
  return r.body.data.ticket;
}

describe('realtime ticket endpoint', () => {
  it('requires a logged-in user and the frontend origin', async () => {
    expect((await request(app).post('/api/v1/realtime/ticket')).status).toBe(401);
    const { agent } = await registerAgent(app, 'tk');
    expect((await agent.post('/api/v1/realtime/ticket').set('Origin', 'https://evil.example')).status).toBe(403);
    const r = await agent.post('/api/v1/realtime/ticket').set('Origin', ORIGIN).expect(200);
    expect(r.body.data.expiresIn).toBe(60);
  });
});

describe('public product rooms', () => {
  it('anonymous clients get stock:update for subscribed products only, with stock fields only', async () => {
    const a = await pickPackaged(30);
    const b = await pickPackaged(31);
    await setStock(a.variantId, 9);
    const s = await connected(connect());
    const ack = await subscribe(s, [a.productId, 'not-an-id', { $ne: 1 }]);
    expect(ack).toMatchObject({ ok: true, rooms: 1, rejected: 2 });

    const pending = nextEvent(s, 'stock:update');
    const others = collect(s, 'stock:update', 600);
    await change({ variantId: b.variantId, delta: 1, reason: 'restock', actor: { type: 'system' } }); // not subscribed
    await change({ variantId: a.variantId, delta: -2, reason: 'order_placed', reference: 'RT-1', actor: { type: 'customer' } });
    const msg = await pending;
    expect(msg).toEqual({ productId: a.productId, variantId: a.variantId, stock: 7, stockUnit: 'pack', kind: 'packaged', status: 'in_stock' });
    expect(Object.keys(msg).sort()).toEqual(['kind', 'productId', 'status', 'stock', 'stockUnit', 'variantId']);
    expect((await others).every((p) => p.productId === a.productId)).toBe(true);
  });

  it('loose stock events carry grams and kind', async () => {
    const { productId, variantId } = await pickLoose(6);
    await setStock(variantId, 1500);
    const s = await connected(connect());
    await subscribe(s, [productId]);
    const pending = nextEvent(s, 'stock:update');
    await change({ variantId, delta: -250, reason: 'order_placed', reference: 'RT-L', actor: { type: 'customer' } });
    expect(await pending).toMatchObject({ stock: 1250, stockUnit: 'g', kind: 'loose' });
  });

  it('unsubscribe stops events', async () => {
    const { productId, variantId } = await pickPackaged(32);
    const s = await connected(connect());
    await subscribe(s, [productId]);
    s.emit('stock:unsubscribe', [productId]);
    await new Promise((r) => setTimeout(r, 50));
    const got = collect(s, 'stock:update');
    await change({ variantId, delta: 1, reason: 'restock', actor: { type: 'system' } });
    expect(await got).toEqual([]);
  });
});

describe('unauthorized realtime connections', () => {
  it('rejects malformed, tampered, reused and expired tickets', async () => {
    const { agent } = await registerAgent(app, 'rt');
    expect((await connectError(connect({ auth: { ticket: 'garbage' } }))).data.code).toBe('REALTIME_TICKET_INVALID');

    const t = await ticketFor(agent);
    const [h, p, sig] = t.split('.');
    const forged = JSON.parse(Buffer.from(p, 'base64url').toString());
    forged.role = 'admin';
    const tampered = `${h}.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}`;
    expect((await connectError(connect({ auth: { ticket: tampered } }))).data.code).toBe('REALTIME_TICKET_INVALID');

    await connected(connect({ auth: { ticket: t } }));
    expect((await connectError(connect({ auth: { ticket: t } }))).data.code).toBe('REALTIME_TICKET_USED');

    const old = await ticketFor(agent);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 });
    try {
      expect((await connectError(connect({ auth: { ticket: old } }))).data.code).toBe('REALTIME_TICKET_EXPIRED');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a ticket is revoked by logout-everywhere (token version) or deactivation', async () => {
    const { agent, userId } = await registerAgent(app, 'rev');
    const t = await ticketFor(agent);
    await User.updateOne({ _id: userId }, { $inc: { refreshTokenVersion: 1 } });
    expect((await connectError(connect({ auth: { ticket: t } }))).data.code).toBe('REALTIME_TICKET_INVALID');

    const other = await registerAgent(app, 'deact');
    const t2 = await ticketFor(other.agent);
    await User.updateOne({ _id: other.userId }, { $set: { isActive: false } });
    expect((await connectError(connect({ auth: { ticket: t2 } }))).data.code).toBe('REALTIME_TICKET_INVALID');
  });

  it('rejects a browser handshake from another origin', async () => {
    const e = await connectError(connect({ extraHeaders: { origin: 'https://evil.example' } }));
    expect(e).toBeTruthy();
    await connected(connect({ extraHeaders: { origin: ORIGIN } }));
  });
});

describe('private rooms come only from a verified identity', () => {
  it('user:<id> and admin events reach only the right sockets; clients cannot join rooms by name', async () => {
    const alice = await registerAgent(app, 'alice');
    const bob = await registerAgent(app, 'bob');
    const boss = await registerAdmin(app);
    const sA = await connected(connect({ auth: { ticket: await ticketFor(alice.agent) } }));
    const sB = await connected(connect({ auth: { ticket: await ticketFor(bob.agent) } }));
    const sAdmin = await connected(connect({ auth: { ticket: await ticketFor(boss.agent) } }));
    const anon = await connected(connect());

    // Attempts to self-join private rooms (no such handlers exist; must have no effect)
    for (const s of [sB, anon]) {
      s.emit('join', `user:${alice.userId}`);
      s.emit('join', 'admin');
      s.emit('subscribe', 'admin');
      await subscribe(s, [`user:${alice.userId}`, 'admin']);
    }
    await new Promise((r) => setTimeout(r, 50));

    const aGot = collect(sA, 'order:update');
    const bGot = collect(sB, 'order:update');
    const anonGot = collect(anon, 'order:update');
    const adminLow = collect(sAdmin, 'inventory:low');
    const custLow = collect(sA, 'inventory:low');
    const anonLow = collect(anon, 'inventory:low');

    emitToUser(alice.userId, 'order:update', { orderId: 'MKS-TEST-1', status: 'confirmed' });
    emitToAdmins('inventory:low', { sku: 'X', stock: 1 });

    expect(await aGot).toEqual([{ orderId: 'MKS-TEST-1', status: 'confirmed' }]);
    expect(await bGot).toEqual([]);
    expect(await anonGot).toEqual([]);
    expect(await adminLow).toEqual([{ sku: 'X', stock: 1 }]);
    expect(await custLow).toEqual([]);
    expect(await anonLow).toEqual([]);
  });

  it('only whitelisted events can be emitted to private rooms', () => {
    expect(() => emitToAdmins('anything', {})).toThrow();
    expect(() => emitToUser('not-an-id', 'order:update', {})).toThrow();
    expect(() => emitToUser('64b000000000000000000000', 'stock:update', {})).toThrow();
  });
});

describe('disconnection and polling fallback', () => {
  it('a client that missed events while disconnected gets current stock from GET /products/stock', async () => {
    const { productId, variantId } = await pickPackaged(33);
    await setStock(variantId, 20);
    const s = await connected(connect());
    await subscribe(s, [productId]);
    s.disconnect();
    const missed = collect(s, 'stock:update');
    await change({ variantId, delta: -5, reason: 'order_placed', reference: 'RT-OFF', actor: { type: 'customer' } });
    expect(await missed).toEqual([]);

    const poll = await request(app).get(`/api/v1/products/stock?ids=${productId}`).expect(200);
    expect(poll.headers['cache-control']).toBe('no-store');
    const row = poll.body.data.items.find((i) => i.variantId === variantId);
    expect(row).toMatchObject({ productId, stock: 15, stockUnit: 'pack', kind: 'packaged', status: 'in_stock' });

    // reconnect + resubscribe resumes live updates
    s.connect();
    await connected(s);
    await subscribe(s, [productId]);
    const pending = nextEvent(s, 'stock:update');
    await change({ variantId, delta: -1, reason: 'order_placed', reference: 'RT-ON', actor: { type: 'customer' } });
    expect((await pending).stock).toBe(14);
  });

  it('validates ids and does not route /products/stock to the product-detail handler', async () => {
    expect((await request(app).get('/api/v1/products/stock')).status).toBe(400);
    expect((await request(app).get('/api/v1/products/stock?ids=abc')).status).toBe(400);
    const many = Array.from({ length: 61 }, (_, i) => i.toString(16).padStart(24, '0')).join(',');
    expect((await request(app).get(`/api/v1/products/stock?ids=${many}`)).status).toBe(400);
    const none = await request(app).get('/api/v1/products/stock?ids=000000000000000000000000').expect(200);
    expect(none.body.data.items).toEqual([]);
    // the product detail route still works
    const { product } = await pickPackaged(0);
    expect((await request(app).get(`/api/v1/products/${product.slug}`)).status).toBe(200);
  });
});
