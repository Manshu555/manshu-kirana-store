import crypto from 'node:crypto';
import { Order } from '../models/Order.js';

const ACTIVE_PREPAID_SKIP = new Set(['Delivered', 'Cancelled', 'PaymentFailed', 'Expired']);

/** Generates a 4-digit numeric delivery confirmation OTP using CSPRNG. */
export function generateDeliveryOtpCode() {
  return String(crypto.randomInt(1000, 10000));
}

/**
 * Ensures an already-paid, undelivered order has a deliveryOtp assigned in memory before saving.
 * Never overwrites an already-generated OTP code.
 */
export function ensureOrderDeliveryOtp(order, now = new Date()) {
  if (!order || order.payment?.status !== 'paid') return order;
  if (ACTIVE_PREPAID_SKIP.has(order.status)) return order;
  if (order.deliveryOtp?.code) return order;
  order.deliveryOtp = {
    code: generateDeliveryOtpCode(),
    generatedAt: now,
    verifiedAt: null,
    verifiedBy: null,
    attempts: 0,
  };
  return order;
}

/**
 * Backfills a delivery OTP atomically for any already-paid undelivered order that predates
 * this feature, so customers immediately see their OTP in My Orders.
 */
export async function backfillOrderDeliveryOtpIfNeeded(orderDoc) {
  if (!orderDoc || orderDoc.payment?.status !== 'paid') return orderDoc;
  if (ACTIVE_PREPAID_SKIP.has(orderDoc.status)) return orderDoc;
  if (orderDoc.deliveryOtp?.code) return orderDoc;

  const updated = await Order.findOneAndUpdate(
    {
      _id: orderDoc._id,
      'payment.status': 'paid',
      'deliveryOtp.code': null,
    },
    {
      $set: {
        'deliveryOtp.code': generateDeliveryOtpCode(),
        'deliveryOtp.generatedAt': new Date(),
        'deliveryOtp.attempts': 0,
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (updated) return updated;
  return Order.findById(orderDoc._id).lean();
}

/** True whenever an order is already paid and requires OTP handoff before marking Delivered. */
export function requiresDeliveryOtpForHandoff(order) {
  return Boolean(order?.payment?.status === 'paid' && !ACTIVE_PREPAID_SKIP.has(order?.status));
}

/** Constant-time equality check between expected and supplied OTP codes. */
export function verifyDeliveryOtpMatch(expected, supplied) {
  const a = String(expected || '').trim();
  const b = String(supplied || '').trim();
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/**
 * Formats the customer-only OTP view. Never call from admin or delivery-boy DTOs.
 */
export function toCustomerDeliveryOtpDTO(o) {
  if (!o || o.payment?.status !== 'paid' || o.status === 'Cancelled') return null;
  const isDelivered = o.status === 'Delivered';
  if (!isDelivered && !o.deliveryOtp?.code) return null;
  return {
    code: isDelivered ? null : o.deliveryOtp?.code || null,
    generatedAt: o.deliveryOtp?.generatedAt ? new Date(o.deliveryOtp.generatedAt).toISOString() : null,
    verifiedAt: o.deliveryOtp?.verifiedAt ? new Date(o.deliveryOtp.verifiedAt).toISOString() : null,
    verified: Boolean(o.deliveryOtp?.verifiedAt),
  };
}
