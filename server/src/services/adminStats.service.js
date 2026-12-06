import { ORDER_STATUSES, Order, SYSTEM_CANCEL_REASONS } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { User } from '../models/User.js';
import { listLowStock } from './lowStock.service.js';
import { zonedNow } from './storeStatus.service.js';

/**
 * Admin overview numbers (Phase 6.1, ARCHITECTURE.md §6 `GET /admin/stats`). Read-only: nothing here writes.
 * All money is integer paise.
 *
 * Definitions (also shown on the dashboard, admin.json → overview.definitions):
 * - Range: from local midnight in the store timezone ("today", or 7 / 30 days including today) until now,
 *   by order creation time.
 * - Orders placed: orders created in the range, excluding orders still waiting for online payment
 *   (`pending_payment`) and orders cancelled by the system because online payment failed or timed out —
 *   those were never real orders. Cancelled orders (by customer or admin) are included and also counted
 *   separately.
 * - Revenue (gross): grand total of orders created in the range that are
 *     online (Razorpay) with payment status paid, partially_refunded or refunded, or
 *     cash on delivery with status Delivered (cash collected).
 * - Refunded: refunds with status `processed` on those revenue orders.
 * - Net revenue: gross − refunded.
 * - Queue and catalogue counts are current totals, not limited to the range.
 */

export const STATS_RANGES = Object.freeze({ today: 1, '7d': 7, '30d': 30 });
const PAID_ONLINE = ['paid', 'partially_refunded', 'refunded'];

/** Milliseconds the zone is ahead of UTC at `instant` (e.g. +19800000 for Asia/Kolkata). */
function zoneOffsetMs(timezone, instant) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - (instant.getTime() - instant.getMilliseconds());
}

/** UTC instant of local midnight `daysBack` days before `now`'s local date in `timezone`. */
export function zonedDayStart(timezone, now, daysBack = 0) {
  const { date } = zonedNow(timezone, now);
  const [y, m, d] = date.split('-').map(Number);
  const midnightAsUtc = Date.UTC(y, m - 1, d - daysBack);
  let start = midnightAsUtc - zoneOffsetMs(timezone, new Date(midnightAsUtc));
  // One correction step covers zones whose offset differs between the guess and the real midnight.
  start = midnightAsUtc - zoneOffsetMs(timezone, new Date(start));
  return new Date(start);
}

const count = (rows) => rows[0]?.n ?? 0;

export async function getAdminStats({ range = 'today', now = new Date() } = {}) {
  const days = STATS_RANGES[range];
  if (!days) throw new Error(`Unknown stats range: ${range}`);
  const settings = await StoreSettings.get();
  const timezone = settings.timezone || 'Asia/Kolkata';
  const from = zonedDayStart(timezone, now, days - 1);
  const inRange = { createdAt: { $gte: from, $lte: now } };
  const systemPaymentCancel = {
    status: 'Cancelled',
    'cancellation.reasonCode': { $in: SYSTEM_CANCEL_REASONS },
  };

  const [orderFacets] = await Order.aggregate([
    { $match: inRange },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
        paymentNeverCompleted: [{ $match: systemPaymentCancel }, { $count: 'n' }],
        revenue: [
          {
            $match: {
              $or: [
                { 'payment.method': { $in: ['razorpay', 'upi'] }, 'payment.status': { $in: PAID_ONLINE } },
                { 'payment.method': 'cod', status: 'Delivered' },
              ],
            },
          },
          {
            $group: {
              _id: null,
              orderCount: { $sum: 1 },
              grossPaise: { $sum: '$pricing.grandTotal' },
              refundedPaise: {
                $sum: { $cond: [{ $eq: ['$refund.status', 'processed'] }, { $ifNull: ['$refund.amount', 0] }, 0] },
              },
            },
          },
        ],
      },
    },
  ]);

  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  for (const row of orderFacets.byStatus) if (row._id in byStatus) byStatus[row._id] = row.n;
  const paymentNeverCompleted = count(orderFacets.paymentNeverCompleted);
  const totalInRange = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const rev = orderFacets.revenue[0] || { orderCount: 0, grossPaise: 0, refundedPaise: 0 };

  const [queueRows, refundAttention] = await Promise.all([
    Order.aggregate([
      { $match: { status: { $in: ['Pending', 'Confirmed', 'Packed', 'Out for Delivery'] } } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    Order.countDocuments({ 'refund.status': { $in: ['pending', 'failed'] } }),
  ]);
  const queueBy = Object.fromEntries(queueRows.map((r) => [r._id, r.n]));

  const [productFacets] = await Product.aggregate([
    {
      $facet: {
        active: [{ $match: { isActive: true } }, { $count: 'n' }],
        inactive: [{ $match: { isActive: false } }, { $count: 'n' }],
        missingHindi: [{ $match: { $or: [{ nameHi: { $exists: false } }, { nameHi: null }, { nameHi: '' }] } }, { $count: 'n' }],
        missingImage: [
          { $match: { $or: [{ images: { $size: 0 } }, { images: { $exists: false } }, { 'images.0.url': '' }] } },
          { $count: 'n' },
        ],
        outOfStock: [
          { $match: { isActive: true } },
          { $unwind: '$variants' },
          { $match: { 'variants.isActive': true, 'variants.stock': 0 } },
          { $count: 'n' },
        ],
      },
    },
  ]);
  const lowStock = await listLowStock({ limit: 100_000, includeOutOfStock: true });

  const [customersTotal, customersNew] = await Promise.all([
    User.countDocuments({ role: 'customer' }),
    User.countDocuments({ role: 'customer', ...inRange }),
  ]);

  const grossPaise = rev.grossPaise;
  const refundedPaise = Math.min(rev.refundedPaise, grossPaise);
  const cancelledByPeople = byStatus.Cancelled - paymentNeverCompleted;

  return {
    range,
    timezone,
    from: from.toISOString(),
    to: now.toISOString(),
    generatedAt: new Date().toISOString(),
    orders: {
      placed: totalInRange - byStatus.pending_payment - paymentNeverCompleted,
      cancelled: cancelledByPeople,
      awaitingOnlinePayment: byStatus.pending_payment,
      paymentNotCompleted: paymentNeverCompleted,
      byStatus,
    },
    revenue: {
      orderCount: rev.orderCount,
      grossPaise,
      refundedPaise,
      netPaise: grossPaise - refundedPaise,
    },
    queue: {
      toConfirm: queueBy.Pending ?? 0,
      toPack: queueBy.Confirmed ?? 0,
      packed: queueBy.Packed ?? 0,
      outForDelivery: queueBy['Out for Delivery'] ?? 0,
      refundsNeedingAttention: refundAttention,
    },
    products: {
      active: count(productFacets.active),
      inactive: count(productFacets.inactive),
      outOfStockVariants: count(productFacets.outOfStock),
      lowStockVariants: lowStock.length,
      missingHindi: count(productFacets.missingHindi),
      missingImage: count(productFacets.missingImage),
    },
    customers: { total: customersTotal, newInRange: customersNew },
  };
}
