import { env } from '../config/env.js';
import { Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { realtimeBus } from '../realtime/index.js';

/**
 * Shop alerts: one free Telegram message to the shop owner for every new order, so nobody has to keep
 * the admin dashboard open.
 *
 * It listens for the `order:new` admin event, which is sent exactly once per order: when a COD order is
 * placed, and when an online order's payment is first confirmed (verify or webhook, whichever is first).
 * Idempotent replays and repeated payment confirmations send nothing, so the shop gets one alert per order.
 *
 * Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are both set. Sending is best effort: a Telegram
 * failure is logged and never affects the order.
 */

const SEND_TIMEOUT_MS = 8000;
const MAX_ITEM_LINES = 15;

export function isShopAlertConfigured() {
  return Boolean(shopAlertCreds().token && shopAlertCreds().chatId);
}

function shopAlertCreds() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || env.TELEGRAM_CHAT_ID || '',
  };
}

const rupees = (paise) => `₹${((paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Plain-text alert for one order (no Markdown, so names with * or _ cannot break it). */
export function formatShopAlert(order, { customer = null, adminUrl = '' } = {}) {
  const lines = [];
  const paidOnline = order.payment?.method === 'razorpay' && order.payment?.status === 'paid';
  lines.push(`🛒 New order ${order.orderId}`);
  const upi = order.payment?.method === 'upi';
  const paymentLine = paidOnline
    ? 'PAID online'
    : upi && order.payment?.status === 'paid'
      ? 'PAID by UPI (verified)'
      : upi
        ? `UPI — check UTR ${order.payment?.upi?.utr || '(none sent)'} in your UPI app, then mark paid`
        : 'Cash on delivery — collect payment';
  lines.push(`${rupees(order.pricing?.grandTotal)} · ${paymentLine}`);

  const slot = order.deliverySlot?.label ? `${order.deliverySlot.date} · ${order.deliverySlot.label}` : '';
  if (order.deliveryMethod === 'store_pickup') {
    lines.push(`🏪 Store pickup${slot ? ` · ${slot}` : ''}`);
  } else {
    lines.push(`🚚 Home delivery${slot ? ` · ${slot}` : ''}`);
  }

  const a = order.shippingAddress;
  const name = a?.name || customer?.name || '';
  const phone = a?.phone || customer?.phone || '';
  if (name || phone) lines.push(`👤 ${[name, phone].filter(Boolean).join(' · ')}`);
  if (a) {
    const where = [a.line1, a.line2, a.landmark, `${a.city} – ${a.pincode}`].filter(Boolean).join(', ');
    lines.push(`📍 ${where}`);
    if (a.deliveryInstructions) lines.push(`📝 ${a.deliveryInstructions}`);
  }

  const items = order.items || [];
  lines.push('');
  lines.push(`Items (${items.length}):`);
  for (const i of items.slice(0, MAX_ITEM_LINES)) {
    const qty = i.qtyLabel || `× ${i.qty}`;
    lines.push(`• ${i.name}${i.variantLabel ? ` ${i.variantLabel}` : ''} — ${qty}`);
  }
  if (items.length > MAX_ITEM_LINES) lines.push(`• …and ${items.length - MAX_ITEM_LINES} more`);

  if (adminUrl) {
    lines.push('');
    lines.push(adminUrl);
  }
  return lines.join('\n');
}

async function sendTelegram(text) {
  const { token, chatId } = shopAlertCreds();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Telegram's description says what is wrong (bad token, wrong chat id) and never echoes the token.
      const body = await res.json().catch(() => ({}));
      throw new Error(`Telegram ${res.status}: ${body.description || 'request failed'}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Builds and sends the alert for one order id. Resolves to true when a message was sent. */
export async function sendNewOrderAlert(orderObjectId) {
  if (!isShopAlertConfigured()) return false;
  const order = await Order.findById(orderObjectId).lean();
  if (!order) return false;
  const customer = order.user ? await User.findById(order.user).select('name phone').lean() : null;
  const origin = env.clientOrigins?.[0] || '';
  const adminUrl = origin ? `${origin.replace(/\/$/, '')}/admin/orders` : '';
  await sendTelegram(formatShopAlert(order, { customer, adminUrl }));
  return true;
}

let listener = null;

/** Starts listening for new orders. Safe to call more than once. */
export function startShopAlerts({ log = console } = {}) {
  if (listener) return;
  listener = ({ room, event, payload }) => {
    if (room !== 'admin' || event !== 'order:new' || !payload?.id) return;
    sendNewOrderAlert(payload.id).catch((err) => {
      log.error?.(`[shop-alert] order ${payload.orderId || payload.id} not sent: ${err.message}`);
    });
  };
  realtimeBus.on('emit', listener);
}

export function stopShopAlerts() {
  if (listener) realtimeBus.off('emit', listener);
  listener = null;
}
