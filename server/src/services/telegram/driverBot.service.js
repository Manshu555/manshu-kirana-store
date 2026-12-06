import { DeliveryPerson } from '../../models/DeliveryPerson.js';
import { DELIVERY_FAILURE_REASONS, DeliveryRoute } from '../../models/DeliveryRoute.js';
import { linkTelegramAccount } from '../deliveryPerson.service.js';
import {
  completeStop,
  endLiveLocation,
  failStop,
  getActiveRouteForDriver,
  recordDriverLocation,
  routeEvents,
  startRoute,
  toRouteDTO,
} from '../deliveryRoute.service.js';
import { callTelegramSafe, telegramConfig } from './botApi.js';
import {
  assignedMessage,
  locationRequestMessage,
  nextStopMessage,
  reasonKeyboard,
  remainingRouteMessage,
  removeKeyboard,
  t,
} from './driverMessages.js';

/**
 * The delivery side of the shop's Telegram bot: linking, location sharing and delivery buttons.
 *
 * Identity: only a verified Telegram user id (from the update, delivered by Telegram to our secret
 * webhook) linked to an active DeliveryPerson can act, and only on that person's own active route
 * (the route service checks ownership again). Private chats only.
 *
 * Never logs message text, names, addresses, coordinates or tokens.
 */

const NOTE_WINDOW_MS = 10 * 60 * 1000;
const MAX_LIVE_MS = 8 * 3600 * 1000; // Telegram uses 0x7FFFFFFF for "until I stop"; cap it.
const STOP_ID = /^[a-f\d]{24}$/i;

let log = console;

const send = (chatId, msg) =>
  callTelegramSafe('sendMessage', { chat_id: chatId, disable_web_page_preview: true, ...msg }, log);
const answer = (cq, text = '') =>
  callTelegramSafe('answerCallbackQuery', { callback_query_id: cq.id, ...(text ? { text } : {}) }, log);
const clearButtons = (cq) =>
  cq.message
    ? callTelegramSafe('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }, log)
    : null;

async function findDriver(telegramUserId) {
  return DeliveryPerson.findOne({ telegramUserId: String(telegramUserId), active: true });
}

async function driverDTO(route) {
  return toRouteDTO(route, { full: false });
}

/** The current route card for a driver: start button before starting, next stop after. */
async function routeCard(driver, { notice = '' } = {}) {
  const route = await getActiveRouteForDriver(driver._id);
  const L = t(driver.language);
  if (!route) return { text: [notice, L.noRoute].filter(Boolean).join('\n\n') };
  const dto = await driverDTO(route);
  const { driverAppUrl } = telegramConfig();
  if (route.status === 'assigned') {
    const msg = assignedMessage(dto, driver.language, { driverAppUrl });
    return notice ? { ...msg, text: `${notice}\n\n${msg.text}` } : msg;
  }
  return nextStopMessage(dto, driver.language, { driverAppUrl, notice });
}

/**
 * Sends the route card and records it as the route's current Telegram card (message id + route
 * version), so the notifier edits this message later instead of sending duplicates.
 */
async function sendCard(chatId, driver, opts = {}) {
  const msg = await routeCard(driver, opts);
  const sent = await send(chatId, msg);
  if (sent?.message_id) {
    const route = await getActiveRouteForDriver(driver._id);
    if (route) {
      await DeliveryRoute.updateOne(
        { _id: route._id },
        { $set: { telegramMessage: { chatId: String(chatId), messageId: sent.message_id, version: route.routeVersion } } },
      );
    }
  }
  return sent;
}

function noticeFor(result, L) {
  if (result?.recalculation?.reason === 'ROUTING_FAILED') return L.routingFailed;
  return '';
}

/** Maps route-service errors to a short driver-facing text. */
function errorText(err, L) {
  switch (err?.code) {
    case 'ROUTE_NOT_STARTED':
      return L.startFirst;
    case 'STOP_NOT_PENDING':
      return L.alreadyDone;
    case 'ROUTE_NOT_FOUND':
    case 'ROUTE_NOT_ACTIVE':
    case 'STOP_NOT_FOUND':
      return L.routeOver;
    default:
      log.error?.(`[driver-bot] action failed: ${err?.code || err?.name || 'error'}`);
      return L.error;
  }
}

// ---------------------------------------------------------------- messages
async function handleStart(msg, payload) {
  const chatId = msg.chat.id;
  if (payload) {
    const res = await linkTelegramAccount(payload, {
      userId: msg.from.id,
      chatId,
      username: msg.from.username,
      languageCode: msg.from.language_code,
    });
    const L = t(res.ok ? res.person.language : msg.from.language_code?.startsWith('en') ? 'en' : 'hi');
    if (!res.ok) return send(chatId, { text: res.reason === 'ALREADY_LINKED_ELSEWHERE' ? L.linkedElsewhere : L.linkInvalid });
    await send(chatId, { text: `${L.linked(res.person.name)}\n\n${L.help}` });
    if (await getActiveRouteForDriver(res.person._id)) await sendCard(chatId, res.person);
    return null;
  }
  const driver = await findDriver(msg.from.id);
  if (!driver) return send(chatId, { text: t(msg.from.language_code?.startsWith('en') ? 'en' : 'hi').notLinked });
  await send(chatId, { text: t(driver.language).help });
  return sendCard(chatId, driver);
}

function isTrustworthyLocation(msg) {
  // Forwarded locations and picked places (venues) are not where the driver is.
  return !(msg.forward_origin || msg.forward_from || msg.forward_from_chat || msg.forward_date || msg.venue);
}

async function handleLocation(msg, driver, { edited }) {
  const L = t(driver.language);
  const loc = msg.location;
  if (!isTrustworthyLocation(msg)) {
    if (!edited) await send(msg.chat.id, { text: L.locationRejected, reply_markup: removeKeyboard });
    return 'location_rejected';
  }
  const sentAt = (msg.date || 0) * 1000;
  const at = new Date(((edited ? msg.edit_date : msg.date) || 0) * 1000);
  if (edited && !loc.live_period) {
    // Final edit after the driver stops sharing live location.
    await endLiveLocation(driver._id);
    return 'live_ended';
  }
  const live = Boolean(loc.live_period);
  const liveUntil = live ? new Date(Math.min(sentAt + loc.live_period * 1000, sentAt + MAX_LIVE_MS)) : null;
  if (live && at > liveUntil) return 'live_expired';
  const res = await recordDriverLocation(driver._id, {
    lat: loc.latitude,
    lng: loc.longitude,
    accuracyMeters: loc.horizontal_accuracy ?? null,
    source: live ? 'telegram_live' : 'telegram_once',
    at,
    liveUntil,
  });
  if (edited) return res.stored ? 'live_update' : `location_${res.reason}`;
  if (!res.stored) {
    const text = res.reason === 'NO_ACTIVE_ROUTE' ? L.noRoute : L.locationRejected;
    await send(msg.chat.id, { text, reply_markup: removeKeyboard });
    return `location_${res.reason}`;
  }
  const text = live ? L.liveStarted(Math.round((liveUntil - sentAt) / 60000)) : L.locationSaved;
  await send(msg.chat.id, { text, reply_markup: removeKeyboard });
  return live ? 'live_started' : 'location_saved';
}

async function handleFailNote(msg, driver) {
  const L = t(driver.language);
  const p = driver.pendingAction;
  const note = String(msg.text || '').trim();
  if (note.length < 3 || note.length > 200) {
    await send(msg.chat.id, { text: L.noteTooShort });
    return 'note_rejected';
  }
  await DeliveryPerson.updateOne({ _id: driver._id }, { $set: { pendingAction: { type: null, routeId: null, stopId: null, expiresAt: null } } });
  try {
    const result = await failStop(p.routeId, p.stopId, { deliveryPersonId: driver._id, reason: 'other', note });
    const notice = result.alreadyDone ? L.alreadyDone : [L.failedSaved, noticeFor(result, L)].filter(Boolean).join('\n');
    await sendCard(msg.chat.id, driver, { notice });
    return 'failed_other';
  } catch (err) {
    await send(msg.chat.id, { text: errorText(err, L) });
    return 'fail_error';
  }
}

async function handleMessage(msg, { edited = false } = {}) {
  if (!msg?.from || msg.from.is_bot || msg.chat?.type !== 'private') return 'ignored';
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/.exec(text);
  if (start && !edited) {
    await handleStart(msg, start[1]);
    return start[1] ? 'link_attempt' : 'start';
  }

  const driver = await findDriver(msg.from.id);
  if (!driver) {
    if (!edited) await send(msg.chat.id, { text: t(msg.from.language_code?.startsWith('en') ? 'en' : 'hi').notLinked });
    return 'not_linked';
  }
  // Updates must come from the chat the driver linked from.
  if (driver.telegramChatId && String(msg.chat.id) !== driver.telegramChatId) return 'ignored';
  if (msg.location) return handleLocation(msg, driver, { edited });
  if (edited) return 'ignored';

  const L = t(driver.language);
  if (/^\/route\b/.test(text)) {
    await sendCard(msg.chat.id, driver);
    return 'route';
  }
  if (/^\/location\b/.test(text)) {
    await send(msg.chat.id, locationRequestMessage(driver.language));
    return 'location_prompt';
  }
  const p = driver.pendingAction;
  if (text && !text.startsWith('/') && p?.type === 'fail_note' && p.expiresAt && p.expiresAt > new Date()) {
    return handleFailNote(msg, driver);
  }
  await send(msg.chat.id, { text: L.help });
  return 'help';
}

// ---------------------------------------------------------------- buttons
async function handleCallback(cq) {
  const chat = cq.message?.chat;
  if (!cq.from || cq.from.is_bot || (chat && chat.type !== 'private')) {
    await answer(cq);
    return 'ignored';
  }
  const driver = await findDriver(cq.from.id);
  if (!driver) {
    await answer(cq, t(cq.from.language_code?.startsWith('en') ? 'en' : 'hi').notLinked);
    return 'not_linked';
  }
  const L = t(driver.language);
  const chatId = driver.telegramChatId || chat?.id;
  const [action, id, arg] = String(cq.data || '').split(':');

  try {
    if (action === 'lc') {
      await answer(cq);
      await send(chatId, locationRequestMessage(driver.language));
      return 'location_prompt';
    }
    if (action === 'rt') {
      await answer(cq);
      const route = await getActiveRouteForDriver(driver._id);
      await send(chatId, route ? remainingRouteMessage(await driverDTO(route), driver.language) : { text: L.noRoute });
      return 'route';
    }
    if (action === 'st' && STOP_ID.test(id || '')) {
      await startRoute(id, { deliveryPersonId: driver._id });
      await answer(cq, L.started);
      await clearButtons(cq);
      await sendCard(chatId, driver);
      return 'started';
    }
    if (!STOP_ID.test(id || '')) {
      await answer(cq);
      return 'ignored';
    }
    const route = await getActiveRouteForDriver(driver._id);
    if (!route || !route.stops.id(id)) {
      await answer(cq, L.routeOver);
      await clearButtons(cq);
      return 'route_over';
    }
    if (action === 'dl') {
      const result = await completeStop(route._id, id, { deliveryPersonId: driver._id });
      await answer(cq, result.alreadyDone ? L.alreadyDone : L.delivered);
      await clearButtons(cq);
      if (!result.alreadyDone) await sendCard(chatId, driver, { notice: noticeFor(result, L) });
      return result.alreadyDone ? 'already_done' : 'delivered';
    }
    if (action === 'fl') {
      const stop = route.stops.id(id);
      if (stop.status !== 'pending') {
        await answer(cq, L.alreadyDone);
        return 'already_done';
      }
      await answer(cq);
      await send(chatId, { text: L.pickReason, reply_markup: reasonKeyboard(id, driver.language) });
      return 'reason_prompt';
    }
    if (action === 'fr') {
      const reason = DELIVERY_FAILURE_REASONS[Number.parseInt(arg, 10)];
      if (!reason || !/^\d{1,2}$/.test(arg || '')) {
        await answer(cq);
        return 'ignored';
      }
      if (route.stops.id(id).status !== 'pending') {
        await answer(cq, L.alreadyDone);
        await clearButtons(cq);
        return 'already_done';
      }
      if (reason === 'other') {
        await DeliveryPerson.updateOne(
          { _id: driver._id },
          { $set: { pendingAction: { type: 'fail_note', routeId: String(route._id), stopId: id, expiresAt: new Date(Date.now() + NOTE_WINDOW_MS) } } },
        );
        await answer(cq);
        await clearButtons(cq);
        await send(chatId, { text: L.askNote });
        return 'note_prompt';
      }
      const result = await failStop(route._id, id, { deliveryPersonId: driver._id, reason });
      await answer(cq, result.alreadyDone ? L.alreadyDone : L.failedSaved);
      await clearButtons(cq);
      if (!result.alreadyDone) await sendCard(chatId, driver, { notice: [L.failedSaved, noticeFor(result, L)].filter(Boolean).join('\n') });
      return result.alreadyDone ? 'already_done' : 'failed';
    }
    await answer(cq);
    return 'ignored';
  } catch (err) {
    await answer(cq, errorText(err, L));
    return 'error';
  }
}

/**
 * Handles one Telegram update. Never throws for bad input; returns a short outcome label
 * (used by tests and the webhook's event record, never containing personal data).
 */
export { routeCard };

export async function handleTelegramUpdate(update) {
  if (update?.callback_query) return handleCallback(update.callback_query);
  if (update?.message) return handleMessage(update.message);
  if (update?.edited_message) return handleMessage(update.edited_message, { edited: true });
  return 'ignored';
}

// ---------------------------------------------------------------- route assignment message
/** Sends the "new route" message to the assigned driver, if their Telegram is linked. */
export async function notifyRouteAssigned(routeObjectId) {
  const route = await DeliveryRoute.findById(routeObjectId);
  if (!route) return false;
  const driver = await DeliveryPerson.findById(route.deliveryPerson);
  if (!driver?.active || !driver.telegramChatId) return false;
  const msg = assignedMessage(await driverDTO(route), driver.language, { driverAppUrl: telegramConfig().driverAppUrl });
  const sent = await callTelegramSafe('sendMessage', { chat_id: driver.telegramChatId, disable_web_page_preview: true, ...msg }, log);
  if (!sent?.message_id) return false;
  await DeliveryRoute.updateOne(
    { _id: route._id },
    { $set: { telegramMessage: { chatId: driver.telegramChatId, messageId: sent.message_id, version: route.routeVersion } } },
  );
  return true;
}

let listener = null;

/** Starts sending route-assignment messages. Safe to call more than once. */
export function startDriverBot({ logger = console } = {}) {
  log = logger;
  if (listener) return;
  listener = (evt) => {
    notifyRouteAssigned(evt.id).catch((err) => log.error?.(`[driver-bot] route ${evt.routeId} message not sent: ${err.message}`));
  };
  routeEvents.on('route:assigned', listener);
}

export function stopDriverBot() {
  if (listener) routeEvents.off('route:assigned', listener);
  listener = null;
}
