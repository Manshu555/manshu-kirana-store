import { ApiError } from '../utils/ApiError.js';

/**
 * The forward order lifecycle, shared by the admin order screen and delivery routes so both follow
 * exactly the same rules. Cancellation has its own path (cancelOrderInTxn).
 */
export const NEXT_ALLOWED = Object.freeze({
  Pending: new Set(['Confirmed']),
  Confirmed: new Set(['Packed']),
  Packed: new Set(['Out for Delivery']),
  'Out for Delivery': new Set(['Delivered']),
});

export function canTransition(from, to) {
  return Boolean(NEXT_ALLOWED[from]?.has(to));
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw ApiError.coded(409, 'INVALID_STATUS_TRANSITION', `Cannot move order from "${from}" to "${to}"`, { from, to });
  }
}

/**
 * Applies a forward status change to an order document (mongoose doc, not saved here).
 * Delivered + COD marks the cash or UPI QR payment as collected.
 * @param {object} order
 * @param {string} nextStatus
 * @param {{ actorId?: any, actorType: 'admin'|'system'|'delivery', note?: string, deliveryPersonId?: any, paymentMode?: 'cash'|'upi_qr'|null, collectionNote?: string, now?: Date }} actor
 */
export function applyOrderTransition(
  order,
  nextStatus,
  { actorId = null, actorType, note = '', deliveryPersonId = null, paymentMode = null, collectionNote = '', now = new Date() },
) {
  assertTransition(order.status, nextStatus);
  order.status = nextStatus;
  if (nextStatus === 'Delivered') {
    if (order.payment?.method === 'cod') {
      order.payment.codCollected = true;
      order.payment.status = 'paid';
      order.payment.paidAt = order.payment.paidAt || now;
      order.payment.collectionMethod = paymentMode === 'upi_qr' ? 'upi_qr' : 'cash';
      order.payment.collectedAt = order.payment.collectedAt || now;
      order.payment.collectedBy = actorId || order.payment.collectedBy || null;
      if (collectionNote) order.payment.collectionNote = String(collectionNote).trim().slice(0, 120);
    } else if (!order.payment?.collectionMethod) {
      order.payment.collectionMethod = 'online';
    }
  }
  order.statusHistory.push({
    status: nextStatus,
    at: now,
    by: actorId,
    actorType,
    deliveryPerson: deliveryPersonId,
    note: String(note || '').trim() || `Marked ${nextStatus} by ${actorType}`,
  });
  return order;
}
