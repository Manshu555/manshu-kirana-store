import mongoose from 'mongoose';
import { Cart } from '../models/Cart.js';
import { Counter } from '../models/Counter.js';
import {
  CUSTOMER_CANCEL_REASONS,
  Order,
} from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { User } from '../models/User.js';
import { resolveUserAddress } from './address.service.js';
import { assertDeliverableLocation } from './serviceability.service.js';
import { resolveDailyBatchForOrder } from './batchSchedule.service.js';
import { reserveStockInTxn, restoreOrderStockInTxn } from './inventory.service.js';
import { computeCart } from './pricing.service.js';
import { bookSlotInTxn, ensureSlotDoc, releaseSlotInTxn, validateSlotSelection } from './slot.service.js';
import { zonedNow } from './storeStatus.service.js';
import { resolveUserWholesalePermission } from './wholesaleAccount.service.js';
import { expireOrderIfDue } from './expirySweep.service.js';
import { backfillOrderDeliveryOtpIfNeeded, toCustomerDeliveryOtpDTO } from './deliveryOtp.service.js';
import { emitToAdmins } from '../realtime/index.js';
import { ApiError } from '../utils/ApiError.js';

export const CUSTOMER_CANCELLABLE_STATUSES = new Set(['pending_payment', 'Pending', 'Confirmed']);

export function toOrderDTO(o) {
  return {
    id: String(o._id),
    orderId: o.orderId,
    user: String(o.user),
    customerLanguage: o.customerLanguage || 'en',
    orderType: o.orderType || 'retail',
    wholesaleSummary: o.wholesaleSummary || null,
    items: (o.items || []).map((i) => ({
      productId: String(i.product),
      variantId: String(i.variantId),
      sku: i.sku,
      name: i.name,
      nameHi: i.nameHi || '',
      variantLabel: i.variantLabel || '',
      image: i.image || '',
      kind: i.kind || 'packaged',
      stockUnit: i.stockUnit,
      qty: i.qty,
      qtyLabel: i.qtyLabel,
      qtyLabelHi: i.qtyLabelHi || '',
      price: i.price,
      mrp: i.mrp,
      lineTotal: i.lineTotal,
      lineMrp: i.lineMrp,
      sellingUnit: i.sellingUnit || '',
      packagingType: i.packagingType || 'unit',
      unitsPerPack: i.unitsPerPack || 1,
      priceMode: i.priceMode || 'retail',
      tierMinQty: i.tierMinQty ?? null,
      crateDepositPerUnit: i.crateDepositPerUnit || 0,
      crateDepositTotal: i.crateDepositTotal || 0,
      stockSourceVariantId: i.stockSourceVariantId ? String(i.stockSourceVariantId) : null,
      rate: i.rate || undefined,
      mrpRate: i.mrpRate || undefined,
    })),
    shippingAddress: o.shippingAddress || null,
    deliveryMethod: o.deliveryMethod,
    pickupDetails: o.pickupDetails || null,
    deliverySlot: o.deliverySlot,
    deliveryBatch: o.deliveryBatch || null,
    pricing: o.pricing,
    coupon: o.coupon || { code: null, discount: 0 },
    payment: {
      method: o.payment?.method,
      status: o.payment?.status,
      razorpayOrderId: o.payment?.razorpayOrderId || null,
      razorpayPaymentId: o.payment?.razorpayPaymentId || null,
      attempts: o.payment?.attempts || [],
      paidAt: o.payment?.paidAt ? new Date(o.payment.paidAt).toISOString() : null,
      expiresAt: o.payment?.expiresAt ? new Date(o.payment.expiresAt).toISOString() : null,
      upi:
        o.payment?.method === 'upi'
          ? {
              verification: o.payment?.upi?.verification || null,
              utr: o.payment?.upi?.utr || null,
              submittedAt: o.payment?.upi?.submittedAt ? new Date(o.payment.upi.submittedAt).toISOString() : null,
              reviewedAt: o.payment?.upi?.reviewedAt ? new Date(o.payment.upi.reviewedAt).toISOString() : null,
              rejectReason: o.payment?.upi?.rejectReason || '',
            }
          : null,
      codCollected: Boolean(o.payment?.codCollected),
      collectedAmountPaise: o.payment?.collectedAmountPaise ?? null,
      collectionMethod: o.payment?.collectionMethod || null,
      collectedAt: o.payment?.collectedAt ? new Date(o.payment.collectedAt).toISOString() : null,
      collectionNote: o.payment?.collectionNote || '',
    },
    status: o.status,
    statusHistory: (o.statusHistory || []).map((h) => ({
      status: h.status,
      at: h.at ? new Date(h.at).toISOString() : null,
      actorType: h.actorType,
      note: h.note || '',
    })),
    cancellation: o.cancellation?.cancelledAt
      ? {
          reasonCode: o.cancellation.reasonCode,
          reasonNote: o.cancellation.reasonNote || '',
          actorType: o.cancellation.actorType,
          cancelledAt: new Date(o.cancellation.cancelledAt).toISOString(),
        }
      : null,
    stockRestoration: {
      status: o.stockRestoration?.status || 'not_required',
      restoredAt: o.stockRestoration?.restoredAt ? new Date(o.stockRestoration.restoredAt).toISOString() : null,
      slotReleased: Boolean(o.stockRestoration?.slotReleased),
    },
    refund: {
      status: o.refund?.status || 'not_applicable',
      amount: o.refund?.amount || 0,
      reference: o.refund?.reference || null,
      mode: o.refund?.mode || null,
      initiatedAt: o.refund?.initiatedAt ? new Date(o.refund.initiatedAt).toISOString() : null,
      processedAt: o.refund?.processedAt ? new Date(o.refund.processedAt).toISOString() : null,
      failureReason: o.refund?.failureReason || '',
      confirmedVia: o.refund?.confirmedVia || null,
    },
    canCancel: CUSTOMER_CANCELLABLE_STATUSES.has(o.status),
    createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : null,
    updatedAt: o.updatedAt ? new Date(o.updatedAt).toISOString() : null,
  };
}

async function ensureCounterDoc(counterId) {
  try {
    await Counter.updateOne({ _id: counterId }, { $setOnInsert: { _id: counterId, seq: 0 } }, { upsert: true });
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

export async function runInOrderTxn(fn) {
  const session = await mongoose.startSession();
  try {
    let out;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
}

function buildOrderFilter(orderIdParam, userId = null) {
  const trimmed = String(orderIdParam || '').trim();
  const filter = mongoose.Types.ObjectId.isValid(trimmed) ? { _id: trimmed } : { orderId: trimmed };
  if (userId) filter.user = userId;
  return filter;
}

/** Direct UPI checkout: on when the shop has saved its UPI ID and not switched it off. */
export function isUpiCheckoutAvailable(settings) {
  return Boolean(settings.upiCheckoutEnabled !== false && String(settings.upiId || '').trim());
}

function isRazorpayAvailable(settings) {
  return Boolean(
    settings.onlinePaymentEnabled &&
      process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET,
  );
}

/**
 * Places a customer order transactionally from the authenticated user's cart.
 * Server computes every price/fee, validates stock + loose rules + slots inside txn,
 * decrements stock atomically, books slot, and enforces idempotency per {user, idempotencyKey}.
 */
export async function createOrder(
  userId,
  {
    deliveryMethod,
    addressId = null,
    slot = null,
    paymentMethod,
    idempotencyKey,
    customerLanguage = 'en',
    orderType = 'retail',
    notes = '',
    now = new Date(),
  },
) {
  // Fast idempotency check
  const existingFast = await Order.findOne({ user: userId, idempotencyKey }).lean();
  if (existingFast) {
    return { order: toOrderDTO(existingFast), idempotentReplay: true };
  }

  const isWholesaleOrder = orderType === 'wholesale';
  const settings = await StoreSettings.get();

  if (paymentMethod === 'cod' && !settings.codEnabled) {
    throw ApiError.coded(400, 'COD_DISABLED', 'Cash on Delivery is disabled for orders');
  }
  if (paymentMethod === 'razorpay' && !isRazorpayAvailable(settings)) {
    throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'Online payment is currently unavailable');
  }
  if (paymentMethod === 'upi' && !isUpiCheckoutAvailable(settings)) {
    throw ApiError.coded(503, 'PAYMENT_UNAVAILABLE', 'UPI payment is currently unavailable');
  }

  const cart = await Cart.findOne({ user: userId }).lean();
  const sourceItems = isWholesaleOrder ? cart?.wholesaleItems : cart?.items;
  if (!cart || !sourceItems?.length) {
    throw ApiError.coded(400, 'CART_EMPTY', 'Your cart is empty');
  }

  let shippingAddress = null;
  let pincode = null;
  if (deliveryMethod === 'home_delivery') {
    if (!addressId) {
      throw ApiError.badRequest('Delivery address is required for home delivery', [], 'VALIDATION_FAILED');
    }
    const addr = await resolveUserAddress(userId, addressId);
    shippingAddress = {
      label: addr.label,
      name: addr.name,
      phone: addr.phone,
      line1: addr.line1,
      line2: addr.line2 || '',
      landmark: addr.landmark || '',
      city: addr.city,
      pincode: addr.pincode,
      deliveryInstructions: addr.deliveryInstructions || '',
    };
    pincode = addr.pincode;
    // Geofence: distance recomputed here from the stored address pin; nothing the browser says is trusted.
    const geo = assertDeliverableLocation(settings, addr.coordinates);
    if (addr.coordinates) shippingAddress.coordinates = addr.coordinates;
    if (geo.active) shippingAddress.distanceKm = geo.distanceKm;
  }

  let wholesalePerm = { allowWholesale: false, account: null };
  if (isWholesaleOrder) {
    const userDoc = await User.findById(userId).lean();
    wholesalePerm = await resolveUserWholesalePermission(userDoc, settings);
  }

  let canonicalSlot;
  let batchSnapshot = null;
  if (isWholesaleOrder) {
    const { batch } = await resolveDailyBatchForOrder({ method: deliveryMethod, pincode, now });
    batchSnapshot = {
      date: batch.date,
      cutoffTime: batch.cutoffTime,
      label: batch.label,
      start: batch.start,
      end: batch.end,
      placedAfterCutoff: batch.placedAfterCutoff,
    };
    canonicalSlot = {
      date: batch.date,
      windowId: 'daily-batch',
      label: batch.label,
      start: batch.start,
      end: batch.end,
      capacity: 0,
    };
  } else {
    canonicalSlot = await validateSlotSelection({
      method: deliveryMethod,
      pincode,
      date: slot.date,
      windowId: slot.windowId,
      now,
    });
  }

  const quoted = await computeCart(sourceItems, {
    deliveryMethod,
    pincode,
    orderMode: isWholesaleOrder ? 'wholesale' : 'retail',
    allowWholesale: wholesalePerm.allowWholesale,
  });
  if (!quoted.items.length) {
    throw ApiError.coded(400, 'CART_EMPTY', 'Your cart is empty');
  }

  if (quoted.summary.hasIssues) {
    const firstIssue = quoted.validation.issues[0];
    const flag = firstIssue?.flags?.[0];
    if (flag?.code === 'INSUFFICIENT_STOCK') {
      throw ApiError.coded(409, 'INSUFFICIENT_STOCK', 'Some items do not have enough stock', {
        ...flag.params,
        name: firstIssue.name,
        nameHi: firstIssue.nameHi || '',
      });
    }
    if (flag?.code === 'UNAVAILABLE') {
      throw ApiError.notFound(`${firstIssue.name || 'Item'} is unavailable`, 'ITEM_UNAVAILABLE');
    }
    throw ApiError.coded(400, flag?.code || 'VALIDATION_FAILED', 'Please review items in your cart', flag?.params);
  }

  if (quoted.summary.belowMinOrder) {
    throw ApiError.coded(400, 'BELOW_MIN_ORDER', `Minimum order is ${settings.minOrderAmount} paise`, {
      min: settings.minOrderAmount,
    });
  }

  if (deliveryMethod === 'home_delivery' && !quoted.summary.pincodeServed) {
    throw ApiError.coded(400, 'PINCODE_NOT_SERVED', `We don't deliver to ${pincode} yet`, { pincode });
  }

  if (
    paymentMethod === 'cod' &&
    settings.codMaxAmount > 0 &&
    quoted.summary.grandTotal > settings.codMaxAmount
  ) {
    throw ApiError.coded(400, 'COD_LIMIT_EXCEEDED', 'Order exceeds maximum Cash on Delivery amount', {
      max: settings.codMaxAmount,
    });
  }

  const { date: istDate } = zonedNow(settings.timezone, now);
  const yymmdd = istDate.replace(/-/g, '').slice(2); // "261205"
  const counterKey = `order-${yymmdd}`;

  if (isWholesaleOrder) {
    await ensureCounterDoc(counterKey);
  } else {
    await Promise.all([
      ensureCounterDoc(counterKey),
      ensureSlotDoc({ date: canonicalSlot.date, windowId: canonicalSlot.windowId, method: deliveryMethod }),
    ]);
  }

  const orderItemsInput = quoted.items.map((item) => ({
    product: new mongoose.Types.ObjectId(item.productId),
    variantId: new mongoose.Types.ObjectId(item.variantId),
    sku: item.sku || String(item.variantId),
    name: item.name,
    nameHi: item.nameHi || '',
    variantLabel: item.label || '',
    image: item.image || '',
    kind: item.kind || 'packaged',
    stockUnit: item.stockUnit,
    qty: item.qty,
    qtyLabel: item.qtyLabel || String(item.qty),
    qtyLabelHi: item.qtyLabelHi || '',
    price: item.price,
    mrp: item.mrp,
    lineTotal: item.lineTotal,
    lineMrp: item.lineMrp,
    sellingUnit: item.sellingUnit || '',
    packagingType: item.packagingType || 'unit',
    unitsPerPack: item.unitsPerPack || 1,
    priceMode: item.priceMode || 'retail',
    tierMinQty: item.tierMinQty ?? null,
    crateDepositPerUnit: item.crateDepositPerUnit || 0,
    crateDepositTotal: item.crateDepositTotal || 0,
    stockSourceVariantId: item.stockSourceVariantId ? new mongoose.Types.ObjectId(item.stockSourceVariantId) : null,
    stockSourceKind: item.stockSourceKind || '',
    stockSourceUnit: item.stockSourceUnit || '',
    rate: item.loose?.rate
      ? {
          pricePaise: item.loose.rate.pricePaise,
          perQty: item.loose.rate.perQty,
          displayUnit: item.loose.displayUnit,
        }
      : undefined,
    mrpRate: item.loose?.mrpRate
      ? {
          pricePaise: item.loose.mrpRate.pricePaise,
          perQty: item.loose.mrpRate.perQty,
        }
      : undefined,
  }));

  // Razorpay and direct UPI both hold the order (stock + slot) as pending_payment until paid or expired.
  const isOnline = paymentMethod === 'razorpay' || paymentMethod === 'upi';
  const timeoutMs = Math.max(5, settings.paymentTimeoutMinutes ?? 30) * 60 * 1000;

  try {
    const createdDoc = await runInOrderTxn(async (session) => {
      const orderObjectId = new mongoose.Types.ObjectId();

      // 1. Reserve inventory atomically inside transaction
      await reserveStockInTxn({
        orderObjectId,
        items: orderItemsInput,
        actorId: userId,
        actorType: 'customer',
        allowWholesale: isWholesaleOrder,
        session,
      });

      // 2. Book delivery/pickup slot for legacy retail flow only
      if (!isWholesaleOrder) {
        await bookSlotInTxn({
          date: canonicalSlot.date,
          windowId: canonicalSlot.windowId,
          method: deliveryMethod,
          capacity: canonicalSlot.capacity,
          session,
        });
      }

      // 3. Allocate unique monotonic daily order number inside transaction
      const ctr = await Counter.findOneAndUpdate(
        { _id: counterKey },
        { $inc: { seq: 1 } },
        { returnDocument: 'after', session },
      );
      const orderId = `MKS-${yymmdd}-${String(ctr.seq).padStart(4, '0')}`;

      const initialStatus = isOnline ? 'pending_payment' : 'Pending';
      const totalPacks = orderItemsInput.reduce((n, x) => n + (x.kind === 'loose' ? 1 : x.qty), 0);
      const wholesaleSummary = isWholesaleOrder
        ? {
            wholesaleAccount: wholesalePerm.account ? new mongoose.Types.ObjectId(wholesalePerm.account.id) : null,
            businessName: wholesalePerm.account?.businessName || '',
            gstin: wholesalePerm.account?.gstin || '',
            notes: String(notes || cart.wholesaleNotes || '').trim(),
            totalPacks,
            crateDepositTotal: quoted.summary.crateDepositTotal || 0,
          }
        : null;

      const [order] = await Order.create(
        [
          {
            _id: orderObjectId,
            orderId,
            user: userId,
            customerLanguage: customerLanguage === 'hi' ? 'hi' : 'en',
            orderType: isWholesaleOrder ? 'wholesale' : 'retail',
            wholesaleSummary,
            items: orderItemsInput,
            shippingAddress,
            deliveryMethod,
            pickupDetails:
              deliveryMethod === 'store_pickup'
                ? {
                    address: settings.pickupAddress || settings.address || '',
                    instructions: settings.pickupInstructions || '',
                    instructionsHi: settings.pickupInstructionsHi || '',
                  }
                : undefined,
            deliverySlot: {
              date: canonicalSlot.date,
              windowId: canonicalSlot.windowId,
              label: canonicalSlot.label,
              start: canonicalSlot.start,
              end: canonicalSlot.end,
            },
            deliveryBatch: batchSnapshot,
            pricing: {
              itemsTotal: quoted.summary.itemsTotal,
              mrpTotal: quoted.summary.mrpTotal,
              couponDiscount: 0,
              crateDepositTotal: quoted.summary.crateDepositTotal || 0,
              deliveryFee: quoted.summary.deliveryFee,
              grandTotal: quoted.summary.grandTotal,
            },
            coupon: { code: null, discount: 0 },
            payment: {
              method: paymentMethod,
              status: 'pending',
              expiresAt: isOnline ? new Date(now.getTime() + timeoutMs) : null,
              codCollected: false,
              ...(paymentMethod === 'upi' ? { upi: { verification: 'awaiting_utr' } } : {}),
            },
            status: initialStatus,
            statusHistory: [
              {
                status: initialStatus,
                at: now,
                by: userId,
                actorType: 'customer',
                note:
                  paymentMethod === 'upi'
                    ? 'Awaiting UPI payment'
                    : isOnline
                      ? 'Awaiting online payment'
                      : 'Order placed (Cash on Delivery)',
              },
            ],
            idempotencyKey,
          },
        ],
        { session },
      );

      // 4. Clear only the checked-out cart inside same transaction
      await Cart.updateOne(
        { user: userId },
        isWholesaleOrder
          ? { $set: { wholesaleItems: [], wholesaleNotes: '' } }
          : { $set: { items: [] }, $inc: { mutationSeq: 1 } },
        { session },
      );

      return order.toObject();
    });

    const dto = toOrderDTO(createdDoc);
    if (dto.status === 'Pending') {
      try {
        emitToAdmins('order:new', {
          id: dto.id,
          orderId: dto.orderId,
          orderType: dto.orderType,
          status: dto.status,
          grandTotal: dto.pricing?.grandTotal || 0,
          deliveryMethod: dto.deliveryMethod,
          createdAt: dto.createdAt,
        });
      } catch {
        // Realtime emission is best-effort
      }
    }
    return { order: dto, idempotentReplay: false };
  } catch (err) {
    // Handle concurrent duplicate-idempotency-key race cleanly: txn rolled back cleanly
    if (err?.code === 11000 && err?.keyPattern?.idempotencyKey) {
      const winner = await Order.findOne({ user: userId, idempotencyKey }).lean();
      if (winner) return { order: toOrderDTO(winner), idempotentReplay: true };
    }
    if (err?.code === 11000 && String(err?.message || '').includes('idempotencyKey')) {
      const winner = await Order.findOne({ user: userId, idempotencyKey }).lean();
      if (winner) return { order: toOrderDTO(winner), idempotentReplay: true };
    }
    throw err;
  }
}

export function toCustomerOrderDTO(o) {
  return {
    ...toOrderDTO(o),
    deliveryOtp: toCustomerDeliveryOtpDTO(o),
  };
}

export async function listCustomerOrders(userId, { page = 1, limit = 20 } = {}) {
  const skip = (page - 1) * limit;
  const [total, rawDocs] = await Promise.all([
    Order.countDocuments({ user: userId }),
    Order.find({ user: userId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);
  const docs = await Promise.all(
    rawDocs.map(async (d) => backfillOrderDeliveryOtpIfNeeded(await expireOrderIfDue(d))),
  );
  return {
    items: docs.map(toCustomerOrderDTO),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getCustomerOrder(userId, orderIdParam) {
  let doc = await Order.findOne(buildOrderFilter(orderIdParam, userId)).lean();
  if (!doc) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }
  doc = await expireOrderIfDue(doc);
  doc = await backfillOrderDeliveryOtpIfNeeded(doc);
  return toCustomerOrderDTO(doc);
}

/**
 * Transactional order cancellation helper shared across customer cancel, expiry sweep, and admin cancel.
 */
export async function cancelOrderInTxn({
  orderFilter,
  allowedStatuses,
  reasonCode,
  reasonNote = '',
  actorId = null,
  actorType = 'customer',
  stockReason = 'order_cancelled',
  session,
}) {
  const order = await Order.findOne(orderFilter).session(session);
  if (!order) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  if (order.status === 'Cancelled') {
    return { order, alreadyCancelled: true };
  }

  if (!allowedStatuses.has(order.status)) {
    throw ApiError.coded(
      409,
      'ORDER_NOT_CANCELLABLE',
      `Order cannot be cancelled while in "${order.status}" status`,
      { status: order.status },
    );
  }

  const restoreRes = await restoreOrderStockInTxn({
    order,
    reason: stockReason,
    actorId,
    actorType,
    session,
  });

  let slotReleased = Boolean(order.stockRestoration?.slotReleased);
  if (!slotReleased && order.deliverySlot?.date && order.deliverySlot?.windowId && order.deliverySlot.windowId !== 'daily-batch') {
    await releaseSlotInTxn({
      date: order.deliverySlot.date,
      windowId: order.deliverySlot.windowId,
      method: order.deliveryMethod,
      session,
    });
    slotReleased = true;
  }

  const now = new Date();
  order.status = 'Cancelled';
  order.cancellation = {
    reasonCode,
    reasonNote: String(reasonNote || '').trim(),
    cancelledBy: actorId,
    actorType,
    cancelledAt: now,
  };
  order.stockRestoration = {
    status: restoreRes.status,
    restoredAt: order.stockRestoration?.restoredAt || now,
    movementIds: restoreRes.movementIds?.length
      ? restoreRes.movementIds
      : order.stockRestoration?.movementIds || [],
    slotReleased,
  };

  if (order.payment?.status === 'paid') {
    if (!order.refund || order.refund.status === 'not_applicable') {
      order.refund = {
        status: 'pending',
        amount: order.pricing.grandTotal,
        reference: null,
        mode: null,
      };
    }
  } else {
    order.refund = {
      status: 'not_applicable',
      amount: 0,
      reference: null,
      mode: null,
    };
  }

  order.statusHistory.push({
    status: 'Cancelled',
    at: now,
    by: actorId,
    actorType,
    note: reasonNote ? `${reasonCode}: ${reasonNote}` : reasonCode,
  });

  await order.save({ session });
  return { order, alreadyCancelled: false };
}

export async function cancelCustomerOrder(userId, orderIdParam, { reasonCode, reasonNote = '' }) {
  if (!CUSTOMER_CANCEL_REASONS.includes(reasonCode)) {
    throw ApiError.badRequest('Invalid cancellation reason', [], 'VALIDATION_FAILED');
  }
  if (reasonCode === 'other' && !String(reasonNote || '').trim()) {
    throw ApiError.badRequest('Please provide a note for cancelling the order', [], 'VALIDATION_FAILED');
  }

  const { order, alreadyCancelled } = await runInOrderTxn((session) =>
    cancelOrderInTxn({
      orderFilter: buildOrderFilter(orderIdParam, userId),
      allowedStatuses: CUSTOMER_CANCELLABLE_STATUSES,
      reasonCode,
      reasonNote,
      actorId: userId,
      actorType: 'customer',
      stockReason: 'order_cancelled',
      session,
    }),
  );

  return { order: toOrderDTO(order.toObject()), alreadyCancelled };
}
