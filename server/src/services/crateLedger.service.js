import mongoose from 'mongoose';
import { CRATE_ACTIONS, CrateLedger } from '../models/CrateLedger.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';
import { WholesaleAccount } from '../models/WholesaleAccount.js';
import { ApiError } from '../utils/ApiError.js';

export function toCrateLedgerDTO(e) {
  const custObj = e.customer && typeof e.customer === 'object' && e.customer.email ? e.customer : null;
  const wsObj = e.wholesaleAccount && typeof e.wholesaleAccount === 'object' && e.wholesaleAccount.businessName ? e.wholesaleAccount : null;
  return {
    id: String(e._id),
    customerId: custObj ? String(custObj._id) : String(e.customer),
    customer: custObj
      ? { id: String(custObj._id), name: custObj.name || '', email: custObj.email || '', phone: custObj.phone || '' }
      : undefined,
    businessName: wsObj?.businessName || '',
    orderId: e.order ? String(e.order) : null,
    orderNumber: e.orderNumber || '',
    productId: e.product ? String(e.product) : null,
    variantId: e.variantId ? String(e.variantId) : null,
    sku: e.sku || '',
    productName: e.productName || '',
    action: e.action,
    suppliedQty: e.suppliedQty || 0,
    returnedQty: e.returnedQty || 0,
    deltaCrates: e.deltaCrates || 0,
    previousBalance: e.previousBalance || 0,
    newBalance: e.newBalance || 0,
    depositCharged: e.depositCharged || 0,
    refundOrCreditAdjustment: e.refundOrCreditAdjustment || 0,
    adjustmentType: e.adjustmentType || 'none',
    note: e.note || '',
    createdAt: e.createdAt ? new Date(e.createdAt).toISOString() : null,
  };
}

async function computeCustomerCrateState(customerId, session = null) {
  const agg = CrateLedger.aggregate([
    { $match: { customer: new mongoose.Types.ObjectId(String(customerId)) } },
    {
      $group: {
        _id: '$customer',
        supplied: { $sum: '$suppliedQty' },
        returned: { $sum: '$returnedQty' },
        balance: { $sum: '$deltaCrates' },
        depositCharged: { $sum: '$depositCharged' },
        refundOrCredit: { $sum: '$refundOrCreditAdjustment' },
      },
    },
  ]);
  if (session) agg.session(session);
  const [row] = await agg;
  return row || { supplied: 0, returned: 0, balance: 0, depositCharged: 0, refundOrCredit: 0 };
}

/**
 * Records an admin crate supply, return, or adjustment movement atomically with audit trail.
 * Optional per product: deposit is only auto-populated when returnablePackagingEnabled is true.
 */
export async function recordCrateMovement(input, adminUser) {
  const {
    customerId,
    orderId = null,
    variantId = null,
    action,
    qty = 0,
    depositCharged,
    refundOrCreditAdjustment = 0,
    adjustmentType = 'none',
    note = '',
    idempotencyKey,
  } = input;

  if (!CRATE_ACTIONS.includes(action)) {
    throw ApiError.badRequest('Invalid crate movement action', undefined, 'VALIDATION_FAILED');
  }
  if (idempotencyKey) {
    const existing = await CrateLedger.findOne({ idempotencyKey }).lean();
    if (existing) return toCrateLedgerDTO(existing);
  }

  const [customer, wsAccount] = await Promise.all([
    User.findById(customerId).select('_id name email phone').lean(),
    WholesaleAccount.findOne({ user: customerId }).select('_id businessName').lean(),
  ]);
  if (!customer) throw ApiError.notFound('Customer not found', 'CUSTOMER_NOT_FOUND');

  let orderDoc = null;
  if (orderId) {
    const lookup = mongoose.Types.ObjectId.isValid(String(orderId)) ? { _id: orderId } : { orderId: String(orderId).trim() };
    orderDoc = await Order.findOne(lookup).select('_id orderId user items').lean();
    if (!orderDoc) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (String(orderDoc.user) !== String(customer._id)) {
      throw ApiError.badRequest('Order does not belong to this customer', undefined, 'VALIDATION_FAILED');
    }
  }

  let productDoc = null;
  let variantDoc = null;
  if (variantId) {
    productDoc = await Product.findOne({ 'variants._id': variantId }).select('_id name variants').lean();
    variantDoc = productDoc?.variants?.find((v) => String(v._id) === String(variantId)) || null;
    if (!variantDoc) throw ApiError.notFound('Product option not found', 'VARIANT_NOT_FOUND');
    if (action === 'supply' && !variantDoc.returnablePackagingEnabled) {
      throw ApiError.coded(
        409,
        'RETURNABLE_PACKAGING_DISABLED',
        'Returnable crate management is not enabled for this product option',
      );
    }
  }

  const session = await mongoose.startSession();
  let createdId;
  try {
    await session.withTransaction(async () => {
      const state = await computeCustomerCrateState(customer._id, session);
      const previousBalance = Math.max(0, state.balance || 0);

      let suppliedQty = 0;
      let returnedQty = 0;
      let deltaCrates = 0;
      if (action === 'supply') {
        if (qty <= 0) throw ApiError.badRequest('Supplied quantity must be positive', undefined, 'VALIDATION_FAILED');
        suppliedQty = qty;
        deltaCrates = qty;
      } else if (action === 'return') {
        if (qty <= 0) throw ApiError.badRequest('Returned quantity must be positive', undefined, 'VALIDATION_FAILED');
        if (qty > previousBalance) {
          throw ApiError.coded(
            409,
            'CRATE_RETURN_EXCEEDS_BALANCE',
            `Customer only has ${previousBalance} pending crate(s) to return`,
            { previousBalance, requested: qty },
          );
        }
        returnedQty = qty;
        deltaCrates = -qty;
      } else {
        if (!String(note || '').trim()) {
          throw ApiError.badRequest('A note is required for crate adjustments', undefined, 'VALIDATION_FAILED');
        }
        deltaCrates = qty;
        if (previousBalance + deltaCrates < 0) {
          throw ApiError.coded(409, 'CRATE_BALANCE_NEGATIVE', 'Crate balance cannot go below 0');
        }
        if (deltaCrates > 0) suppliedQty = deltaCrates;
        if (deltaCrates < 0) returnedQty = Math.abs(deltaCrates);
      }

      const newBalance = previousBalance + deltaCrates;
      const computedDeposit =
        depositCharged !== undefined && depositCharged !== null
          ? depositCharged
          : action === 'supply' && variantDoc?.returnablePackagingEnabled
            ? (variantDoc.crateDeposit || 0) * suppliedQty
            : 0;

      const [created] = await CrateLedger.create(
        [
          {
            customer: customer._id,
            wholesaleAccount: wsAccount?._id || null,
            order: orderDoc?._id || null,
            orderNumber: orderDoc?.orderId || '',
            product: productDoc?._id || null,
            variantId: variantDoc?._id || null,
            sku: variantDoc?.sku || '',
            productName: productDoc?.name || '',
            action,
            suppliedQty,
            returnedQty,
            deltaCrates,
            previousBalance,
            newBalance,
            depositCharged: computedDeposit,
            refundOrCreditAdjustment: refundOrCreditAdjustment || 0,
            adjustmentType,
            note: String(note || '').trim(),
            performedBy: adminUser._id,
            idempotencyKey: idempotencyKey || undefined,
          },
        ],
        { session },
      );
      createdId = created._id;
    });
  } finally {
    await session.endSession();
  }

  const saved = await CrateLedger.findById(createdId)
    .populate('customer', 'name email phone')
    .populate('wholesaleAccount', 'businessName')
    .lean();
  return toCrateLedgerDTO(saved);
}

export async function listCustomerCrateBalances() {
  const rows = await CrateLedger.aggregate([
    {
      $group: {
        _id: '$customer',
        supplied: { $sum: '$suppliedQty' },
        returned: { $sum: '$returnedQty' },
        balance: { $sum: '$deltaCrates' },
        depositCharged: { $sum: '$depositCharged' },
        refundOrCredit: { $sum: '$refundOrCreditAdjustment' },
        lastActivityAt: { $max: '$createdAt' },
      },
    },
    { $sort: { balance: -1, lastActivityAt: -1 } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $lookup: { from: 'wholesaleaccounts', localField: '_id', foreignField: 'user', as: 'ws' } },
    {
      $project: {
        customerId: { $toString: '$_id' },
        customerName: { $ifNull: [{ $first: '$user.name' }, ''] },
        customerEmail: { $ifNull: [{ $first: '$user.email' }, ''] },
        customerPhone: { $ifNull: [{ $first: '$user.phone' }, ''] },
        businessName: { $ifNull: [{ $first: '$ws.businessName' }, ''] },
        supplied: 1,
        returned: 1,
        balance: 1,
        depositCharged: 1,
        refundOrCredit: 1,
        netDepositHeld: { $max: [0, { $subtract: ['$depositCharged', '$refundOrCredit'] }] },
        lastActivityAt: 1,
      },
    },
  ]);
  return {
    items: rows.map((r) => ({
      ...r,
      lastActivityAt: r.lastActivityAt ? new Date(r.lastActivityAt).toISOString() : null,
    })),
    totalPendingCrates: rows.reduce((n, r) => n + Math.max(0, r.balance || 0), 0),
  };
}

export async function listCrateLedger({ customerId, page = 1, limit = 30 } = {}) {
  const filter = customerId ? { customer: new mongoose.Types.ObjectId(String(customerId)) } : {};
  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    CrateLedger.find(filter)
      .populate('customer', 'name email phone')
      .populate('wholesaleAccount', 'businessName')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CrateLedger.countDocuments(filter),
  ]);
  return {
    items: docs.map(toCrateLedgerDTO),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getMyCrateSummary(userId) {
  const [summary, history] = await Promise.all([
    computeCustomerCrateState(userId),
    CrateLedger.find({ customer: userId }).sort({ createdAt: -1 }).limit(30).lean(),
  ]);
  return {
    summary: {
      supplied: summary.supplied || 0,
      returned: summary.returned || 0,
      balance: Math.max(0, summary.balance || 0),
      depositCharged: summary.depositCharged || 0,
      refundOrCredit: summary.refundOrCredit || 0,
      netDepositHeld: Math.max(0, (summary.depositCharged || 0) - (summary.refundOrCredit || 0)),
    },
    history: history.map(toCrateLedgerDTO),
  };
}
