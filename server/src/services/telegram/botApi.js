import { env } from '../../config/env.js';

/**
 * Minimal Telegram Bot API client for the delivery bot (same bot as the shop-owner alerts).
 *
 * Config is read when used (process.env first), so tests can set fake values and restore them.
 * The transport is swappable: tests install a fake one, so no request ever reaches Telegram.
 * The bot token is only ever placed in the request URL and is never logged or returned.
 */

const CALL_TIMEOUT_MS = 8000;

export function telegramConfig() {
  const pick = (k) => process.env[k] ?? env[k] ?? '';
  return {
    token: pick('TELEGRAM_BOT_TOKEN'),
    webhookSecret: pick('TELEGRAM_WEBHOOK_SECRET'),
    botUsername: pick('TELEGRAM_BOT_USERNAME'),
    driverAppUrl: pick('DRIVER_APP_URL'),
  };
}

export const isBotConfigured = () => Boolean(telegramConfig().token);

async function fetchTransport(method, params) {
  const { token } = telegramConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.ok === false) {
      // Telegram's description never echoes the token.
      const err = new Error(`Telegram ${method} ${res.status}: ${body.description || 'request failed'}`);
      err.telegramStatus = res.status;
      throw err;
    }
    return body.result;
  } finally {
    clearTimeout(timer);
  }
}

let transport = fetchTransport;

/** Test hook: `fn(method, params) => result`. Pass nothing to restore the real transport. */
export function setTelegramTransport(fn) {
  transport = typeof fn === 'function' ? fn : fetchTransport;
}

/**
 * Calls a Bot API method. Resolves to null (and sends nothing) when the bot is not configured.
 * Throws on Telegram errors; callers decide whether that matters.
 */
export async function callTelegram(method, params) {
  if (!isBotConfigured() && transport === fetchTransport) return null;
  return transport(method, params);
}

/** Same as callTelegram but never throws: Telegram problems must not undo a delivery. */
export async function callTelegramSafe(method, params, log = console) {
  try {
    return await callTelegram(method, params);
  } catch (err) {
    log.error?.(`[driver-bot] ${method} failed: ${err.message}`);
    return null;
  }
}
