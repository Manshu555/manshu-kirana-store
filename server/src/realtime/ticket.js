import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { DeliveryPerson } from '../models/DeliveryPerson.js';

/**
 * 60-second signed realtime tickets (ARCHITECTURE.md §13).
 * The browser gets one from `POST /realtime/ticket` (cookie-authenticated) and
 * passes it in the Socket.IO handshake `auth`. Tickets are single-use: a used
 * `jti` is remembered until the ticket would have expired anyway.
 *
 * Limitation: the used-ticket memory is per process. That matches the single
 * Render instance (§17.2); several instances would need a shared store.
 */

export const TICKET_TTL_SECONDS = 60;
const AUDIENCE = 'mks-realtime';

const secret = env.REALTIME_TICKET_SECRET || crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update('realtime-ticket-v1').digest('hex');

const usedJtis = new Map(); // jti -> expiry (ms)

function pruneUsed(now = Date.now()) {
  for (const [jti, exp] of usedJtis) if (exp <= now) usedJtis.delete(jti);
}

export function issueTicket(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { sub: String(user._id), role: user.role, ver: user.refreshTokenVersion ?? 0, typ: 'rt' },
    secret,
    { expiresIn: TICKET_TTL_SECONDS, jwtid: jti, audience: AUDIENCE, algorithm: 'HS256' },
  );
  return { ticket: token, expiresIn: TICKET_TTL_SECONDS };
}

export class TicketError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Verifies a ticket and returns the identity it grants. Throws TicketError. */
export async function verifyTicket(token) {
  if (typeof token !== 'string' || token.length > 2048) throw new TicketError('REALTIME_TICKET_INVALID');
  let payload;
  try {
    payload = jwt.verify(token, secret, { audience: AUDIENCE, algorithms: ['HS256'] });
  } catch (e) {
    throw new TicketError(e.name === 'TokenExpiredError' ? 'REALTIME_TICKET_EXPIRED' : 'REALTIME_TICKET_INVALID');
  }
  if (payload.typ !== 'rt' || !payload.jti || !payload.sub) throw new TicketError('REALTIME_TICKET_INVALID');

  pruneUsed();
  if (usedJtis.has(payload.jti)) throw new TicketError('REALTIME_TICKET_USED');
  usedJtis.set(payload.jti, payload.exp * 1000);

  // Re-check the account: a logout-everywhere / deactivation since issue revokes the ticket.
  const user = await User.findById(payload.sub).select('role isActive refreshTokenVersion').lean();
  if (!user || !user.isActive || (user.refreshTokenVersion ?? 0) !== payload.ver) {
    throw new TicketError('REALTIME_TICKET_INVALID');
  }
  return { userId: String(user._id), role: user.role };
}

/**
 * Driver tickets (delivery Mini App): issued from a valid driver token, same 60 s / single-use rules.
 * They grant only the `driver:<id>` room.
 */
export function issueDriverTicket(person) {
  const jti = crypto.randomUUID();
  const token = jwt.sign({ sub: String(person._id), tgu: person.telegramUserId, typ: 'drt' }, secret, {
    expiresIn: TICKET_TTL_SECONDS,
    jwtid: jti,
    audience: AUDIENCE,
    algorithm: 'HS256',
  });
  return { ticket: token, expiresIn: TICKET_TTL_SECONDS };
}

export async function verifyDriverTicket(token) {
  if (typeof token !== 'string' || token.length > 2048) throw new TicketError('REALTIME_TICKET_INVALID');
  let payload;
  try {
    payload = jwt.verify(token, secret, { audience: AUDIENCE, algorithms: ['HS256'] });
  } catch (e) {
    throw new TicketError(e.name === 'TokenExpiredError' ? 'REALTIME_TICKET_EXPIRED' : 'REALTIME_TICKET_INVALID');
  }
  if (payload.typ !== 'drt' || !payload.jti || !payload.sub || !payload.tgu) throw new TicketError('REALTIME_TICKET_INVALID');
  pruneUsed();
  if (usedJtis.has(payload.jti)) throw new TicketError('REALTIME_TICKET_USED');
  usedJtis.set(payload.jti, payload.exp * 1000);
  const person = await DeliveryPerson.findOne({ _id: payload.sub, telegramUserId: payload.tgu, active: true }).select('_id').lean();
  if (!person) throw new TicketError('REALTIME_TICKET_INVALID');
  return { driverId: String(person._id) };
}
