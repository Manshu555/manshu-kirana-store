import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Order } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { cancelOrderInTxn, runInOrderTxn, toCustomerOrderDTO, toOrderDTO } from './order.service.js';
import { ensureOrderDeliveryOtp } from './deliveryOtp.service.js';
import { expireOrderIfDue } from './expirySweep.service.js';
import { ApiError } from '../utils/ApiError.js';
import { emitToAdmins } from '../realtime/index.js';
import { markUpiRefundDue, publicUpiConfig } from './upiPayment.service.js';

function getRazorpayCreds() {
  const keyId = process.env.RAZORPAY_KEY_ID || env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET || env.RAZORPAY_KEY_SECRET || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || env.RAZORPAY_WEBHOOK_SECRET || '';
  return { keyId, keySecret, webhookSecret };
}

export function isRazorpayConfigured() {
  const { keyId, keySecret } = getRazorpayCreds();
  return Boolean(keyId && keySecret);
}

const defaultGateway = {
  async request(path, { method = 'GET', body } = {}) {
    const { keyId, keySecret } = getRazorpayCreds();
    if (!keyId || !keySecret) {
      throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'Online payment is currently unavailable');
    }
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw ApiError.coded(502, 'PAYMENT_GATEWAY_ERROR', data?.error?.description || 'Payment gateway request failed');
    }
    return data;
  },
  async createOrder({ amount, currency = 'INR', receipt, notes }) {
    return this.request('/orders', { method: 'POST', body: { amount, currency, receipt, notes } });
  },
  async fetchPayment(paymentId) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' });
  },
  async refundPayment(paymentId, { amount, notes }) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      body: { amount, notes },
    });
  },
};

let gatewayAdapter = defaultGateway;

/** Allows tests to stub the HTTP gateway transport without fake success paths in app logic. */
export function setRazorpayGateway(adapter) {
  gatewayAdapter = adapter || defaultGateway;
}

export function resetRazorpayGateway() {
  gatewayAdapter = defaultGateway;
}

/** Constant-time HMAC-SHA256 check helper (length-checked first). */
export function timingSafeHexCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpayPaymentSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature, secret }) {
  if (!secret || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  return timingSafeHexCompare(razorpaySignature, expected);
}

export function verifyRazorpayWebhookSignature({ rawBody, signatureHeader, secret }) {
  if (!secret || !signatureHeader || !Buffer.isBuffer(rawBody) || rawBody.length === 0) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeHexCompare(String(signatureHeader).trim(), expected);
}

export async function getPublicPaymentConfig() {
  const settings = await StoreSettings.get();
  const { keyId, keySecret } = getRazorpayCreds();
  const enabled = Boolean(settings.onlinePaymentEnabled && keyId && keySecret);
  return {
    enabled,
    onlinePaymentEnabled: Boolean(settings.onlinePaymentEnabled),
    keyId: enabled ? keyId : null,
    currency: 'INR',
    codEnabled: Boolean(settings.codEnabled),
    codMaxAmount: settings.codMaxAmount ?? 0,
    upi: publicUpiConfig(settings),
  };
}

function buildOrderLookupFilter(orderIdParam, userId = null) {
  const trimmed = String(orderIdParam || '').trim();
  const filter = mongoose.Types.ObjectId.isValid(trimmed) ? { _id: trimmed } : { orderId: trimmed };
  if (userId) filter.user = userId;
  return filter;
}

/**
 * Initializes or retries Razorpay checkout for an existing `pending_payment` order.
 * Never trusts client-supplied amount; uses `order.pricing.grandTotal`.
 */
export async function initRazorpayOrder(userId, orderIdParam) {
  const settings = await StoreSettings.get();
  const { keyId, keySecret } = getRazorpayCreds();
  if (!settings.onlinePaymentEnabled || !keyId || !keySecret) {
    throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'Online payment is currently unavailable');
  }

  let order = await Order.findOne(buildOrderLookupFilter(orderIdParam, userId)).lean();
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  // Lazy expiry check before issuing a payment attempt
  order = await expireOrderIfDue(order);

  if (order.status === 'Cancelled') {
    throw ApiError.coded(409, 'ORDER_EXPIRED', 'This order has been cancelled or expired');
  }
  if (order.payment?.method !== 'razorpay' || order.status !== 'pending_payment' || order.payment?.status === 'paid') {
    throw ApiError.coded(409, 'PAYMENT_NOT_ELIGIBLE', 'This order does not require online payment');
  }

  // Reuse active unfailed gateway order id to avoid unnecessary duplicates
  if (order.payment.razorpayOrderId && order.payment.status === 'pending') {
    return {
      keyId,
      razorpayOrderId: order.payment.razorpayOrderId,
      amount: order.pricing.grandTotal,
      currency: 'INR',
      order: toOrderDTO(order),
    };
  }

  const rzpOrder = await gatewayAdapter.createOrder({
    amount: order.pricing.grandTotal,
    currency: 'INR',
    receipt: order.orderId,
    notes: { orderId: order.orderId, userId: String(userId) },
  });

  if (!rzpOrder?.id) {
    throw ApiError.coded(502, 'PAYMENT_GATEWAY_ERROR', 'Gateway did not return an order reference');
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: 'pending_payment', 'payment.status': { $ne: 'paid' } },
    {
      $set: {
        'payment.razorpayOrderId': rzpOrder.id,
        'payment.status': 'pending',
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!updated) {
    throw ApiError.coded(409, 'PAYMENT_NOT_ELIGIBLE', 'Order payment state changed concurrently');
  }

  return {
    keyId,
    razorpayOrderId: updated.payment.razorpayOrderId,
    amount: updated.pricing.grandTotal,
    currency: 'INR',
    order: toOrderDTO(updated),
  };
}

/**
 * Triggers a Razorpay refund idempotently when an already-paid order is cancelled
 * or a late capture arrives after order cancellation/expiry (§5.3, §5.4).
 */
export async function triggerOrderRefund(orderId, { actorId = null, lateCapture = false } = {}) {
  const { keyId, keySecret } = getRazorpayCreds();
  const order = await Order.findById(orderId).lean();
  if (!order) return null;

  if (order.refund?.reference || order.refund?.status === 'initiated' || order.refund?.status === 'processed') {
    return toOrderDTO(order);
  }
  const paymentId = order.payment?.razorpayPaymentId;
  if (!paymentId || !keyId || !keySecret) return toOrderDTO(order);

  // Atomically guard against duplicate refund API calls
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      'refund.reference': null,
      'refund.status': { $in: ['not_applicable', 'pending', 'failed'] },
    },
    {
      $set: {
        'refund.status': 'pending',
        'refund.amount': order.pricing.grandTotal,
        'refund.mode': 'razorpay',
        'refund.initiatedBy': actorId,
        'refund.lateCaptureFlag': Boolean(lateCapture || order.refund?.lateCaptureFlag),
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!claimed) {
    const latest = await Order.findById(order._id).lean();
    return toOrderDTO(latest);
  }

  try {
    const rfnd = await gatewayAdapter.refundPayment(paymentId, {
      amount: claimed.pricing.grandTotal,
      notes: {
        orderId: claimed.orderId,
        reason: lateCapture ? 'late_capture_expired_order' : 'order_cancelled',
      },
    });
    const updated = await Order.findByIdAndUpdate(
      claimed._id,
      {
        $set: {
          'refund.status': 'initiated',
          'refund.reference': rfnd?.id || null,
          'refund.initiatedAt': new Date(),
          'refund.failureReason': '',
        },
      },
      { returnDocument: 'after' },
    ).lean();
    return toOrderDTO(updated);
  } catch (err) {
    const updated = await Order.findByIdAndUpdate(
      claimed._id,
      {
        $set: {
          'refund.status': 'failed',
          'refund.failureReason': err?.message || 'Refund initiation failed',
        },
      },
      { returnDocument: 'after' },
    ).lean();
    return toOrderDTO(updated);
  }
}

async function confirmCapturedPaymentInTxn({
  orderFilter,
  razorpayOrderId,
  razorpayPaymentId,
  paidAmount,
  source = 'verify',
}) {
  const res = await runInOrderTxn(async (session) => {
    const order = await Order.findOne(orderFilter).session(session);
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

    if (order.payment?.razorpayOrderId !== razorpayOrderId) {
      throw ApiError.coded(400, 'PAYMENT_MISMATCH', 'Payment order reference does not match');
    }
    if (paidAmount !== order.pricing.grandTotal) {
      throw ApiError.coded(400, 'PAYMENT_MISMATCH', 'Payment amount does not match order total');
    }

    // Late capture after order expiry or cancellation -> never revive expired order
    if (order.status === 'Cancelled') {
      order.payment.razorpayPaymentId = razorpayPaymentId;
      order.payment.status = 'paid';
      order.payment.paidAt = order.payment.paidAt || new Date();
      if (!order.payment.attempts.some((a) => a.paymentId === razorpayPaymentId && a.status === 'captured')) {
        order.payment.attempts.push({
          paymentId: razorpayPaymentId,
          razorpayOrderId,
          status: 'captured',
          at: new Date(),
        });
      }
      if (order.refund.status === 'not_applicable') {
        order.refund.status = 'pending';
        order.refund.amount = order.pricing.grandTotal;
        order.refund.lateCaptureFlag = true;
      }
      await order.save({ session });
      return { order: order.toObject(), lateCapture: true, alreadyPaid: false };
    }

    // State-idempotent: already paid
    if (order.payment?.status === 'paid' && order.payment?.razorpayPaymentId === razorpayPaymentId) {
      return { order: order.toObject(), lateCapture: false, alreadyPaid: true };
    }

    const now = new Date();
    order.payment.status = 'paid';
    order.payment.razorpayPaymentId = razorpayPaymentId;
    order.payment.paidAt = order.payment.paidAt || now;
    ensureOrderDeliveryOtp(order, now);
    if (!order.payment.attempts.some((a) => a.paymentId === razorpayPaymentId && a.status === 'captured')) {
      order.payment.attempts.push({
        paymentId: razorpayPaymentId,
        razorpayOrderId,
        status: 'captured',
        at: now,
      });
    }

    if (order.status === 'pending_payment') {
      order.status = 'Pending';
      order.statusHistory.push({
        status: 'Pending',
        at: now,
        by: source === 'verify' ? order.user : null,
        actorType: source === 'verify' ? 'customer' : 'system',
        note: `Online payment confirmed (${source})`,
      });
      ensureOrderDeliveryOtp(order, now);
    }

    await order.save({ session });
    return { order: order.toObject(), lateCapture: false, alreadyPaid: false };
  });

  // An online order becomes a real order when its payment is first confirmed: announce it once, like a
  // COD order at placement. Repeat confirmations (verify + webhook) come back as alreadyPaid and stay quiet.
  if (!res.lateCapture && !res.alreadyPaid && res.order.status === 'Pending') {
    try {
      emitToAdmins('order:new', {
        id: String(res.order._id),
        orderId: res.order.orderId,
        orderType: res.order.orderType || 'retail',
        status: res.order.status,
        grandTotal: res.order.pricing?.grandTotal || 0,
        deliveryMethod: res.order.deliveryMethod,
        createdAt: res.order.createdAt,
      });
    } catch {
      // Realtime emission is best-effort
    }
  }
  return res;
}

/**
 * Verifies Razorpay Checkout signature + fetches payment from gateway before confirming.
 */
export async function verifyClientPayment(
  userId,
  { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature },
) {
  const { keyId, keySecret } = getRazorpayCreds();
  if (!keyId || !keySecret) {
    throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'Online payment is currently unavailable');
  }

  let order = await Order.findOne(buildOrderLookupFilter(orderId, userId)).lean();
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }
  if (order.payment?.method !== 'razorpay') {
    throw ApiError.coded(409, 'PAYMENT_NOT_ELIGIBLE', 'Order does not use online payment');
  }
  if (order.payment?.razorpayOrderId !== razorpayOrderId) {
    throw ApiError.coded(400, 'PAYMENT_MISMATCH', 'Payment order reference does not match');
  }

  const sigOk = verifyRazorpayPaymentSignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    secret: keySecret,
  });
  if (!sigOk) {
    throw ApiError.coded(400, 'PAYMENT_SIGNATURE_INVALID', 'Invalid payment verification signature');
  }

  // Re-check expiry lazily right before gateway fetch
  order = await expireOrderIfDue(order);

  const gwPayment = await gatewayAdapter.fetchPayment(razorpayPaymentId);
  if (!gwPayment || gwPayment.order_id !== razorpayOrderId || gwPayment.amount !== order.pricing.grandTotal) {
    throw ApiError.coded(400, 'PAYMENT_MISMATCH', 'Gateway payment details do not match order');
  }
  if (gwPayment.status !== 'captured' && gwPayment.status !== 'authorized') {
    await Order.updateOne(
      { _id: order._id, 'payment.status': { $ne: 'paid' } },
      {
        $set: { 'payment.status': 'failed' },
        $push: {
          'payment.attempts': {
            paymentId: razorpayPaymentId,
            razorpayOrderId,
            status: gwPayment.status || 'failed',
            errorCode: gwPayment.error_code || '',
            errorDescription: gwPayment.error_description || 'Payment was not captured',
          },
        },
      },
    );
    throw ApiError.coded(400, 'PAYMENT_FAILED', 'Payment was not completed');
  }

  const res = await confirmCapturedPaymentInTxn({
    orderFilter: { _id: order._id },
    razorpayOrderId,
    razorpayPaymentId,
    paidAmount: gwPayment.amount,
    source: 'verify',
  });

  if (res.lateCapture) {
    const refundedOrder = await triggerOrderRefund(res.order._id, {
      actorId: userId,
      lateCapture: true,
    });
    return { order: refundedOrder, lateCaptureRefunded: true };
  }

  return { order: toCustomerOrderDTO(res.order), lateCaptureRefunded: false };
}

export async function getPaymentOrderState(userId, orderIdParam) {
  let order = await Order.findOne(buildOrderLookupFilter(orderIdParam, userId)).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  order = await expireOrderIfDue(order);
  return toCustomerOrderDTO(order);
}

/**
 * Processes a signed Razorpay webhook event idempotently using raw request bytes (§15.4).
 */
export async function processRazorpayWebhook({ rawBody, signatureHeader, eventId }) {
  const { webhookSecret } = getRazorpayCreds();
  if (!webhookSecret) {
    throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'Webhook secret is not configured');
  }

  if (!verifyRazorpayWebhookSignature({ rawBody, signatureHeader, secret: webhookSecret })) {
    throw ApiError.coded(400, 'WEBHOOK_SIGNATURE_INVALID', 'Invalid webhook signature');
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw ApiError.coded(400, 'MALFORMED_JSON', 'Invalid JSON webhook payload');
  }

  const resolvedEventId = String(eventId || '').trim();
  if (!resolvedEventId) {
    throw ApiError.badRequest('Missing x-razorpay-event-id header', [], 'VALIDATION_FAILED');
  }

  const eventName = String(payload?.event || '').trim() || 'unknown';
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  try {
    await WebhookEvent.create({
      provider: 'razorpay',
      eventId: resolvedEventId,
      event: eventName,
      payloadHash,
      status: 'received',
    });
  } catch (err) {
    if (err?.code === 11000) {
      await WebhookEvent.updateOne({ eventId: resolvedEventId }, { $inc: { attempts: 1 } });
      return { duplicate: true, eventId: resolvedEventId, event: eventName };
    }
    throw err;
  }

  try {
    const paymentEntity = payload?.payload?.payment?.entity;
    const refundEntity = payload?.payload?.refund?.entity;

    if (eventName === 'payment.captured' && paymentEntity) {
      let order = await Order.findOne({ 'payment.razorpayOrderId': paymentEntity.order_id }).lean();
      if (!order) {
        await WebhookEvent.updateOne(
          { eventId: resolvedEventId },
          { $set: { status: 'ignored', processedAt: new Date(), paymentId: paymentEntity.id || null, result: 'order_not_found' } },
        );
        return { duplicate: false, ignored: true, eventId: resolvedEventId };
      }

      order = await expireOrderIfDue(order);
      const res = await confirmCapturedPaymentInTxn({
        orderFilter: { _id: order._id },
        razorpayOrderId: paymentEntity.order_id,
        razorpayPaymentId: paymentEntity.id,
        paidAmount: paymentEntity.amount,
        source: 'webhook',
      });

      if (res.lateCapture) {
        await triggerOrderRefund(res.order._id, { lateCapture: true });
      }

      await WebhookEvent.updateOne(
        { eventId: resolvedEventId },
        {
          $set: {
            status: 'processed',
            processedAt: new Date(),
            order: res.order._id,
            paymentId: paymentEntity.id,
            result: res.lateCapture ? 'late_capture_refund_initiated' : 'payment_confirmed',
          },
        },
      );
      return { duplicate: false, processed: true, eventId: resolvedEventId, lateCapture: res.lateCapture };
    }

    if (eventName === 'payment.failed' && paymentEntity) {
      const order = await Order.findOneAndUpdate(
        {
          'payment.razorpayOrderId': paymentEntity.order_id,
          'payment.status': { $ne: 'paid' }, // Never overwrite paid state
        },
        {
          $set: { 'payment.status': 'failed' },
          $push: {
            'payment.attempts': {
              paymentId: paymentEntity.id || null,
              razorpayOrderId: paymentEntity.order_id,
              status: 'failed',
              errorCode: paymentEntity.error_code || '',
              errorDescription: paymentEntity.error_description || 'Payment failed',
            },
          },
        },
        { returnDocument: 'after' },
      ).lean();

      await WebhookEvent.updateOne(
        { eventId: resolvedEventId },
        {
          $set: {
            status: order ? 'processed' : 'ignored',
            processedAt: new Date(),
            order: order?._id || null,
            paymentId: paymentEntity.id || null,
            result: order ? 'payment_failed_recorded' : 'skipped_already_paid_or_missing',
          },
        },
      );
      return { duplicate: false, processed: Boolean(order), eventId: resolvedEventId };
    }

    if ((eventName === 'refund.processed' || eventName === 'refund.failed') && refundEntity) {
      const order = await Order.findOne({
        $or: [
          { 'refund.reference': refundEntity.id },
          { 'payment.razorpayPaymentId': refundEntity.payment_id },
        ],
      });
      if (!order) {
        await WebhookEvent.updateOne(
          { eventId: resolvedEventId },
          { $set: { status: 'ignored', processedAt: new Date(), paymentId: refundEntity.payment_id || null, result: 'order_not_found' } },
        );
        return { duplicate: false, ignored: true, eventId: resolvedEventId };
      }

      if (eventName === 'refund.processed') {
        const isPartial = typeof refundEntity.amount === 'number' && refundEntity.amount < order.pricing.grandTotal;
        order.refund.status = 'processed';
        order.refund.reference = order.refund.reference || refundEntity.id;
        order.refund.processedAt = order.refund.processedAt || new Date();
        order.refund.confirmedVia = 'webhook';
        order.refund.failureReason = '';
        order.payment.status = isPartial ? 'partially_refunded' : 'refunded';
      } else {
        order.refund.status = 'failed';
        order.refund.failureReason = refundEntity.error_description || 'Gateway refund failed';
      }
      await order.save();

      await WebhookEvent.updateOne(
        { eventId: resolvedEventId },
        {
          $set: {
            status: 'processed',
            processedAt: new Date(),
            order: order._id,
            paymentId: refundEntity.payment_id || null,
            result: eventName,
          },
        },
      );
      return { duplicate: false, processed: true, eventId: resolvedEventId };
    }

    await WebhookEvent.updateOne(
      { eventId: resolvedEventId },
      { $set: { status: 'ignored', processedAt: new Date(), result: `unhandled_event:${eventName}` } },
    );
    return { duplicate: false, ignored: true, eventId: resolvedEventId };
  } catch (err) {
    await WebhookEvent.updateOne(
      { eventId: resolvedEventId },
      { $set: { status: 'failed', failureReason: err?.message || 'Processing error' } },
    ).catch(() => {});
    throw err;
  }
}

export async function cancelAndRefundCustomerOrder(order) {
  if (order.payment?.method === 'upi' && order.payment?.status === 'paid' && order.status === 'Cancelled') {
    await markUpiRefundDue(order.id);
    return toOrderDTO(await Order.findById(order.id).lean());
  }
  if (order.payment?.method === 'razorpay' && order.payment?.status === 'paid' && order.status === 'Cancelled') {
    return triggerOrderRefund(order.id, { actorId: order.user, lateCapture: false });
  }
  return order;
}

export { cancelOrderInTxn };
