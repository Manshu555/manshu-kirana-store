import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { DeliveryPerson } from '../models/DeliveryPerson.js';
import { verifyInitData } from '../utils/telegramInitData.js';
import { ApiError } from '../utils/ApiError.js';
import { telegramConfig } from './telegram/botApi.js';

/**
 * Driver sessions for the Telegram Mini App. No cookies: a 30-minute bearer token kept in memory
 * by the page, so there is no CSRF surface and nothing persists on the phone.
 * Own secret and audience, so it can never be used as a customer/admin token (and vice versa).
 */

export const DRIVER_TOKEN_TTL_SECONDS = 30 * 60;
export const INIT_DATA_MAX_AGE_SECONDS = 60 * 60; // the Mini App's sign-in data must be < 1 hour old
const AUDIENCE = 'mks-driver';

function secret() {
  const own = process.env.DRIVER_SESSION_SECRET || env.DRIVER_SESSION_SECRET;
  return own || crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update('driver-session-v1').digest('hex');
}

export function issueDriverToken(person) {
  const token = jwt.sign({ sub: String(person._id), tgu: person.telegramUserId, typ: 'drv' }, secret(), {
    expiresIn: DRIVER_TOKEN_TTL_SECONDS,
    audience: AUDIENCE,
    algorithm: 'HS256',
  });
  return { token, expiresIn: DRIVER_TOKEN_TTL_SECONDS };
}

const driverView = (p) => ({ id: String(p._id), name: p.name, language: p.language || 'hi' });

/** Exchanges verified Mini App initData for a driver token. */
export async function createDriverSession(initData) {
  const { token } = telegramConfig();
  if (!token) throw ApiError.coded(503, 'TELEGRAM_NOT_CONFIGURED', 'Driver app is not set up yet');
  const res = verifyInitData(initData, token, { maxAgeSeconds: INIT_DATA_MAX_AGE_SECONDS });
  if (!res.ok) {
    throw ApiError.coded(401, res.reason === 'EXPIRED' ? 'DRIVER_SESSION_EXPIRED' : 'DRIVER_SESSION_INVALID', 'Open the delivery app again from the Telegram bot');
  }
  const person = await DeliveryPerson.findOne({ telegramUserId: res.user.id, active: true });
  if (!person) throw ApiError.coded(403, 'DRIVER_NOT_LINKED', 'This Telegram account is not linked to an active delivery person');
  return { ...issueDriverToken(person), driver: driverView(person) };
}

/** Express middleware: `Authorization: Bearer <driver token>` → req.driver (active, still linked). */
export async function driverAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_\-.]{20,2048})$/.exec(header);
  if (!m) return next(ApiError.coded(401, 'DRIVER_SESSION_INVALID', 'Open the delivery app again from the Telegram bot'));
  let payload;
  try {
    payload = jwt.verify(m[1], secret(), { audience: AUDIENCE, algorithms: ['HS256'] });
  } catch (err) {
    const code = err?.name === 'TokenExpiredError' ? 'DRIVER_SESSION_EXPIRED' : 'DRIVER_SESSION_INVALID';
    return next(ApiError.coded(401, code, 'Open the delivery app again from the Telegram bot'));
  }
  if (payload.typ !== 'drv' || !payload.sub || !payload.tgu) return next(ApiError.coded(401, 'DRIVER_SESSION_INVALID', 'Invalid session'));
  // Unlinking or deactivating the driver ends the session at once.
  const person = await DeliveryPerson.findOne({ _id: payload.sub, telegramUserId: payload.tgu, active: true });
  if (!person) return next(ApiError.coded(401, 'DRIVER_SESSION_INVALID', 'Open the delivery app again from the Telegram bot'));
  req.driver = person;
  return next();
}

export { driverView };
