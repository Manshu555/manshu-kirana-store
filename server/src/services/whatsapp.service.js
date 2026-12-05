import { env } from '../config/env.js';
import { MESSAGES_EN } from '../i18n/messages.en.js';
import { MESSAGES_HI } from '../i18n/messages.hi.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { ApiError } from '../utils/ApiError.js';

export function isWhatsappCloudConfigured() {
  return Boolean(
    (process.env.WHATSAPP_ENABLED === 'true' || env.WHATSAPP_ENABLED) &&
      (process.env.WHATSAPP_TOKEN || env.WHATSAPP_TOKEN) &&
      (process.env.WHATSAPP_PHONE_NUMBER_ID || env.WHATSAPP_PHONE_NUMBER_ID),
  );
}

export const WHATSAPP_TEMPLATES = ['Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'];

/** Normalises an Indian mobile number for wa.me links (no '+', no spaces). */
export function normalizeWhatsappPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits.length >= 10 ? digits : '';
}

function capEncodedMessage(text, maxEncodedBytes = 1800) {
  let s = String(text || '').trim();
  while (encodeURIComponent(s).length > maxEncodedBytes && s.length > 20) {
    s = `${s.slice(0, Math.max(10, s.length - 20)).trimEnd()}…`;
  }
  return s;
}

export async function buildOrderStatusWhatsappLink({ order, customerPhone, template }) {
  const chosenTemplate = WHATSAPP_TEMPLATES.includes(template) ? template : order.status;
  if (!WHATSAPP_TEMPLATES.includes(chosenTemplate)) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', 'Unsupported WhatsApp status template');
  }

  const phone = normalizeWhatsappPhone(customerPhone || order.shippingAddress?.phone);
  if (!phone) {
    throw ApiError.coded(400, 'CUSTOMER_PHONE_MISSING', 'Customer phone number is not available for WhatsApp');
  }

  const settings = await StoreSettings.get();
  const lang = order.customerLanguage === 'hi' ? 'hi' : 'en';
  const dict = lang === 'hi' ? MESSAGES_HI.whatsapp : MESSAGES_EN.whatsapp;

  const codAmount =
    order.payment?.method === 'cod' && !order.payment?.codCollected ? order.pricing?.grandTotal || 0 : 0;
  const refundStatus = order.refund?.status;
  const refundLine =
    refundStatus && dict.refundLines[refundStatus] ? dict.refundLines[refundStatus](order.refund.amount || 0) : '';

  const text = capEncodedMessage(
    dict[chosenTemplate]({
      orderId: order.orderId,
      slotLabel: order.deliverySlot?.label || '',
      deliveryMethod: order.deliveryMethod,
      storeName: settings.storeName || 'Manshu Kirana Store',
      storeNameHi: settings.storeNameHi || settings.storeName || 'मनशु किराना स्टोर',
      codAmount,
      reason: order.cancellation?.reasonNote || order.cancellation?.reasonCode || '',
      refundLine,
    }),
  );

  return {
    template: chosenTemplate,
    language: lang,
    phone,
    text,
    url: `https://wa.me/${phone}?text=${encodeURIComponent(text)}`,
  };
}
