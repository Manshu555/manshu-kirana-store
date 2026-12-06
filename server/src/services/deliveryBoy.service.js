import mongoose from 'mongoose';
import { DeliveryRoute } from '../models/DeliveryRoute.js';
import { Order } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { emitToAdmins, emitToUser } from '../realtime/index.js';
import { ApiError } from '../utils/ApiError.js';
import { recordCollectionInTxn } from './deliveryCash.service.js';
import { syncRouteStopForOrder } from './deliveryRoute.service.js';
import {
  backfillOrderDeliveryOtpIfNeeded,
  requiresDeliveryOtpForHandoff,
  verifyDeliveryOtpMatch,
} from './deliveryOtp.service.js';
import { runInOrderTxn, toOrderDTO } from './order.service.js';
import { applyOrderTransition } from './orderLifecycle.js';

function buildOrderLookup(idOrOrderId) {
  const trimmed = String(idOrOrderId || '').trim();
  return mongoose.Types.ObjectId.isValid(trimmed) ? { _id: trimmed } : { orderId: trimmed };
}

export function buildUpiPayUri({ upiId, payeeName, amountPaise, orderId }) {
  const pa = String(upiId || '').trim();
  if (!pa) return '';
  const pn = String(payeeName || 'Manshu Kirana Store').trim().slice(0, 80);
  const am = ((Number(amountPaise) || 0) / 100).toFixed(2);
  const tn = `Order ${orderId}`;
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${encodeURIComponent(am)}&cu=INR&tn=${encodeURIComponent(tn)}`;
}

function toDeliveryOrderDTO(o, settings) {
  const dto = toOrderDTO(o);
  const userObj = o.user && typeof o.user === 'object' ? o.user : null;
  const amountDuePaise =
    dto.payment?.method === 'cod' && !dto.payment?.codCollected ? dto.pricing?.grandTotal || 0 : 0;
  const payeeName = settings.upiPayeeName || settings.storeName || 'Manshu Kirana Store';
  return {
    id: dto.id,
    orderId: dto.orderId,
    status: dto.status,
    orderType: dto.orderType,
    customer: {
      name: dto.shippingAddress?.name || userObj?.name || '',
      phone: dto.shippingAddress?.phone || userObj?.phone || '',
    },
    shippingAddress: dto.shippingAddress,
    deliverySlot: dto.deliverySlot,
    items: dto.items.map((it) => ({
      name: it.name,
      nameHi: it.nameHi,
      qty: it.qty,
      qtyLabel: it.qtyLabel,
      qtyLabelHi: it.qtyLabelHi,
    })),
    pricing: { grandTotal: dto.pricing?.grandTotal || 0 },
    payment: {
      method: dto.payment.method,
      status: dto.payment.status,
      codCollected: dto.payment.codCollected,
      collectionMethod: dto.payment.collectionMethod,
      collectedAt: dto.payment.collectedAt,
      collectionNote: dto.payment.collectionNote,
      amountDuePaise,
    },
    upiUri:
      amountDuePaise > 0 && settings.upiId
        ? buildUpiPayUri({ upiId: settings.upiId, payeeName, amountPaise: amountDuePaise, orderId: dto.orderId })
        : '',
    requiresOtp: requiresDeliveryOtpForHandoff(o),
    createdAt: dto.createdAt,
  };
}

function emitDeliveryUpdate(order) {
  try {
    const payload = {
      orderId: order.orderId,
      id: String(order._id),
      status: order.status,
      payment: order.payment,
    };
    if (order.user) emitToUser(String(order.user), 'order:update', payload);
    emitToAdmins('order:update', payload);
  } catch {
    // best-effort realtime
  }
}

/**
 * Lists home-delivery orders ready for or completed by delivery boys.
 * Unpacked orders (Pending / Confirmed) are never included: Admin Packing is mandatory first.
 */
export async function listDeliveryBoyOrders() {
  const settings = await StoreSettings.get();
  const [active, recentDelivered] = await Promise.all([
    Order.find({
      $or: [
        { deliveryMethod: 'home_delivery', status: { $in: ['Packed', 'Out for Delivery'] } },
        { status: 'Out for Delivery' },
      ],
    })
      .populate('user', 'name phone')
      .sort({ status: 1, createdAt: 1 })
      .limit(100)
      .lean(),
    Order.find({
      status: 'Delivered',
      $or: [
        { deliveryMethod: 'home_delivery' },
        { 'payment.collectionMethod': { $in: ['cash', 'upi_qr'] } },
      ],
    })
      .populate('user', 'name phone')
      .sort({ 'payment.collectedAt': -1, updatedAt: -1 })
      .limit(15)
      .lean(),
  ]);

  return {
    upiConfig: {
      upiId: settings.upiId || '',
      upiPayeeName: settings.upiPayeeName || settings.storeName || 'Manshu Kirana Store',
      upiQrUrl: settings.upiQrUrl || '',
    },
    items: [...active, ...recentDelivered].map((o) => toDeliveryOrderDTO(o, settings)),
  };
}

/** Marks a Packed home-delivery order as Out for Delivery (never unpacks/skips Admin Packing). */
export async function startOrderDeliveryByBoy(idOrOrderId, actorUser) {
  const order = await runInOrderTxn(async (session) => {
    const doc = await Order.findOne(buildOrderLookup(idOrOrderId)).session(session);
    if (!doc) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (doc.deliveryMethod !== 'home_delivery') {
      throw ApiError.badRequest('Pickup orders stay at the store counter', undefined, 'VALIDATION_FAILED');
    }
    if (doc.status !== 'Packed') {
      throw ApiError.coded(
        409,
        'INVALID_STATUS_TRANSITION',
        doc.status === 'Confirmed' || doc.status === 'Pending'
          ? 'Admin must mark this order Packed before delivery can start'
          : `Cannot start delivery from "${doc.status}"`,
        { from: doc.status, to: 'Out for Delivery' },
      );
    }
    applyOrderTransition(doc, 'Out for Delivery', {
      actorId: actorUser._id,
      actorType: 'delivery',
      note: `Picked up for delivery by ${actorUser.name}`,
    });
    await doc.save({ session });
    return doc;
  });

  emitDeliveryUpdate(order);
  const settings = await StoreSettings.get();
  return toDeliveryOrderDTO(order.toObject(), settings);
}

/**
 * Completes delivery for a Packed / Out for Delivery home-delivery order, recording
 * either Cash (`cash`) or Admin UPI QR (`upi_qr`) payment collection on COD orders,
 * or verifying the customer's 4-digit Delivery OTP when the order is already paid.
 */
export async function deliverOrderByBoy(
  idOrOrderId,
  { paymentMode = null, collectionNote = '', otp = '' } = {},
  actorUser,
) {
  const precheck = await Order.findOne(buildOrderLookup(idOrOrderId)).lean();
  if (!precheck) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

  if (precheck.status !== 'Delivered' && requiresDeliveryOtpForHandoff(precheck)) {
    const withOtp = await backfillOrderDeliveryOtpIfNeeded(precheck);
    if ((withOtp?.deliveryOtp?.attempts || 0) >= 10) {
      throw ApiError.coded(429, 'OTP_ATTEMPTS_EXCEEDED', 'Too many wrong OTP attempts for this order');
    }
    if (!String(otp || '').trim()) {
      throw ApiError.coded(
        400,
        'DELIVERY_OTP_REQUIRED',
        'Ask the customer for the 4-digit delivery OTP from My Orders',
      );
    }
    if (!verifyDeliveryOtpMatch(withOtp?.deliveryOtp?.code, otp)) {
      await Order.updateOne({ _id: precheck._id }, { $inc: { 'deliveryOtp.attempts': 1 } });
      throw ApiError.coded(
        400,
        'INVALID_DELIVERY_OTP',
        'Incorrect delivery OTP. Ask the customer to check My Orders.',
      );
    }
  }

  const order = await runInOrderTxn(async (session) => {
    const doc = await Order.findOne(buildOrderLookup(idOrOrderId)).session(session);
    if (!doc) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (doc.deliveryMethod !== 'home_delivery' && doc.status !== 'Out for Delivery') {
      throw ApiError.badRequest('Pickup orders are completed at the store counter', undefined, 'VALIDATION_FAILED');
    }
    if (doc.status === 'Delivered') {
      return doc;
    }
    if (!['Packed', 'Out for Delivery'].includes(doc.status)) {
      throw ApiError.coded(
        409,
        'INVALID_STATUS_TRANSITION',
        ['Pending', 'Confirmed'].includes(doc.status)
          ? 'Admin must mark this order Packed before delivery'
          : `Cannot mark order Delivered from "${doc.status}"`,
        { from: doc.status, to: 'Delivered' },
      );
    }

    const needsCollection = doc.payment?.method === 'cod' && !doc.payment?.codCollected;
    if (needsCollection && !['cash', 'upi_qr'].includes(paymentMode)) {
      throw ApiError.badRequest('Select Cash or Admin UPI QR payment collection', undefined, 'VALIDATION_FAILED');
    }

    const needsOtp = requiresDeliveryOtpForHandoff(doc);
    if (needsOtp) {
      if (!verifyDeliveryOtpMatch(doc.deliveryOtp?.code, otp)) {
        throw ApiError.coded(
          400,
          'INVALID_DELIVERY_OTP',
          'Incorrect delivery OTP. Ask the customer to check My Orders.',
        );
      }
      doc.deliveryOtp.verifiedAt = new Date();
      doc.deliveryOtp.verifiedBy = actorUser._id;
    }

    if (doc.status === 'Packed') {
      applyOrderTransition(doc, 'Out for Delivery', {
        actorId: actorUser._id,
        actorType: 'delivery',
        note: `Out for delivery (${actorUser.name})`,
      });
    }

    const modeLabel =
      paymentMode === 'upi_qr'
        ? 'Paid via Admin UPI QR'
        : paymentMode === 'cash'
          ? 'Cash collected'
          : needsOtp
            ? 'Paid online · OTP verified'
            : 'Paid online';
    const noteSuffix = collectionNote ? ` · ${collectionNote}` : '';

    const now = new Date();
    applyOrderTransition(doc, 'Delivered', {
      actorId: actorUser._id,
      actorType: 'delivery',
      paymentMode: needsCollection ? paymentMode : null,
      collectionNote,
      note: `Delivered by ${actorUser.name} (${modeLabel}${noteSuffix})`,
      now,
    });
    await doc.save({ session });

    if (needsCollection && paymentMode === 'cash' && doc.deliveryRoute && (doc.payment?.collectedAmountPaise || 0) > 0) {
      const routeDoc = await DeliveryRoute.findById(doc.deliveryRoute).select('deliveryPerson').session(session);
      if (routeDoc?.deliveryPerson) {
        await recordCollectionInTxn({
          order: doc,
          routeId: doc.deliveryRoute,
          driverId: routeDoc.deliveryPerson,
          amountPaise: doc.payment.collectedAmountPaise,
          now,
          actorType: 'delivery',
          actorId: actorUser._id,
          session,
        });
      }
    }
    return doc;
  });

  await syncRouteStopForOrder(order._id, 'delivered').catch(() => {});
  emitDeliveryUpdate(order);
  const settings = await StoreSettings.get();
  return toDeliveryOrderDTO(order.toObject(), settings);
}
