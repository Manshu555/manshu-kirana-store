import { CrateLedger } from '../models/CrateLedger.js';
import { Order, SYSTEM_CANCEL_REASONS } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { WholesaleAccount } from '../models/WholesaleAccount.js';
import { zonedDayStart } from './adminStats.service.js';

const PAID_ONLINE = ['paid', 'partially_refunded', 'refunded'];

function buildRangeMatch(range, settings, now = new Date()) {
  if (!range || range === 'all') return {};
  const daysMap = { today: 1, '7d': 7, '30d': 30 };
  const days = daysMap[range] || 30;
  const from = zonedDayStart(settings.timezone || 'Asia/Kolkata', now, days - 1);
  return { createdAt: { $gte: from, $lte: now } };
}

const realOrderFilter = {
  status: { $ne: 'pending_payment' },
  'cancellation.reasonCode': { $nin: SYSTEM_CANCEL_REASONS },
};

export async function getAdminWholesaleOverview({ range = '30d', now = new Date() } = {}) {
  const settings = await StoreSettings.get();
  const inRange = buildRangeMatch(range, settings, now);

  const [wsOrdersSummary, popularBulk, pendingApprovals, pendingCrateAgg] = await Promise.all([
    Order.aggregate([
      { $match: { ...inRange, orderType: 'wholesale', ...realOrderFilter } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: {
            $sum: { $cond: [{ $in: ['$status', ['Pending', 'Confirmed', 'Packed', 'Out for Delivery']] }, 1, 0] },
          },
          completedOrders: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
          cancelledOrders: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
          grossRevenuePaise: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $and: [{ $in: ['$payment.method', ['razorpay', 'upi']] }, { $in: ['$payment.status', PAID_ONLINE] }] },
                    { $and: [{ $eq: ['$payment.method', 'cod'] }, { $eq: ['$status', 'Delivered'] }] },
                  ],
                },
                '$pricing.grandTotal',
                0,
              ],
            },
          },
        },
      },
    ]),
    Order.aggregate([
      { $match: { ...inRange, orderType: 'wholesale', status: { $nin: ['pending_payment', 'Cancelled'] } } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.sku',
          name: { $first: '$items.name' },
          packagingType: { $first: '$items.packagingType' },
          totalQty: { $sum: '$items.qty' },
          revenuePaise: { $sum: '$items.lineTotal' },
        },
      },
      { $sort: { totalQty: -1 } },
      { $limit: 10 },
    ]),
    WholesaleAccount.countDocuments({ status: 'pending' }),
    CrateLedger.aggregate([{ $group: { _id: null, pendingCrates: { $sum: '$deltaCrates' } } }]),
  ]);

  const s = wsOrdersSummary[0] || {
    totalOrders: 0,
    pendingOrders: 0,
    completedOrders: 0,
    cancelledOrders: 0,
    grossRevenuePaise: 0,
  };

  return {
    range,
    totalWholesaleOrders: s.totalOrders,
    pendingOrders: s.pendingOrders,
    completedOrders: s.completedOrders,
    cancelledOrders: s.cancelledOrders,
    wholesaleRevenuePaise: s.grossRevenuePaise,
    pendingAccountApprovals: pendingApprovals,
    pendingCrateReturns: Math.max(0, pendingCrateAgg[0]?.pendingCrates || 0),
    popularBulkProducts: popularBulk.map((p) => ({
      sku: p._id,
      name: p.name,
      packagingType: p.packagingType || 'unit',
      totalQty: p.totalQty,
      revenuePaise: p.revenuePaise,
    })),
  };
}

export async function getAdminWholesaleReports({ range = '30d', now = new Date() } = {}) {
  const settings = await StoreSettings.get();
  const inRange = buildRangeMatch(range, settings, now);
  const validNonCancelled = { ...inRange, status: { $nin: ['pending_payment', 'Cancelled'] } };

  const [retailVsWholesale, productBulkSales, brandSales, customerHistory, crateSummary] = await Promise.all([
    Order.aggregate([
      { $match: { ...inRange, ...realOrderFilter } },
      {
        $group: {
          _id: { $ifNull: ['$orderType', 'retail'] },
          ordersCount: { $sum: 1 },
          deliveredCount: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
          revenuePaise: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $and: [{ $in: ['$payment.method', ['razorpay', 'upi']] }, { $in: ['$payment.status', PAID_ONLINE] }] },
                    { $and: [{ $eq: ['$payment.method', 'cod'] }, { $eq: ['$status', 'Delivered'] }] },
                  ],
                },
                '$pricing.grandTotal',
                0,
              ],
            },
          },
        },
      },
    ]),
    Order.aggregate([
      { $match: { ...validNonCancelled, orderType: 'wholesale' } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.sku',
          name: { $first: '$items.name' },
          packagingType: { $first: '$items.packagingType' },
          totalQty: { $sum: '$items.qty' },
          revenuePaise: { $sum: '$items.lineTotal' },
          crateDepositPaise: { $sum: '$items.crateDepositTotal' },
        },
      },
      { $sort: { revenuePaise: -1 } },
      { $limit: 50 },
    ]),
    Order.aggregate([
      { $match: { ...validNonCancelled, orderType: 'wholesale' } },
      { $unwind: '$items' },
      { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'prod' } },
      {
        $group: {
          _id: { $ifNull: [{ $first: '$prod.brand' }, 'Other'] },
          totalQty: { $sum: '$items.qty' },
          revenuePaise: { $sum: '$items.lineTotal' },
        },
      },
      { $sort: { revenuePaise: -1 } },
      { $limit: 30 },
    ]),
    Order.aggregate([
      { $match: { ...validNonCancelled, orderType: 'wholesale' } },
      {
        $group: {
          _id: '$user',
          businessName: { $first: '$wholesaleSummary.businessName' },
          ordersCount: { $sum: 1 },
          totalSpentPaise: { $sum: '$pricing.grandTotal' },
          lastOrderAt: { $max: '$createdAt' },
        },
      },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
      { $sort: { totalSpentPaise: -1 } },
      { $limit: 50 },
      {
        $project: {
          customerId: { $toString: '$_id' },
          name: { $ifNull: [{ $first: '$u.name' }, ''] },
          phone: { $ifNull: [{ $first: '$u.phone' }, ''] },
          businessName: 1,
          ordersCount: 1,
          totalSpentPaise: 1,
          lastOrderAt: 1,
        },
      },
    ]),
    CrateLedger.aggregate([
      { $match: inRange },
      {
        $group: {
          _id: null,
          totalSupplied: { $sum: '$suppliedQty' },
          totalReturned: { $sum: '$returnedQty' },
          depositCharged: { $sum: '$depositCharged' },
          refundOrCredit: { $sum: '$refundOrCreditAdjustment' },
        },
      },
    ]),
  ]);

  const byMode = Object.fromEntries(retailVsWholesale.map((r) => [r._id, r]));
  const c = crateSummary[0] || { totalSupplied: 0, totalReturned: 0, depositCharged: 0, refundOrCredit: 0 };

  return {
    range,
    retailVsWholesale: {
      retail: {
        ordersCount: byMode.retail?.ordersCount || 0,
        deliveredCount: byMode.retail?.deliveredCount || 0,
        revenuePaise: byMode.retail?.revenuePaise || 0,
      },
      wholesale: {
        ordersCount: byMode.wholesale?.ordersCount || 0,
        deliveredCount: byMode.wholesale?.deliveredCount || 0,
        revenuePaise: byMode.wholesale?.revenuePaise || 0,
      },
    },
    productBulkSales: productBulkSales.map((p) => ({
      sku: p._id,
      name: p.name,
      packagingType: p.packagingType || 'unit',
      totalQty: p.totalQty,
      revenuePaise: p.revenuePaise,
      crateDepositPaise: p.crateDepositPaise || 0,
    })),
    brandSales: brandSales.map((b) => ({
      brand: b._id || 'Other',
      totalQty: b.totalQty,
      revenuePaise: b.revenuePaise,
    })),
    customerHistory: customerHistory.map((h) => ({
      ...h,
      lastOrderAt: h.lastOrderAt ? new Date(h.lastOrderAt).toISOString() : null,
    })),
    crates: {
      totalSupplied: c.totalSupplied,
      totalReturned: c.totalReturned,
      netBalance: Math.max(0, c.totalSupplied - c.totalReturned),
      depositCharged: c.depositCharged,
      refundOrCredit: c.refundOrCredit,
    },
  };
}
