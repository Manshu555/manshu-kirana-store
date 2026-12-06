import { DeliveryPerson } from '../models/DeliveryPerson.js';
import { DeliveryRoute } from '../models/DeliveryRoute.js';
import { emitToAdmins, emitToDriver } from '../realtime/index.js';
import { routeEvents, toRouteDTO } from './deliveryRoute.service.js';
import { callTelegram, telegramConfig } from './telegram/botApi.js';
import { assignedMessage, nextStopMessage, t } from './telegram/driverMessages.js';

/**
 * Keeps everyone in step after a route changes:
 *  - Live signals (Socket.IO): `route:update` to the admin room and to the driver's own room.
 *    They carry ids, version and status only; pages re-fetch through their authenticated APIs.
 *  - The driver's Telegram route card is edited to the latest version (one card, no spam);
 *    changes made by the store (cancel, admin closes an order, admin re-plan) also send a new
 *    message so the driver is notified.
 *  - The shop owner's Telegram chat (TELEGRAM_CHAT_ID) gets failed deliveries and finished routes.
 *
 * Everything here is best effort: a Telegram or socket failure never touches the saved route.
 * Card sync is debounced per route (bursts like "delivered" + "re-planned" become one edit), and
 * a failed sync is retried once later. Logs never contain names, addresses or coordinates.
 */

const DEFAULT_DEBOUNCE_MS = 1500;
const DEFAULT_RETRY_MS = 30_000;

let log = console;
let debounceMs = DEFAULT_DEBOUNCE_MS;
let retryMs = DEFAULT_RETRY_MS;
const timers = new Map(); // route id -> timeout
const listeners = [];

const firstName = (s) => s?.customer?.firstName || '';

/** The card text + buttons for a route in its current state. */
function cardFor(dto, route, lang) {
  const { driverAppUrl } = telegramConfig();
  if (route.status === 'cancelled') return { text: t(lang).routeCancelled(route.routeId) };
  if (route.status === 'assigned') return assignedMessage(dto, lang, { driverAppUrl });
  return nextStopMessage(dto, lang, { driverAppUrl });
}

const notModified = (err) => /message is not modified/i.test(err?.message || '');
const cannotEdit = (err) => /message to edit not found|message can't be edited|MESSAGE_ID_INVALID/i.test(err?.message || '');

/**
 * Brings the driver's Telegram card up to the route's current version.
 * `notify`: also send a new message (store-made changes) instead of only editing quietly.
 * @returns {Promise<'skipped'|'edited'|'sent'|'unchanged'>}
 */
export async function syncDriverCard(routeObjectId, { notify = null } = {}) {
  const route = await DeliveryRoute.findById(routeObjectId);
  if (!route) return 'skipped';
  const driver = await DeliveryPerson.findById(route.deliveryPerson).lean();
  if (!driver?.telegramChatId) return 'skipped';
  const lang = driver.language;
  const tm = route.telegramMessage || {};
  if (!notify && tm.messageId && tm.version >= route.routeVersion) return 'unchanged';

  const dto = await toRouteDTO(route, { full: false });
  const card = cardFor(dto, route, lang);
  const chatId = driver.telegramChatId;
  const save = (messageId) =>
    DeliveryRoute.updateOne(
      { _id: route._id, $or: [{ 'telegramMessage.version': { $lte: route.routeVersion } }, { 'telegramMessage.version': null }] },
      { $set: { telegramMessage: { chatId, messageId, version: route.routeVersion } } },
    );

  if (notify) {
    // Old card loses its buttons; the driver gets a fresh, notifying message.
    if (tm.messageId && tm.chatId === chatId) {
      await callTelegram('editMessageReplyMarkup', { chat_id: chatId, message_id: tm.messageId, reply_markup: { inline_keyboard: [] } }).catch(() => null);
    }
    const text = route.status === 'cancelled' ? card.text : `${notify}\n\n${card.text}`;
    const sent = await callTelegram('sendMessage', { chat_id: chatId, disable_web_page_preview: true, ...card, text });
    if (sent?.message_id) await save(sent.message_id);
    return 'sent';
  }

  if (tm.messageId && tm.chatId === chatId) {
    try {
      await callTelegram('editMessageText', { chat_id: chatId, message_id: tm.messageId, disable_web_page_preview: true, ...card, reply_markup: card.reply_markup || { inline_keyboard: [] } });
      await save(tm.messageId);
      return 'edited';
    } catch (err) {
      if (notModified(err)) {
        await save(tm.messageId);
        return 'edited';
      }
      // Deleted or too old to edit: send a new card instead. Anything else (Telegram down) is
      // thrown so the caller retries later, rather than sending a duplicate card now.
      if (!cannotEdit(err)) throw err;
    }
  }
  const sent = await callTelegram('sendMessage', { chat_id: chatId, disable_web_page_preview: true, ...card });
  if (sent?.message_id) await save(sent.message_id);
  return 'sent';
}

function scheduleSync(routeId, { retry = false } = {}) {
  clearTimeout(timers.get(routeId));
  const timer = setTimeout(
    () => {
      timers.delete(routeId);
      syncDriverCard(routeId).catch((err) => {
        log.error?.(`[route-notifier] card sync failed for a route: ${err?.message?.slice(0, 120) || 'error'}`);
        if (!retry) scheduleSync(routeId, { retry: true });
      });
    },
    retry ? retryMs : debounceMs,
  );
  timer.unref?.();
  timers.set(routeId, timer);
}

/** Store-made change → notifying message to the driver (now, not debounced). */
async function notifyDriver(evt) {
  const route = await DeliveryRoute.findById(evt.id).lean();
  const driver = route && (await DeliveryPerson.findById(route.deliveryPerson).lean());
  if (!driver?.telegramChatId) return;
  const L = t(driver.language);
  let notice = L.routeUpdatedByStore;
  if (evt.reason === 'cancelled') notice = L.routeCancelled(route.routeId);
  if (evt.reason === 'order_cancelled' || evt.reason === 'order_delivered') {
    const dto = await toRouteDTO(route, { full: false });
    const stop = dto.stops.find((s) => s.orderId === evt.orderId);
    notice = evt.reason === 'order_cancelled' ? L.stopCancelled(firstName(stop)) : L.stopDeliveredByStore(firstName(stop));
  }
  clearTimeout(timers.get(evt.id)); // this send already brings the card up to date
  await syncDriverCard(evt.id, { notify: notice });
}

// ---------------------------------------------------------------- shop owner
const ownerChat = () => process.env.TELEGRAM_CHAT_ID || '';

async function notifyOwner(evt) {
  const chatId = ownerChat();
  if (!chatId || !telegramConfig().token) return;
  const route = await DeliveryRoute.findById(evt.id).populate('deliveryPerson', 'name').lean();
  if (!route) return;
  const lines = [];
  if (evt.reason === 'failed') {
    const stop = route.stops.find((s) => s.orderId === evt.orderId);
    if (stop) {
      lines.push(`❌ Delivery failed: ${stop.orderId} (${route.routeId})`);
      lines.push(`Reason: ${String(stop.failureReason || '').replace(/_/g, ' ')}${stop.failureNote ? ` — ${stop.failureNote}` : ''}`);
      lines.push(`By: ${route.deliveryPerson?.name || '—'}`);
      lines.push('The order is back in the route planner for another attempt or cancellation.');
    }
  }
  if (evt.finished && route.status === 'completed') {
    const delivered = route.stops.filter((s) => s.status === 'delivered').length;
    const failed = route.stops.filter((s) => s.status === 'failed').length;
    const cancelled = route.stops.filter((s) => s.status === 'cancelled').length;
    if (lines.length) lines.push('');
    lines.push(`✅ Route ${route.routeId} finished by ${route.deliveryPerson?.name || '—'}: delivered ${delivered}, failed ${failed}${cancelled ? `, cancelled ${cancelled}` : ''}.`);
  }
  if (!lines.length) return;
  await callTelegram('sendMessage', { chat_id: chatId, text: lines.join('\n'), disable_web_page_preview: true });
}

// ---------------------------------------------------------------- wiring
function signal(type, evt) {
  const payload = { id: evt.id, routeId: evt.routeId, version: evt.version, status: evt.status, kind: type.replace('route:', ''), reason: evt.reason || null };
  try {
    emitToAdmins('route:update', payload);
    if (evt.deliveryPersonId) emitToDriver(evt.deliveryPersonId, 'route:update', payload);
  } catch {
    // realtime is best effort
  }
}

function on(type, fn) {
  const handler = (evt) => {
    Promise.resolve()
      .then(() => fn(evt))
      .catch((err) => log.error?.(`[route-notifier] ${type} handling failed: ${err?.message?.slice(0, 120) || 'error'}`));
  };
  routeEvents.on(type, handler);
  listeners.push([type, handler]);
}

/** Starts the notifier. Safe to call more than once. Options are for tests. */
export function startRouteNotifier({ logger = console, debounce = DEFAULT_DEBOUNCE_MS, retry = DEFAULT_RETRY_MS } = {}) {
  log = logger;
  debounceMs = debounce;
  retryMs = retry;
  if (listeners.length) return;
  for (const type of ['route:assigned', 'route:updated', 'route:location', 'route:needs_location', 'route:optimization_failed']) {
    on(type, (evt) => signal(type, evt));
  }
  on('route:updated', async (evt) => {
    if (evt.by === 'admin') return notifyDriver(evt);
    if (evt.reason === 'failed' || evt.finished) await notifyOwner(evt);
    return scheduleSync(evt.id);
  });
  on('route:needs_location', (evt) => scheduleSync(evt.id));
}

export function stopRouteNotifier() {
  for (const [type, handler] of listeners) routeEvents.off(type, handler);
  listeners.length = 0;
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}
