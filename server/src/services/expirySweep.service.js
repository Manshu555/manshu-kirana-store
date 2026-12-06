import { Order } from '../models/Order.js';
import { cancelOrderInTxn, runInOrderTxn } from './order.service.js';

const PENDING_ONLY = new Set(['pending_payment']);
// Online methods whose order is held until paid. A UPI order leaves pending_payment once its UTR is sent.
const EXPIRING_METHODS = ['razorpay', 'upi'];

/**
 * Expires one single pending_payment order lazily when read/interacted with past `expiresAt`.
 * Returns the latest lean order document.
 */
export async function expireOrderIfDue(orderDoc, now = new Date()) {
  if (
    !orderDoc ||
    orderDoc.status !== 'pending_payment' ||
    !EXPIRING_METHODS.includes(orderDoc.payment?.method) ||
    orderDoc.payment?.status === 'paid' ||
    !orderDoc.payment?.expiresAt ||
    new Date(orderDoc.payment.expiresAt) > now
  ) {
    return orderDoc;
  }

  try {
    await runInOrderTxn((session) =>
      cancelOrderInTxn({
        orderFilter: { _id: orderDoc._id, status: 'pending_payment' },
        allowedStatuses: PENDING_ONLY,
        reasonCode: 'payment_timeout',
        reasonNote: 'Online payment window expired',
        actorId: null,
        actorType: 'system',
        stockReason: 'payment_expired',
        session,
      }),
    );
  } catch (err) {
    // Concurrent worker or webhook may have already transitioned it
    if (err?.code !== 'ORDER_NOT_CANCELLABLE' && err?.code !== 'ORDER_NOT_FOUND') throw err;
  }

  return Order.findById(orderDoc._id).lean();
}

/**
 * Sweeps all expired `pending_payment` orders safely and idempotently.
 * Safe under concurrent sweep workers: each order runs inside its own transaction
 * guarded by `status === 'pending_payment'` and idempotent stock/slot release.
 */
export async function sweepExpiredPendingOrders({ now = new Date(), limit = 50 } = {}) {
  const candidates = await Order.find({
    status: 'pending_payment',
    'payment.method': { $in: EXPIRING_METHODS },
    'payment.status': { $ne: 'paid' },
    'payment.expiresAt': { $lte: now },
  })
    .select('_id orderId')
    .limit(limit)
    .lean();

  let expiredCount = 0;
  for (const cand of candidates) {
    try {
      const res = await runInOrderTxn((session) =>
        cancelOrderInTxn({
          orderFilter: { _id: cand._id, status: 'pending_payment' },
          allowedStatuses: PENDING_ONLY,
          reasonCode: 'payment_timeout',
          reasonNote: 'Online payment window expired',
          actorId: null,
          actorType: 'system',
          stockReason: 'payment_expired',
          session,
        }),
      );
      if (!res.alreadyCancelled) expiredCount += 1;
    } catch (err) {
      if (err?.code !== 'ORDER_NOT_CANCELLABLE' && err?.code !== 'ORDER_NOT_FOUND') {
        throw err;
      }
    }
  }

  return { scanned: candidates.length, expired: expiredCount };
}
