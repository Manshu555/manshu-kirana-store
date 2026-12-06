import crypto from 'node:crypto';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { telegramConfig } from '../services/telegram/botApi.js';
import { handleTelegramUpdate } from '../services/telegram/driverBot.service.js';

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

/** Constant-time check of Telegram's X-Telegram-Bot-Api-Secret-Token header. */
export function isValidTelegramSecret(header, secret) {
  if (!secret || typeof header !== 'string' || !header) return false;
  return crypto.timingSafeEqual(digest(header), digest(secret));
}

/**
 * POST /api/v1/telegram/webhook
 * Off (404) until TELEGRAM_WEBHOOK_SECRET and the bot token are set. Each update_id is handled once
 * (Telegram retries until it gets a 2xx). Always answers 200 once authenticated, even when an update
 * fails, so a bad update cannot cause a retry storm; failures are recorded without personal data.
 */
export async function telegramWebhook(req, res) {
  const { webhookSecret, token } = telegramConfig();
  if (!webhookSecret || !token) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Not found' });
  if (!isValidTelegramSecret(req.get('x-telegram-bot-api-secret-token'), webhookSecret)) {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Unauthorized' });
  }
  const update = req.body;
  if (!update || typeof update !== 'object' || !Number.isSafeInteger(update.update_id)) {
    return res.status(200).json({ ok: true });
  }

  let record;
  try {
    record = await WebhookEvent.create({
      provider: 'telegram',
      eventId: `tg:${update.update_id}`,
      event: update.callback_query ? 'callback_query' : update.edited_message ? 'edited_message' : update.message ? 'message' : 'other',
      payloadHash: crypto.createHash('sha256').update(JSON.stringify(update)).digest('hex'),
    });
  } catch (err) {
    if (err?.code === 11000) return res.status(200).json({ ok: true, duplicate: true });
    throw err;
  }

  try {
    const outcome = await handleTelegramUpdate(update);
    await WebhookEvent.updateOne({ _id: record._id }, { $set: { status: outcome === 'ignored' ? 'ignored' : 'processed', processedAt: new Date(), result: String(outcome).slice(0, 60) } });
  } catch (err) {
    console.error(`[driver-bot] update ${update.update_id} failed: ${err?.code || err?.name || 'error'}`);
    await WebhookEvent.updateOne({ _id: record._id }, { $set: { status: 'failed', processedAt: new Date(), failureReason: String(err?.code || err?.name || 'error').slice(0, 60) } }).catch(() => {});
  }
  return res.status(200).json({ ok: true });
}
