import mongoose from 'mongoose';
import { ADMIN_CANCEL_REASONS, Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { expireOrderIfDue } from './expirySweep.service.js';
import { cancelOrderInTxn, runInOrderTxn, toOrderDTO } from './order.service.js';
import { ensureOrderDeliveryOtp } from './deliveryOtp.service.js';
import { applyOrderTransition } from './orderLifecycle.js';
import { syncRouteStopForOrder } from './deliveryRoute.service.js';
import { triggerOrderRefund } from './payment.service.js';
import { markUpiRefundDue } from './upiPayment.service.js';
import { buildOrderStatusWhatsappLink } from './whatsapp.service.js';
import { emitToAdmins, emitToUser } from '../realtime/index.js';
import { ApiError } from '../utils/ApiError.js';

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');


const ADMIN_CANCELLABLE = new Set(['Pending', 'Confirmed', 'Packed', 'Out for Delivery']);
const OUT_FOR_DELIVERY_REASONS = new Set(['customer_unreachable', 'delivery_failed']);

function buildOrderLookup(idOrOrderId) {
  const trimmed = String(idOrOrderId || '').trim();
  return mongoose.Types.ObjectId.isValid(trimmed) ? { _id: trimmed } : { orderId: trimmed };
}

function toAdminOrderDTO(o) {
  const dto = toOrderDTO(o);
  const userObj = o.user && typeof o.user === 'object' && o.user.email ? o.user : null;
  return {
    ...dto,
    user: userObj ? String(userObj._id) : dto.user,
    customer: userObj
      ? {
          id: String(userObj._id),
          name: userObj.name || '',
          email: userObj.email || '',
          phone: userObj.phone || '',
        }
      : null,
    refund: {
      ...dto.refund,
      lateCaptureFlag: Boolean(o.refund?.lateCaptureFlag),
    },
    packing: {
      packedItems: (o.packing?.packedItems || []).map((pi) => ({
        variantId: String(pi.variantId),
        qty: pi.qty,
      })),
      packedBy: o.packing?.packedBy ? String(o.packing.packedBy) : null,
      packedAt: o.packing?.packedAt ? new Date(o.packing.packedAt).toISOString() : null,
    },
    whatsappLog: (o.whatsappLog || []).map((w) => ({
      status: w.status,
      sentVia: w.sentVia,
      by: w.by ? String(w.by) : null,
      at: w.at ? new Date(w.at).toISOString() : null,
    })),
  };
}

function emitOrderUpdateEvents(orderDto) {
  try {
    const payload = {
      orderId: orderDto.orderId,
      id: orderDto.id,
      status: orderDto.status,
      refund: orderDto.refund,
      payment: orderDto.payment,
    };
    if (orderDto.user) emitToUser(orderDto.user, 'order:update', payload);
    emitToAdmins('order:update', payload);
  } catch {
    // Realtime emission is best-effort
  }
}

export async function listAdminOrders({
  status,
  orderType,
  deliveryMethod,
  packagingType,
  q,
  date,
  slot,
  refundStatus,
  paymentVerification,
  page = 1,
  limit = 20,
}) {
  const clauses = [];
  if (status) clauses.push({ status });
  if (orderType === 'retail') {
    clauses.push({ $or: [{ orderType: 'retail' }, { orderType: { $exists: false } }] });
  } else if (orderType === 'wholesale') {
    clauses.push({ orderType: 'wholesale' });
  }
  if (deliveryMethod) clauses.push({ deliveryMethod });
  if (packagingType) clauses.push({ 'items.packagingType': packagingType });
  if (refundStatus) {
    const statuses = String(refundStatus)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (statuses.length) clauses.push({ 'refund.status': { $in: statuses } });
  }
  // UPI orders whose customer reported a payment the shop has not checked yet
  if (paymentVerification === 'upi_to_verify') {
    clauses.push({ 'payment.method': 'upi', 'payment.upi.verification': 'submitted' });
  }
  if (date) clauses.push({ $or: [{ 'deliveryBatch.date': date }, { 'deliverySlot.date': date }] });
  if (slot) clauses.push({ 'deliverySlot.windowId': slot });

  if (q && q.trim()) {
    const re = new RegExp(escapeRegex(q.trim()), 'i');
    const matchingUsers = await User.find({ $or: [{ name: re }, { phone: re }, { email: re }] })
      .select('_id')
      .limit(50)
      .lean();
    const userIds = matchingUsers.map((u) => u._id);
    clauses.push({
      $or: [
        { orderId: re },
        { 'shippingAddress.name': re },
        { 'shippingAddress.phone': re },
        { 'payment.upi.utr': re },
        ...(userIds.length ? [{ user: { $in: userIds } }] : []),
      ],
    });
  }

  const filter = clauses.length ? { $and: clauses } : {};
  const skip = (page - 1) * limit;

  const [rawDocs, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email phone')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  const docs = await Promise.all(rawDocs.map((d) => expireOrderIfDue(d)));
  return {
    items: docs.map(toAdminOrderDTO),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getAdminOrder(idOrOrderId) {
  let doc = await Order.findOne(buildOrderLookup(idOrOrderId)).populate('user', 'name email phone').lean();
  if (!doc) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  doc = await expireOrderIfDue(doc);
  // Re-fetch with populated user if expired
  if (doc && typeof doc.user !== 'object') {
    doc = await Order.findById(doc._id).populate('user', 'name email phone').lean();
  }
  return toAdminOrderDTO(doc);
}

export async function transitionAdminOrderStatus(idOrOrderId, { status: nextStatus, note = '' }, adminUser) {
  const order = await Order.findOne(buildOrderLookup(idOrOrderId));
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

  if (order.status === nextStatus) {
    return getAdminOrder(order._id);
  }

  applyOrderTransition(order, nextStatus, {
    actorId: adminUser._id,
    actorType: 'admin',
    note: String(note || '').trim() || `Marked ${nextStatus} by admin`,
  });
  await order.save();
  // Keep a delivery route in step when the admin closes an order from the orders screen.
  if (nextStatus === 'Delivered' && order.deliveryRoute) {
    await syncRouteStopForOrder(order._id, 'delivered').catch(() => {});
  }

  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

export async function cancelAdminOrder(idOrOrderId, { reasonCode, reasonNote = '' }, adminUser) {
  if (!ADMIN_CANCEL_REASONS.includes(reasonCode)) {
    throw ApiError.badRequest('Invalid admin cancellation reason', undefined, 'VALIDATION_FAILED');
  }
  if (reasonCode === 'other' && !String(reasonNote || '').trim()) {
    throw ApiError.badRequest('Please enter a note explaining the cancellation', undefined, 'VALIDATION_FAILED');
  }

  const { order, alreadyCancelled } = await runInOrderTxn(async (session) => {
    const existing = await Order.findOne(buildOrderLookup(idOrOrderId)).session(session);
    if (!existing) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (existing.status === 'Out for Delivery' && !OUT_FOR_DELIVERY_REASONS.has(reasonCode)) {
      throw ApiError.coded(
        409,
        'ORDER_NOT_CANCELLABLE',
        'Out-for-delivery orders can only be cancelled for customer unreachable or delivery failed',
        { status: existing.status },
      );
    }
    return cancelOrderInTxn({
      orderFilter: { _id: existing._id },
      allowedStatuses: ADMIN_CANCELLABLE,
      reasonCode,
      reasonNote,
      actorId: adminUser._id,
      actorType: 'admin',
      stockReason: 'order_cancelled',
      session,
    });
  });

  if (!alreadyCancelled && order.payment?.method === 'razorpay' && order.payment?.status === 'paid') {
    await triggerOrderRefund(order._id, { actorId: adminUser._id, lateCapture: false });
  }
  if (!alreadyCancelled && order.payment?.method === 'upi' && order.payment?.status === 'paid') {
    await markUpiRefundDue(order._id);
  }
  if (!alreadyCancelled) await syncRouteStopForOrder(order._id, 'cancelled').catch(() => {});

  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

export async function initiateAdminRefund(idOrOrderId, adminUser) {
  const order = await Order.findOne(buildOrderLookup(idOrOrderId)).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

  if (order.payment?.method !== 'razorpay' || order.payment?.status !== 'paid') {
    throw ApiError.coded(409, 'REFUND_NOT_ELIGIBLE', 'Only paid online orders can be refunded via Razorpay');
  }
  if (!['pending', 'failed'].includes(order.refund?.status)) {
    throw ApiError.coded(409, 'REFUND_NOT_ELIGIBLE', `Refund is currently "${order.refund?.status || 'not_applicable'}"`);
  }

  await triggerOrderRefund(order._id, {
    actorId: adminUser._id,
    lateCapture: Boolean(order.refund?.lateCaptureFlag),
  });

  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

export async function recordAdminManualRefund(idOrOrderId, { reference, note = '', confirmed }, adminUser) {
  if (!confirmed) {
    throw ApiError.badRequest('Admin confirmation is required for manual refunds', undefined, 'VALIDATION_FAILED');
  }
  const ref = String(reference || '').trim();
  if (ref.length < 3) {
    throw ApiError.badRequest('Payment reference (UPI/bank ref) is required', undefined, 'VALIDATION_FAILED');
  }

  const order = await Order.findOne(buildOrderLookup(idOrOrderId));
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

  if (!['razorpay', 'upi'].includes(order.payment?.method) || order.payment?.status !== 'paid') {
    throw ApiError.coded(409, 'REFUND_NOT_ELIGIBLE', 'Only paid online orders can be marked refunded');
  }
  if (!['pending', 'failed', 'initiated'].includes(order.refund?.status)) {
    throw ApiError.coded(409, 'REFUND_NOT_ELIGIBLE', `Refund is currently "${order.refund?.status || 'not_applicable'}"`);
  }

  const now = new Date();
  order.refund.status = 'processed';
  order.refund.amount = order.refund.amount || order.pricing.grandTotal;
  order.refund.reference = ref;
  order.refund.mode = 'manual';
  order.refund.initiatedBy = order.refund.initiatedBy || adminUser._id;
  order.refund.initiatedAt = order.refund.initiatedAt || now;
  order.refund.processedAt = now;
  order.refund.failureReason = '';
  order.refund.confirmedVia = 'admin_manual_confirmation';
  order.payment.status = 'refunded';
  order.statusHistory.push({
    status: order.status,
    at: now,
    by: adminUser._id,
    actorType: 'admin',
    note: `Manual refund recorded (ref: ${ref})${note ? ` — ${note}` : ''}`,
  });
  await order.save();

  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

export async function getAdminOrderWhatsappLink(idOrOrderId, template) {
  const order = await Order.findOne(buildOrderLookup(idOrOrderId)).populate('user', 'phone').lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  return buildOrderStatusWhatsappLink({
    order,
    customerPhone: order.shippingAddress?.phone || order.user?.phone || '',
    template,
  });
}

export async function logAdminOrderWhatsapp(idOrOrderId, { status }, adminUser) {
  const order = await Order.findOneAndUpdate(
    buildOrderLookup(idOrOrderId),
    {
      $push: {
        whatsappLog: {
          status,
          sentVia: 'click_to_chat_link',
          by: adminUser._id,
          at: new Date(),
        },
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  return getAdminOrder(order._id);
}

/**
 * Marks a COD/cash order as payment collected (admin audit log recorded).
 */
export async function recordAdminCodPayment(idOrOrderId, { note = '' } = {}, adminUser) {
  const order = await Order.findOne(buildOrderLookup(idOrOrderId));
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.payment?.method !== 'cod') {
    throw ApiError.coded(409, 'PAYMENT_NOT_COD', 'Only COD / cash orders can be manually marked paid');
  }
  if (['Cancelled', 'PaymentFailed', 'Expired'].includes(order.status)) {
    throw ApiError.coded(409, 'ORDER_NOT_ELIGIBLE', `Cannot record payment for "${order.status}" order`);
  }
  if (order.payment?.codCollected && order.payment?.status === 'paid') {
    return getAdminOrder(order._id);
  }
  const now = new Date();
  order.payment.codCollected = true;
  order.payment.status = 'paid';
  order.payment.paidAt = order.payment.paidAt || now;
  ensureOrderDeliveryOtp(order, now);
  order.statusHistory.push({
    status: order.status,
    at: now,
    by: adminUser._id,
    actorType: 'admin',
    note: String(note || '').trim() || 'COD / cash payment recorded by admin',
  });
  await order.save();

  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

/**
 * The shop has seen the UPI payment in its bank / UPI app: mark the order paid. Works on a reported UTR
 * (`Pending`) and also on an order still waiting for one (`pending_payment`), for a customer who paid but
 * closed the page before sending the UTR; that order then becomes a normal `Pending` order.
 */
export async function verifyUpiPayment(idOrOrderId, { utr = '' } = {}, adminUser) {
  const order = await Order.findOne(buildOrderLookup(idOrOrderId));
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.payment?.method !== 'upi') {
    throw ApiError.coded(409, 'PAYMENT_NOT_UPI', 'This order is not paid by UPI');
  }
  if (order.payment.status === 'paid') return getAdminOrder(order._id);
  if (order.status === 'Cancelled') {
    throw ApiError.coded(409, 'ORDER_NOT_ELIGIBLE', 'This order is cancelled; record a refund instead if money was received');
  }
  const typedUtr = String(utr || '').replace(/\s+/g, '');
  if (!order.payment.upi?.utr && typedUtr) order.payment.upi.utr = typedUtr;

  const now = new Date();
  const fromPending = order.status === 'pending_payment';
  order.payment.status = 'paid';
  order.payment.paidAt = now;
  order.payment.expiresAt = null;
  order.payment.upi.verification = 'verified';
  order.payment.upi.reviewedBy = adminUser._id;
  order.payment.upi.reviewedAt = now;
  if (fromPending) order.status = 'Pending';
  ensureOrderDeliveryOtp(order, now);
  order.statusHistory.push({
    status: order.status,
    at: now,
    by: adminUser._id,
    actorType: 'admin',
    note: `UPI payment verified${order.payment.upi.utr ? ` (UTR ${order.payment.upi.utr})` : ''}`,
  });
  try {
    await order.save();
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.coded(409, 'UTR_ALREADY_USED', 'This UPI reference number is already used on another order');
    }
    throw err;
  }

  if (fromPending) {
    try {
      emitToAdmins('order:new', {
        id: String(order._id),
        orderId: order.orderId,
        orderType: order.orderType || 'retail',
        status: order.status,
        grandTotal: order.pricing?.grandTotal || 0,
        deliveryMethod: order.deliveryMethod,
        createdAt: order.createdAt,
      });
    } catch {
      // Realtime emission is best-effort
    }
  }
  const dto = await getAdminOrder(order._id);
  emitOrderUpdateEvents(dto);
  return dto;
}

/**
 * The reported UPI payment did not arrive: cancel the order (stock and slot are released) with reason
 * payment_failed. Only before the payment was verified.
 */
export async function rejectUpiPayment(idOrOrderId, { reason = '' } = {}, adminUser) {
  const existing = await Order.findOne(buildOrderLookup(idOrOrderId)).lean();
  if (!existing) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (existing.payment?.method !== 'upi') {
    throw ApiError.coded(409, 'PAYMENT_NOT_UPI', 'This order is not paid by UPI');
  }
  if (existing.payment?.status === 'paid') {
    throw ApiError.coded(409, 'ORDER_NOT_ELIGIBLE', 'This payment was already verified; cancel the order and refund instead');
  }
  const note = String(reason || '').trim().slice(0, 200);
  const { alreadyCancelled } = await runInOrderTxn(async (session) => {
    const res = await cancelOrderInTxn({
      orderFilter: { _id: existing._id, 'payment.status': { $ne: 'paid' } },
      allowedStatuses: new Set(['pending_payment', ...ADMIN_CANCELLABLE]),
      reasonCode: 'payment_failed',
      reasonNote: note || 'UPI payment not received',
      actorId: adminUser._id,
      actorType: 'admin',
      stockReason: 'order_cancelled',
      session,
    });
    if (!res.alreadyCancelled) {
      await Order.updateOne(
        { _id: existing._id },
        {
          $set: {
            'payment.status': 'failed',
            'payment.upi.verification': 'rejected',
            'payment.upi.reviewedBy': adminUser._id,
            'payment.upi.reviewedAt': new Date(),
            'payment.upi.rejectReason': note,
          },
        },
        { session },
      );
    }
    return res;
  });
  if (!alreadyCancelled) await syncRouteStopForOrder(existing._id, 'cancelled').catch(() => {});
  const dto = await getAdminOrder(existing._id);
  emitOrderUpdateEvents(dto);
  return dto;
}
