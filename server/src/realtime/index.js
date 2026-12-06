import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { TicketError, verifyDriverTicket, verifyTicket } from './ticket.js';

/**
 * Socket.IO realtime layer (ARCHITECTURE.md §13).
 *
 * Rooms
 *  - `product:<id>`  public; anyone may subscribe to product ids they are looking at.
 *                    Receives `stock:update` only — never customer or order data.
 *  - `user:<id>`     joined automatically from a verified ticket; never by request.
 *  - `admin`         joined automatically when the ticket's account is an admin.
 *  - `driver:<id>`   joined only with a driver ticket (delivery Mini App); gets `route:update` signals.
 *
 * All server-side emits go through `realtimeBus` first, so code can publish
 * without a running Socket.IO server (tests, scripts) and tests can observe events.
 */

export const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(50);

export const MAX_PRODUCT_ROOMS = 120;
const MAX_IDS_PER_SUBSCRIBE = 60;
const objectIdRe = /^[a-f\d]{24}$/i;

const ADMIN_EVENTS = new Set(['order:new', 'order:update', 'inventory:low', 'payment:late_capture', 'route:update']);
const DRIVER_EVENTS = new Set(['route:update']);
const USER_EVENTS = new Set(['order:update']);

let io = null;

// ---------- publishing API (used by services) ----------

/** Public stock event. Only stock fields are forwarded (no prices, users or orders). */
export function emitStockUpdate({ productId, variantId, stock, stockUnit, kind, status }) {
  const payload = {
    productId: String(productId),
    variantId: String(variantId),
    stock,
    stockUnit,
    kind,
    status,
  };
  realtimeBus.emit('emit', { room: `product:${payload.productId}`, event: 'stock:update', payload });
}

/** Admin-room event (`order:new`, `order:update`, `inventory:low`, `payment:late_capture`). */
export function emitToAdmins(event, payload) {
  if (!ADMIN_EVENTS.has(event)) throw new Error(`Unknown admin realtime event: ${event}`);
  realtimeBus.emit('emit', { room: 'admin', event, payload });
}

/** Private event for one customer (`order:update`). */
export function emitToUser(userId, event, payload) {
  if (!USER_EVENTS.has(event)) throw new Error(`Unknown user realtime event: ${event}`);
  if (!objectIdRe.test(String(userId))) throw new Error('emitToUser needs a user id');
  realtimeBus.emit('emit', { room: `user:${userId}`, event, payload });
}

/** Event for one delivery person's Mini App (`route:update`: a signal to re-fetch, no customer data). */
export function emitToDriver(driverId, event, payload) {
  if (!DRIVER_EVENTS.has(event)) throw new Error(`Unknown driver realtime event: ${event}`);
  if (!objectIdRe.test(String(driverId))) throw new Error('emitToDriver needs a delivery person id');
  realtimeBus.emit('emit', { room: `driver:${driverId}`, event, payload });
}

realtimeBus.on('emit', ({ room, event, payload }) => {
  if (io) io.to(room).emit(event, payload);
});

// ---------- Socket.IO server ----------

function originAllowed(origin, origins) {
  // Browsers always send Origin on websocket upgrades / cross-origin polling.
  // Requests without one are non-browser clients (same policy as the REST CORS check).
  return !origin || origins.includes(origin);
}

/**
 * Attaches Socket.IO to the HTTP server. CORS and the upgrade Origin check are
 * restricted to the frontend origin(s) from CLIENT_ORIGIN.
 */
export function attachRealtime(httpServer, { origins = env.clientOrigins } = {}) {
  io = new Server(httpServer, {
    path: '/socket.io',
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: origins, credentials: true, methods: ['GET', 'POST'] },
    allowRequest: (req, cb) => cb(null, originAllowed(req.headers.origin, origins)),
  });

  io.use(async (socket, next) => {
    const ticket = socket.handshake.auth?.ticket;
    const driverTicket = socket.handshake.auth?.driverTicket;
    socket.data.identity = null; // anonymous: public product rooms only
    socket.data.driver = null;
    if (driverTicket) {
      try {
        socket.data.driver = await verifyDriverTicket(driverTicket);
        return next();
      } catch (e) {
        const err = new Error('Realtime authentication failed');
        err.data = { code: e instanceof TicketError ? e.code : 'REALTIME_TICKET_INVALID' };
        return next(err);
      }
    }
    if (ticket === undefined || ticket === null || ticket === '') return next();
    try {
      socket.data.identity = await verifyTicket(ticket);
      return next();
    } catch (e) {
      const err = new Error('Realtime authentication failed');
      err.data = { code: e instanceof TicketError ? e.code : 'REALTIME_TICKET_INVALID' };
      return next(err);
    }
  });

  io.on('connection', (socket) => {
    const identity = socket.data.identity;
    if (identity) {
      socket.join(`user:${identity.userId}`);
      if (identity.role === 'admin') socket.join('admin');
    }
    if (socket.data.driver) socket.join(`driver:${socket.data.driver.driverId}`);

    const productRooms = () => [...socket.rooms].filter((r) => r.startsWith('product:'));

    socket.on('stock:subscribe', (ids, ack) => {
      const list = Array.isArray(ids) ? ids.slice(0, MAX_IDS_PER_SUBSCRIBE) : [];
      const valid = [...new Set(list.filter((id) => typeof id === 'string' && objectIdRe.test(id)))];
      const room = (id) => `product:${id.toLowerCase()}`;
      const room0 = productRooms().length;
      const toJoin = valid.map(room).filter((r) => !socket.rooms.has(r)).slice(0, Math.max(0, MAX_PRODUCT_ROOMS - room0));
      if (toJoin.length) socket.join(toJoin);
      if (typeof ack === 'function') ack({ ok: true, rooms: productRooms().length, rejected: list.length - valid.length });
    });

    socket.on('stock:unsubscribe', (ids) => {
      if (!Array.isArray(ids)) return;
      for (const id of ids.slice(0, MAX_IDS_PER_SUBSCRIBE)) {
        if (typeof id === 'string' && objectIdRe.test(id)) socket.leave(`product:${id.toLowerCase()}`);
      }
    });
    // No generic "join" handler exists: user and admin rooms come only from a verified ticket.
  });

  return io;
}

export function getIO() {
  return io;
}

export async function closeRealtime() {
  if (!io) return;
  const current = io;
  io = null;
  await new Promise((resolve) => current.close(() => resolve()));
}

export const isObjectIdString = (v) => typeof v === 'string' && objectIdRe.test(v) && mongoose.isValidObjectId(v);
