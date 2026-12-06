import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { ApiError } from '../utils/ApiError.js';
import { emitToAdmins } from '../realtime/index.js';
import { expireOrderIfDue } from './expirySweep.service.js';
import { isUpiCheckoutAvailable, toOrderDTO } from './order.service.js';

/**
 * Direct UPI payments (no gateway). The customer pays the shop's own UPI ID from the QR code or a UPI
 * app, then reports the 12-digit UTR (UPI transaction reference). Nothing here can prove the money
 * arrived: the order becomes a normal `Pending` order marked "payment to verify", and the shop confirms
 * or rejects it after checking its bank / UPI app (adminOrders.service: verifyUpiPayment / rejectUpiPayment).
 */

export const UTR_RE = /^\d{12}$/;

/** Builds a `upi://pay` link with the exact amount (paise → rupees, 2 decimals). */
export function buildUpiPayLink({ upiId, payeeName, amountPaise, orderId }) {
  const params = new URLSearchParams({
    pa: String(upiId || '').trim(),
    pn: String(payeeName || '').trim().slice(0, 50),
    am: (Math.max(0, amountPaise || 0) / 100).toFixed(2),
    cu: 'INR',
    tn: `Order ${orderId}`.slice(0, 50),
    tr: String(orderId || '').slice(0, 35),
  });
  return `upi://pay?${params.toString()}`;
}

/** Public part of the UPI setup for checkout. Only the payment address, which customers need anyway. */
export function publicUpiConfig(settings) {
  const enabled = isUpiCheckoutAvailable(settings);
  return {
    enabled,
    upiId: enabled ? settings.upiId : null,
    payeeName: enabled ? settings.upiPayeeName || settings.storeName || '' : null,
    qrUrl: enabled ? settings.upiQrUrl || null : null,
  };
}

function lookup(orderIdParam, userId) {
  const trimmed = String(orderIdParam || '').trim();
  const filter = mongoose.Types.ObjectId.isValid(trimmed) ? { _id: trimmed } : { orderId: trimmed };
  filter.user = userId;
  return filter;
}

/** Payment details for one of the customer's own UPI orders (QR, link, amount, deadline). */
export async function getUpiPaymentDetails(userId, orderIdParam) {
  let order = await Order.findOne(lookup(orderIdParam, userId)).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.payment?.method !== 'upi') {
    throw ApiError.coded(409, 'PAYMENT_NOT_ELIGIBLE', 'This order is not paid by UPI');
  }
  order = await expireOrderIfDue(order);
  const settings = await StoreSettings.get();
  const payeeName = settings.upiPayeeName || settings.storeName || '';
  const canPay = order.status === 'pending_payment' && Boolean(settings.upiId);
  return {
    order: toOrderDTO(order),
    upiId: canPay ? settings.upiId : null,
    payeeName,
    qrUrl: canPay ? settings.upiQrUrl || null : null,
    amount: order.pricing.grandTotal,
    payLink: canPay
      ? buildUpiPayLink({ upiId: settings.upiId, payeeName, amountPaise: order.pricing.grandTotal, orderId: order.orderId })
      : null,
  };
}

/**
 * Customer reports the UTR. Moves the order from `pending_payment` to `Pending` (the shop now sees it,
 * with "payment to verify") and announces it once, like a COD order at placement.
 * Repeating the same UTR is a no-op; a UTR already used on another order is refused.
 */
export async function submitUpiUtr(userId, orderIdParam, utrInput) {
  const utr = String(utrInput || '').replace(/\s+/g, '');
  if (!UTR_RE.test(utr)) {
    throw ApiError.badRequest('Enter the 12-digit UPI reference number (UTR)', undefined, 'UTR_INVALID');
  }
  let order = await Order.findOne(lookup(orderIdParam, userId)).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.payment?.method !== 'upi') {
    throw ApiError.coded(409, 'PAYMENT_NOT_ELIGIBLE', 'This order is not paid by UPI');
  }
  if (order.payment?.upi?.utr === utr) return { order: toOrderDTO(order), alreadySubmitted: true };

  order = await expireOrderIfDue(order);
  if (order.status === 'Cancelled') {
    throw ApiError.coded(409, 'ORDER_EXPIRED', 'This order was cancelled. If you already paid, please contact the store.');
  }
  if (order.status !== 'pending_payment' || order.payment?.upi?.verification !== 'awaiting_utr') {
    throw ApiError.coded(409, 'UTR_ALREADY_SUBMITTED', 'A payment reference was already sent for this order');
  }

  const now = new Date();
  let updated;
  try {
    updated = await Order.findOneAndUpdate(
      { _id: order._id, status: 'pending_payment', 'payment.upi.verification': 'awaiting_utr' },
      {
        $set: {
          status: 'Pending',
          'payment.upi.verification': 'submitted',
          'payment.upi.utr': utr,
          'payment.upi.submittedAt': now,
          'payment.expiresAt': null,
        },
        $push: {
          statusHistory: {
            status: 'Pending',
            at: now,
            by: userId,
            actorType: 'customer',
            note: 'UPI payment reported — shop to verify',
          },
        },
      },
      { returnDocument: 'after' },
    ).lean();
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.coded(409, 'UTR_ALREADY_USED', 'This UPI reference number is already used on another order');
    }
    throw err;
  }
  if (!updated) {
    throw ApiError.coded(409, 'UTR_ALREADY_SUBMITTED', 'A payment reference was already sent for this order');
  }

  try {
    emitToAdmins('order:new', {
      id: String(updated._id),
      orderId: updated.orderId,
      orderType: updated.orderType || 'retail',
      status: updated.status,
      grandTotal: updated.pricing?.grandTotal || 0,
      deliveryMethod: updated.deliveryMethod,
      createdAt: updated.createdAt,
    });
  } catch {
    // Realtime emission is best-effort
  }
  return { order: toOrderDTO(updated), alreadySubmitted: false };
}

/**
 * A verified UPI payment on a cancelled order must be paid back by the shop by hand (there is no
 * gateway). Marks the refund as due; the admin records it with the existing manual-refund action.
 */
export async function markUpiRefundDue(orderId) {
  const order = await Order.findById(orderId).select('pricing.grandTotal').lean();
  if (!order) return;
  await Order.updateOne(
    {
      _id: orderId,
      status: 'Cancelled',
      'payment.method': 'upi',
      'payment.status': 'paid',
      'refund.status': { $in: ['not_applicable', 'pending'] },
      'refund.reference': null,
    },
    { $set: { 'refund.status': 'pending', 'refund.amount': order.pricing.grandTotal, 'refund.mode': 'manual' } },
  );
}
