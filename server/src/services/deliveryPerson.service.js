import crypto from 'node:crypto';
import { DeliveryPerson } from '../models/DeliveryPerson.js';
import { ACTIVE_ROUTE_STATUSES, DeliveryRoute } from '../models/DeliveryRoute.js';
import { ApiError } from '../utils/ApiError.js';
import { telegramConfig } from './telegram/botApi.js';

export const LINK_CODE_TTL_MS = 30 * 60 * 1000;
export const hashLinkCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

export function toDeliveryPersonDTO(p, activeRoute = null) {
  return {
    id: String(p._id),
    name: p.name,
    phone: p.phone || '',
    active: p.active !== false,
    telegramLinked: Boolean(p.telegramUserId),
    telegramUsername: p.telegramUsername || '',
    linkedAt: p.linkedAt ? new Date(p.linkedAt).toISOString() : null,
    activeRoute: activeRoute ? { id: String(activeRoute._id), routeId: activeRoute.routeId, status: activeRoute.status } : null,
  };
}

export async function listDeliveryPersons() {
  const [people, routes] = await Promise.all([
    DeliveryPerson.find({}).sort({ active: -1, name: 1 }).lean(),
    DeliveryRoute.find({ status: { $in: ACTIVE_ROUTE_STATUSES } }).select('routeId status deliveryPerson').lean(),
  ]);
  const byDriver = new Map(routes.map((r) => [String(r.deliveryPerson), r]));
  return people.map((p) => toDeliveryPersonDTO(p, byDriver.get(String(p._id))));
}

export async function createDeliveryPerson({ name, phone = '' }, adminUser) {
  const doc = await DeliveryPerson.create({ name, phone, createdBy: adminUser._id });
  return toDeliveryPersonDTO(doc);
}

export async function updateDeliveryPerson(id, patch) {
  const doc = await DeliveryPerson.findById(id);
  if (!doc) throw ApiError.notFound('Delivery person not found', 'DELIVERY_PERSON_NOT_FOUND');
  if (patch.active === false && doc.active) {
    const busy = await DeliveryRoute.exists({ deliveryPerson: doc._id, status: { $in: ACTIVE_ROUTE_STATUSES } });
    if (busy) throw ApiError.coded(409, 'DELIVERY_PERSON_BUSY', 'Finish or cancel this person’s active route first');
  }
  if (patch.name !== undefined) doc.name = patch.name;
  if (patch.phone !== undefined) doc.phone = patch.phone;
  if (patch.active !== undefined) doc.active = patch.active;
  if (patch.unlinkTelegram) {
    doc.telegramUserId = null;
    doc.telegramChatId = null;
    doc.telegramUsername = '';
    doc.linkedAt = null;
    // Nothing from the old account may carry over: a half-finished fail note or an unused link code.
    doc.pendingAction = { type: null, routeId: null, stopId: null, expiresAt: null };
    doc.linkCodeHash = null;
    doc.linkCodeExpiresAt = null;
  }
  await doc.save();
  return toDeliveryPersonDTO(doc);
}

/**
 * Issues a one-time Telegram link for a delivery person: t.me/<bot>?start=<code>.
 * The code is random (192 bits), single use, valid 30 minutes, and only its hash is stored.
 * A new code replaces any earlier unused one.
 */
export async function createLinkCode(id) {
  const { botUsername } = telegramConfig();
  if (!botUsername) throw ApiError.coded(409, 'TELEGRAM_NOT_CONFIGURED', 'Set TELEGRAM_BOT_USERNAME on the server first');
  const doc = await DeliveryPerson.findById(id);
  if (!doc) throw ApiError.notFound('Delivery person not found', 'DELIVERY_PERSON_NOT_FOUND');
  if (!doc.active) throw ApiError.coded(409, 'DELIVERY_PERSON_INACTIVE', 'This delivery person is inactive');
  const code = crypto.randomBytes(24).toString('base64url'); // 32 chars, allowed in a /start payload
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
  await DeliveryPerson.updateOne({ _id: doc._id }, { $set: { linkCodeHash: hashLinkCode(code), linkCodeExpiresAt: expiresAt } });
  return { link: `https://t.me/${botUsername}?start=${code}`, expiresAt: expiresAt.toISOString() };
}

/**
 * Binds a Telegram account using a link code (bot /start). Atomic and single use.
 * @returns {Promise<{ ok: true, person: object } | { ok: false, reason: 'INVALID_CODE'|'ALREADY_LINKED_ELSEWHERE' }>}
 */
export async function linkTelegramAccount(code, { userId, chatId, username = '', languageCode = '' }) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(code)) return { ok: false, reason: 'INVALID_CODE' };
  const telegramUserId = String(userId);
  const other = await DeliveryPerson.findOne({ telegramUserId }).lean();
  const now = new Date();
  try {
    const person = await DeliveryPerson.findOneAndUpdate(
      {
        linkCodeHash: hashLinkCode(code),
        linkCodeExpiresAt: { $gt: now },
        active: true,
        ...(other ? { _id: other._id } : {}), // re-linking the same person is fine; someone else's account is not
      },
      {
        $set: {
          telegramUserId,
          telegramChatId: String(chatId),
          telegramUsername: String(username || '').slice(0, 64),
          linkedAt: now,
          language: String(languageCode || '').toLowerCase().startsWith('en') ? 'en' : 'hi',
          linkCodeHash: null,
          linkCodeExpiresAt: null,
        },
      },
      { returnDocument: 'after' },
    );
    if (!person) return { ok: false, reason: other ? 'ALREADY_LINKED_ELSEWHERE' : 'INVALID_CODE' };
    return { ok: true, person };
  } catch (err) {
    if (err?.code === 11000) return { ok: false, reason: 'ALREADY_LINKED_ELSEWHERE' };
    throw err;
  }
}
