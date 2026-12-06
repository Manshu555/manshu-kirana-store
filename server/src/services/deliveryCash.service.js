import mongoose from 'mongoose';
import { DeliveryPerson } from '../models/DeliveryPerson.js';
import { ADJUSTMENT_DIRECTIONS, DeliveryCashAdjustment } from '../models/DeliveryCashAdjustment.js';
import { DeliveryCashCollection } from '../models/DeliveryCashCollection.js';
import { DeliveryCashSettlement } from '../models/DeliveryCashSettlement.js';
import { FinancialAuditLog } from '../models/FinancialAuditLog.js';
import { SettlementAllocation } from '../models/SettlementAllocation.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { ApiError } from '../utils/ApiError.js';
import { zonedNow } from './storeStatus.service.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Executes fn inside a MongoDB multi-document transaction. */
export async function runCashTxn(fn) {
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

export async function getStoreTimezone() {
  const settings = await StoreSettings.get();
  return settings?.timezone || 'Asia/Kolkata';
}

export function toStoreDateString(date = new Date(), timezone = 'Asia/Kolkata') {
  return zonedNow(timezone, date).date;
}

function assertPositiveInt(value, fieldName = 'amountPaise') {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw ApiError.badRequest(`${fieldName} must be a positive whole-paise integer`, undefined, 'VALIDATION_FAILED');
  }
}

function assertDateString(value, fieldName) {
  if (!DATE_RE.test(String(value || ''))) {
    throw ApiError.badRequest(`${fieldName} must be formatted as YYYY-MM-DD`, undefined, 'VALIDATION_FAILED');
  }
}

function customerFirstNameOf(order) {
  const full = String(order?.shippingAddress?.name || '').trim();
  return full ? full.split(/\s+/)[0].slice(0, 60) : '';
}

function customerAreaOf(order) {
  return String(order?.shippingAddress?.landmark || order?.shippingAddress?.city || '').trim().slice(0, 80);
}

/**
 * Records a single COD cash collection inside an active order-delivery transaction.
 * Strictly skips online/UPI/already-paid/cancelled orders and guarantees idempotent one-per-order creation.
 */
export async function recordCollectionInTxn({
  order,
  routeId = null,
  driverId,
  amountPaise,
  now = new Date(),
  timezone,
  idempotencyKey = undefined,
  actorType = 'delivery',
  actorId = null,
  session,
}) {
  if (!session) throw new Error('recordCollectionInTxn requires a MongoDB session');
  if (!order || order.status === 'Cancelled') return null;
  if (order.payment?.method !== 'cod' || order.payment?.collectionMethod !== 'cash') return null;
  if (!driverId) return null;

  const collected = Number(amountPaise);
  if (!Number.isSafeInteger(collected) || collected <= 0) return null;

  const existingByOrder = await DeliveryCashCollection.findOne({
    orderId: order._id,
    status: { $ne: 'reversed' },
  }).session(session);
  if (existingByOrder) return existingByOrder;

  if (idempotencyKey) {
    const existingByKey = await DeliveryCashCollection.findOne({ idempotencyKey }).session(session);
    if (existingByKey) return existingByKey;
  }

  const tz = timezone || (await getStoreTimezone());
  const collectionDate = toStoreDateString(now, tz);
  const orderTotalPaise = order.pricing?.grandTotal ?? collected;

  const [created] = await DeliveryCashCollection.create(
    [
      {
        orderId: order._id,
        orderNumber: order.orderId,
        routeId: routeId || order.deliveryRoute || null,
        driverId,
        amountPaise: collected,
        orderTotalPaise,
        isPartialCollection: collected < orderTotalPaise,
        settledAmountPaise: 0,
        collectionDate,
        collectedAt: now,
        paymentMethod: 'cash',
        status: 'unsettled',
        idempotencyKey: idempotencyKey || undefined,
        recordedByActorType: actorType,
        customerFirstName: customerFirstNameOf(order),
        customerArea: customerAreaOf(order),
      },
    ],
    { session },
  );

  await FinancialAuditLog.create(
    [
      {
        action: 'collection_recorded',
        actorType,
        actorId: actorId || driverId,
        driverId,
        entityType: 'DeliveryCashCollection',
        entityId: created._id,
        amountPaise: collected,
        reason: collected < orderTotalPaise ? 'Partial COD cash collected on delivery' : 'COD cash collected on delivery',
        metadata: {
          orderId: String(order._id),
          orderNumber: order.orderId,
          orderTotalPaise,
          collectionDate,
          routeId: routeId ? String(routeId) : null,
        },
      },
    ],
    { session },
  );

  return created;
}

/**
 * Computes exact driver cash balances inside an optional MongoDB session.
 * Formula: Outstanding = ValidCollections - ConfirmedSettlements + NetAdjustments.
 */
export async function computeDriverCashSummary(driverId, { session = null, todayDate, timezone } = {}) {
  const tz = timezone || (await getStoreTimezone());
  const today = todayDate || toStoreDateString(new Date(), tz);
  const dId = new mongoose.Types.ObjectId(String(driverId));

  const colQuery = DeliveryCashCollection.find({ driverId: dId, status: { $ne: 'reversed' } })
    .sort({ collectionDate: 1, collectedAt: 1, _id: 1 })
    .lean();
  const setQuery = DeliveryCashSettlement.find({ driverId: dId, status: 'confirmed' })
    .sort({ settlementDate: -1, receivedAt: -1, _id: -1 })
    .lean();
  const adjQuery = DeliveryCashAdjustment.find({ driverId: dId })
    .sort({ adjustmentDate: -1, createdAt: -1, _id: -1 })
    .lean();
  if (session) {
    colQuery.session(session);
    setQuery.session(session);
    adjQuery.session(session);
  }

  const [collections, settlements, adjustments] = await Promise.all([colQuery, setQuery, adjQuery]);

  let totalCollectedPaise = 0;
  let totalSettledOnCollectionsPaise = 0;
  let todayCollectedPaise = 0;
  let todayCodOrdersCount = 0;
  let previousCollectionsPendingPaise = 0;

  for (const c of collections) {
    totalCollectedPaise += c.amountPaise;
    totalSettledOnCollectionsPaise += c.settledAmountPaise || 0;
    const pending = Math.max(0, c.amountPaise - (c.settledAmountPaise || 0));
    if (c.collectionDate === today) {
      todayCollectedPaise += c.amountPaise;
      todayCodOrdersCount += 1;
    } else if (c.collectionDate < today) {
      previousCollectionsPendingPaise += pending;
    }
  }

  let totalDepositedPaise = 0;
  let todayDepositedPaise = 0;
  for (const s of settlements) {
    totalDepositedPaise += s.amountPaise;
    if (s.settlementDate === today) todayDepositedPaise += s.amountPaise;
  }

  let totalAdjustmentsPaise = 0;
  let previousAdjustmentsPaise = 0;
  for (const a of adjustments) {
    totalAdjustmentsPaise += a.deltaPaise;
    if (a.adjustmentDate < today) previousAdjustmentsPaise += a.deltaPaise;
  }

  const outstandingPaise = totalCollectedPaise - totalDepositedPaise + totalAdjustmentsPaise;
  const previousUnsettledPaise = Math.min(
    Math.max(0, outstandingPaise),
    Math.max(0, previousCollectionsPendingPaise + previousAdjustmentsPaise),
  );

  return {
    driverId: String(dId),
    todayDate: today,
    timezone: tz,
    totalOrdersDelivered: collections.length,
    totalCollectedPaise,
    totalDepositedPaise,
    totalSettledOnCollectionsPaise,
    totalAdjustmentsPaise,
    outstandingPaise,
    todayCollectedPaise,
    todayCodOrdersCount,
    todayDepositedPaise,
    previousUnsettledPaise,
    collections,
    settlements,
    adjustments,
  };
}

/**
 * Admin confirms receipt of physical cash from a driver and FIFO-allocates it to unsettled collections.
 */
export async function confirmCashSettlement(
  {
    driverId,
    amountPaise,
    settlementDate = '',
    settlementReference = '',
    notes = '',
    idempotencyKey = undefined,
  },
  adminUser,
  { now = new Date() } = {},
) {
  if (!adminUser || adminUser.role !== 'admin') {
    throw ApiError.forbidden('Only admins can confirm cash settlements');
  }
  if (!mongoose.Types.ObjectId.isValid(String(driverId || ''))) {
    throw ApiError.badRequest('Invalid driver id', undefined, 'VALIDATION_FAILED');
  }
  assertPositiveInt(amountPaise, 'amountPaise');

  const timezone = await getStoreTimezone();
  const effectiveDate = settlementDate ? String(settlementDate).trim() : toStoreDateString(now, timezone);
  assertDateString(effectiveDate, 'settlementDate');

  const cleanRef = String(settlementReference || '').trim().slice(0, 80);
  const cleanNotes = String(notes || '').trim().slice(0, 300);
  const cleanIdem = idempotencyKey ? String(idempotencyKey).trim().slice(0, 140) : undefined;

  if (cleanIdem) {
    const existing = await DeliveryCashSettlement.findOne({ idempotencyKey: cleanIdem }).lean();
    if (existing) {
      if (String(existing.driverId) !== String(driverId)) {
        throw ApiError.coded(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another driver settlement');
      }
      const summary = await computeDriverCashSummary(driverId, { timezone });
      return { settlement: toSettlementDTO(existing), summary, idempotentReplay: true };
    }
  }

  return runCashTxn(async (session) => {
    const driver = await DeliveryPerson.findById(driverId).session(session);
    if (!driver) throw ApiError.notFound('Delivery person not found', 'DELIVERY_PERSON_NOT_FOUND');

    // Optimistic version lock serializes concurrent settlements for the same driver inside transactions.
    const locked = await DeliveryPerson.findOneAndUpdate(
      { _id: driver._id, cashLedgerVersion: driver.cashLedgerVersion || 0 },
      { $inc: { cashLedgerVersion: 1 } },
      { returnDocument: 'after', session },
    );
    if (!locked) {
      throw ApiError.coded(409, 'CONCURRENT_SETTLEMENT_CONFLICT', 'Another settlement happened concurrently. Please retry.');
    }

    const summaryBefore = await computeDriverCashSummary(driver._id, { session, timezone, todayDate: effectiveDate });
    const outstandingBeforePaise = summaryBefore.outstandingPaise;

    if (outstandingBeforePaise <= 0) {
      throw ApiError.coded(409, 'NOTHING_TO_SETTLE', 'This driver has no outstanding cash to settle');
    }
    if (amountPaise > outstandingBeforePaise) {
      throw ApiError.coded(
        409,
        'OVERSETTLEMENT_PREVENTED',
        `Cannot settle ${amountPaise} paise; driver only has ${outstandingBeforePaise} paise outstanding`,
      );
    }

    const settlementId = new mongoose.Types.ObjectId();
    let remainingToAllocate = amountPaise;
    const allocationsToCreate = [];

    for (const col of summaryBefore.collections) {
      if (remainingToAllocate <= 0) break;
      const unpaid = col.amountPaise - (col.settledAmountPaise || 0);
      if (unpaid <= 0) continue;

      const alloc = Math.min(remainingToAllocate, unpaid);
      const nextSettled = (col.settledAmountPaise || 0) + alloc;
      const nextStatus = nextSettled >= col.amountPaise ? 'settled' : 'partially_settled';

      const updatedCol = await DeliveryCashCollection.findOneAndUpdate(
        { _id: col._id, settledAmountPaise: col.settledAmountPaise || 0 },
        { $set: { settledAmountPaise: nextSettled, status: nextStatus } },
        { returnDocument: 'after', session },
      );
      if (!updatedCol) {
        throw ApiError.coded(409, 'CONCURRENT_SETTLEMENT_CONFLICT', 'Collection allocation changed concurrently');
      }

      allocationsToCreate.push({
        settlementId,
        collectionId: col._id,
        driverId: driver._id,
        allocatedAmountPaise: alloc,
      });
      remainingToAllocate -= alloc;
    }

    if (allocationsToCreate.length > 0) {
      await SettlementAllocation.insertMany(allocationsToCreate, { session });
    }

    const allocatedToCollectionsPaise = amountPaise - remainingToAllocate;
    const outstandingAfterPaise = outstandingBeforePaise - amountPaise;

    const [createdSettlement] = await DeliveryCashSettlement.create(
      [
        {
          _id: settlementId,
          driverId: driver._id,
          settlementDate: effectiveDate,
          amountPaise,
          allocatedToCollectionsPaise,
          outstandingBeforePaise,
          outstandingAfterPaise,
          receivedByAdminId: adminUser._id,
          receivedAt: now,
          settlementReference: cleanRef,
          notes: cleanNotes,
          status: 'confirmed',
          idempotencyKey: cleanIdem,
        },
      ],
      { session },
    );

    await FinancialAuditLog.create(
      [
        {
          action: 'settlement_confirmed',
          actorType: 'admin',
          actorId: adminUser._id,
          driverId: driver._id,
          entityType: 'DeliveryCashSettlement',
          entityId: createdSettlement._id,
          amountPaise,
          reason: cleanNotes || cleanRef || 'Cash settlement confirmed by admin',
          metadata: {
            settlementDate: effectiveDate,
            outstandingBeforePaise,
            outstandingAfterPaise,
            allocatedToCollectionsPaise,
            allocationsCount: allocationsToCreate.length,
          },
        },
      ],
      { session },
    );

    const summaryAfter = await computeDriverCashSummary(driver._id, { session, timezone });
    return {
      settlement: toSettlementDTO(createdSettlement.toObject(), { adminName: adminUser.name }),
      allocations: allocationsToCreate.map((a) => ({
        collectionId: String(a.collectionId),
        allocatedAmountPaise: a.allocatedAmountPaise,
      })),
      summary: {
        totalCollectedPaise: summaryAfter.totalCollectedPaise,
        totalDepositedPaise: summaryAfter.totalDepositedPaise,
        totalAdjustmentsPaise: summaryAfter.totalAdjustmentsPaise,
        outstandingPaise: summaryAfter.outstandingPaise,
      },
      idempotentReplay: false,
    };
  });
}

/**
 * Creates an immutable authorized ledger adjustment (never overwrites historical settlements/collections).
 */
export async function createCashAdjustment(
  {
    driverId,
    adjustmentDate = '',
    direction,
    amountPaise,
    reason,
    relatedCollectionId = null,
    relatedSettlementId = null,
    idempotencyKey = undefined,
  },
  adminUser,
  { now = new Date() } = {},
) {
  if (!adminUser || adminUser.role !== 'admin') {
    throw ApiError.forbidden('Only admins can create cash ledger adjustments');
  }
  if (!mongoose.Types.ObjectId.isValid(String(driverId || ''))) {
    throw ApiError.badRequest('Invalid driver id', undefined, 'VALIDATION_FAILED');
  }
  if (!ADJUSTMENT_DIRECTIONS.includes(direction)) {
    throw ApiError.badRequest('direction must be increase or decrease', undefined, 'VALIDATION_FAILED');
  }
  assertPositiveInt(amountPaise, 'amountPaise');

  const cleanReason = String(reason || '').trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw ApiError.badRequest('A reason of at least 3 characters is required for adjustments', undefined, 'VALIDATION_FAILED');
  }

  const timezone = await getStoreTimezone();
  const effectiveDate = adjustmentDate ? String(adjustmentDate).trim() : toStoreDateString(now, timezone);
  assertDateString(effectiveDate, 'adjustmentDate');

  const cleanIdem = idempotencyKey ? String(idempotencyKey).trim().slice(0, 140) : undefined;
  if (cleanIdem) {
    const existing = await DeliveryCashAdjustment.findOne({ idempotencyKey: cleanIdem }).lean();
    if (existing) {
      if (String(existing.driverId) !== String(driverId)) {
        throw ApiError.coded(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another driver adjustment');
      }
      return { adjustment: toAdjustmentDTO(existing), idempotentReplay: true };
    }
  }

  const deltaPaise = direction === 'decrease' ? -amountPaise : amountPaise;

  return runCashTxn(async (session) => {
    const driver = await DeliveryPerson.findById(driverId).session(session);
    if (!driver) throw ApiError.notFound('Delivery person not found', 'DELIVERY_PERSON_NOT_FOUND');

    await DeliveryPerson.findOneAndUpdate(
      { _id: driver._id, cashLedgerVersion: driver.cashLedgerVersion || 0 },
      { $inc: { cashLedgerVersion: 1 } },
      { session },
    );

    if (relatedCollectionId) {
      const col = await DeliveryCashCollection.findOne({
        _id: relatedCollectionId,
        driverId: driver._id,
      }).session(session);
      if (!col) throw ApiError.notFound('Related collection not found for driver', 'COLLECTION_NOT_FOUND');
      if (direction === 'decrease' && amountPaise > col.amountPaise) {
        throw ApiError.badRequest('Adjustment decrease cannot exceed the related collection amount', undefined, 'VALIDATION_FAILED');
      }
    }

    if (relatedSettlementId) {
      const setl = await DeliveryCashSettlement.findOne({
        _id: relatedSettlementId,
        driverId: driver._id,
      }).session(session);
      if (!setl) throw ApiError.notFound('Related settlement not found for driver', 'SETTLEMENT_NOT_FOUND');
    }

    const summaryBefore = await computeDriverCashSummary(driver._id, { session, timezone });
    const nextNetLiability = summaryBefore.totalCollectedPaise + summaryBefore.totalAdjustmentsPaise + deltaPaise;
    if (nextNetLiability < 0) {
      throw ApiError.badRequest(
        'Adjustment cannot reduce total collectible cash below ₹0',
        undefined,
        'VALIDATION_FAILED',
      );
    }

    const [created] = await DeliveryCashAdjustment.create(
      [
        {
          driverId: driver._id,
          adjustmentDate: effectiveDate,
          direction,
          amountPaise,
          deltaPaise,
          reason: cleanReason,
          relatedCollectionId: relatedCollectionId || null,
          relatedSettlementId: relatedSettlementId || null,
          createdByAdminId: adminUser._id,
          idempotencyKey: cleanIdem,
        },
      ],
      { session },
    );

    await FinancialAuditLog.create(
      [
        {
          action: 'adjustment_created',
          actorType: 'admin',
          actorId: adminUser._id,
          driverId: driver._id,
          entityType: 'DeliveryCashAdjustment',
          entityId: created._id,
          amountPaise: deltaPaise,
          reason: cleanReason,
          metadata: {
            adjustmentDate: effectiveDate,
            direction,
            relatedCollectionId: relatedCollectionId ? String(relatedCollectionId) : null,
            relatedSettlementId: relatedSettlementId ? String(relatedSettlementId) : null,
          },
        },
      ],
      { session },
    );

    return {
      adjustment: toAdjustmentDTO(created.toObject(), { adminName: adminUser.name }),
      idempotentReplay: false,
    };
  });
}

// ---------------------------------------------------------------- DTO helpers
function toCollectionDTO(c, { driverName = '' } = {}) {
  return {
    id: String(c._id),
    orderId: String(c.orderId),
    orderNumber: c.orderNumber,
    routeId: c.routeId ? String(c.routeId) : null,
    driverId: String(c.driverId),
    ...(driverName ? { driverName } : {}),
    amountPaise: c.amountPaise,
    orderTotalPaise: c.orderTotalPaise,
    isPartialCollection: Boolean(c.isPartialCollection),
    settledAmountPaise: c.settledAmountPaise || 0,
    pendingAmountPaise: Math.max(0, c.amountPaise - (c.settledAmountPaise || 0)),
    collectionDate: c.collectionDate,
    collectedAt: c.collectedAt ? new Date(c.collectedAt).toISOString() : null,
    paymentMethod: c.paymentMethod,
    status: c.status,
    customerFirstName: c.customerFirstName || '',
    customerArea: c.customerArea || '',
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
  };
}

function toSettlementDTO(s, { driverName = '', adminName = '' } = {}) {
  const adminObj = s.receivedByAdminId && typeof s.receivedByAdminId === 'object' ? s.receivedByAdminId : null;
  return {
    id: String(s._id),
    driverId: String(s.driverId),
    ...(driverName ? { driverName } : {}),
    settlementDate: s.settlementDate,
    amountPaise: s.amountPaise,
    allocatedToCollectionsPaise: s.allocatedToCollectionsPaise,
    outstandingBeforePaise: s.outstandingBeforePaise,
    outstandingAfterPaise: s.outstandingAfterPaise,
    receivedByAdminId: adminObj ? String(adminObj._id) : String(s.receivedByAdminId),
    receivedByName: adminName || adminObj?.name || '',
    receivedAt: s.receivedAt ? new Date(s.receivedAt).toISOString() : null,
    settlementReference: s.settlementReference || '',
    notes: s.notes || '',
    status: s.status,
    createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : null,
  };
}

function toAdjustmentDTO(a, { driverName = '', adminName = '' } = {}) {
  const adminObj = a.createdByAdminId && typeof a.createdByAdminId === 'object' ? a.createdByAdminId : null;
  return {
    id: String(a._id),
    driverId: String(a.driverId),
    ...(driverName ? { driverName } : {}),
    adjustmentDate: a.adjustmentDate,
    direction: a.direction,
    amountPaise: a.amountPaise,
    deltaPaise: a.deltaPaise,
    reason: a.reason,
    relatedCollectionId: a.relatedCollectionId ? String(a.relatedCollectionId) : null,
    relatedSettlementId: a.relatedSettlementId ? String(a.relatedSettlementId) : null,
    createdByAdminId: adminObj ? String(adminObj._id) : String(a.createdByAdminId),
    createdByName: adminName || adminObj?.name || '',
    createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : null,
  };
}

function rowSettlementStatus(collectedPaise, settledAgainstPaise, pendingPaise, depositedOnDatePaise) {
  if (pendingPaise === 0 && (collectedPaise > 0 || depositedOnDatePaise > 0)) return 'settled';
  if ((settledAgainstPaise > 0 || depositedOnDatePaise > 0) && pendingPaise > 0) return 'partial';
  if (pendingPaise > 0) return 'pending';
  return 'settled';
}

// ---------------------------------------------------------------- Reports & Dashboards
export async function getAdminCashOverview({ date = '', from = '', to = '', driverId = '', status = '' } = {}) {
  const timezone = await getStoreTimezone();
  const todayDate = toStoreDateString(new Date(), timezone);

  let effectiveFrom = from ? String(from).trim() : '';
  let effectiveTo = to ? String(to).trim() : '';
  if (date) {
    assertDateString(date, 'date');
    effectiveFrom = date;
    effectiveTo = date;
  }
  if (effectiveFrom) assertDateString(effectiveFrom, 'from');
  if (effectiveTo) assertDateString(effectiveTo, 'to');
  if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
    throw ApiError.badRequest('Start date cannot be after end date', undefined, 'VALIDATION_FAILED');
  }

  let driverObjectId = null;
  if (driverId) {
    if (!mongoose.Types.ObjectId.isValid(String(driverId))) {
      throw ApiError.badRequest('Invalid driver id', undefined, 'VALIDATION_FAILED');
    }
    driverObjectId = new mongoose.Types.ObjectId(String(driverId));
  }

  const colMatch = { status: { $ne: 'reversed' } };
  const setMatch = { status: 'confirmed' };
  const adjMatch = {};
  if (driverObjectId) {
    colMatch.driverId = driverObjectId;
    setMatch.driverId = driverObjectId;
    adjMatch.driverId = driverObjectId;
  }
  if (effectiveFrom || effectiveTo) {
    const range = {};
    if (effectiveFrom) range.$gte = effectiveFrom;
    if (effectiveTo) range.$lte = effectiveTo;
    colMatch.collectionDate = range;
    setMatch.settlementDate = range;
    adjMatch.adjustmentDate = range;
  }

  const allDrivers = await DeliveryPerson.find().sort({ active: -1, name: 1 }).lean();
  const driverMap = new Map(allDrivers.map((d) => [String(d._id), d]));

  const [collections, settlements, adjustments, allTimeColAgg, allTimeSetAgg, allTimeAdjAgg, prevPendingAgg] =
    await Promise.all([
      DeliveryCashCollection.find(colMatch).sort({ collectionDate: -1, collectedAt: -1 }).limit(500).lean(),
      DeliveryCashSettlement.find(setMatch)
        .populate('receivedByAdminId', 'name')
        .sort({ settlementDate: -1, receivedAt: -1 })
        .limit(200)
        .lean(),
      DeliveryCashAdjustment.find(adjMatch)
        .populate('createdByAdminId', 'name')
        .sort({ adjustmentDate: -1, createdAt: -1 })
        .limit(200)
        .lean(),
      // Live all-time balances per driver (unaffected by date filter so outstanding always carries forward).
      DeliveryCashCollection.aggregate([
        { $match: { ...(driverObjectId ? { driverId: driverObjectId } : {}), status: { $ne: 'reversed' } } },
        {
          $group: {
            _id: '$driverId',
            collected: { $sum: '$amountPaise' },
            ordersCount: { $sum: 1 },
            settledOnCols: { $sum: '$settledAmountPaise' },
          },
        },
      ]),
      DeliveryCashSettlement.aggregate([
        { $match: { ...(driverObjectId ? { driverId: driverObjectId } : {}), status: 'confirmed' } },
        { $group: { _id: '$driverId', deposited: { $sum: '$amountPaise' } } },
      ]),
      DeliveryCashAdjustment.aggregate([
        { $match: driverObjectId ? { driverId: driverObjectId } : {} },
        { $group: { _id: '$driverId', adjusted: { $sum: '$deltaPaise' } } },
      ]),
      DeliveryCashCollection.aggregate([
        {
          $match: {
            ...(driverObjectId ? { driverId: driverObjectId } : {}),
            status: { $in: ['unsettled', 'partially_settled'] },
            collectionDate: { $lt: effectiveFrom || todayDate },
          },
        },
        {
          $group: {
            _id: '$driverId',
            pendingPaise: { $sum: { $subtract: ['$amountPaise', '$settledAmountPaise'] } },
            ordersCount: { $sum: 1 },
            oldestDate: { $min: '$collectionDate' },
          },
        },
      ]),
    ]);

  const byDriverTotals = new Map();
  const touchDriver = (id) => {
    const key = String(id);
    if (!byDriverTotals.has(key)) {
      const drv = driverMap.get(key);
      byDriverTotals.set(key, {
        driverId: key,
        driverName: drv?.name || 'Driver',
        driverPhone: drv?.phone || '',
        active: drv ? Boolean(drv.active) : false,
        ordersCount: 0,
        collectedPaise: 0,
        depositedPaise: 0,
        adjustedPaise: 0,
        outstandingPaise: 0,
        previousPendingPaise: 0,
        previousPendingOrdersCount: 0,
        oldestPendingDate: null,
      });
    }
    return byDriverTotals.get(key);
  };

  for (const row of allTimeColAgg) {
    const entry = touchDriver(row._id);
    entry.ordersCount = row.ordersCount || 0;
    entry.collectedPaise = row.collected || 0;
  }
  for (const row of allTimeSetAgg) {
    const entry = touchDriver(row._id);
    entry.depositedPaise = row.deposited || 0;
  }
  for (const row of allTimeAdjAgg) {
    const entry = touchDriver(row._id);
    entry.adjustedPaise = row.adjusted || 0;
  }
  for (const row of prevPendingAgg) {
    const entry = touchDriver(row._id);
    entry.previousPendingPaise = row.pendingPaise || 0;
    entry.previousPendingOrdersCount = row.ordersCount || 0;
    entry.oldestPendingDate = row.oldestDate || null;
  }

  const driverBalances = [];
  let totalOutstandingAllTimePaise = 0;
  let previousPendingTotalPaise = 0;

  for (const entry of byDriverTotals.values()) {
    entry.outstandingPaise = entry.collectedPaise - entry.depositedPaise + entry.adjustedPaise;
    entry.previousPendingPaise = Math.min(Math.max(0, entry.outstandingPaise), Math.max(0, entry.previousPendingPaise));
    totalOutstandingAllTimePaise += entry.outstandingPaise;
    previousPendingTotalPaise += entry.previousPendingPaise;
    driverBalances.push(entry);
  }
  driverBalances.sort((a, b) => b.outstandingPaise - a.outstandingPaise || a.driverName.localeCompare(b.driverName));

  // Build Date x Driver reconciliation rows preserving both collectionDate and settlementDate.
  const rowMap = new Map();
  const touchDateDriverRow = (rowDate, dId) => {
    const key = `${rowDate}|${dId}`;
    if (!rowMap.has(key)) {
      const drv = driverMap.get(String(dId));
      rowMap.set(key, {
        date: rowDate,
        driverId: String(dId),
        driverName: drv?.name || 'Driver',
        driverPhone: drv?.phone || '',
        ordersDelivered: 0,
        cashCollectedPaise: 0,
        cashDepositedPaise: 0,
        allocatedTowardsDatePaise: 0,
        pendingAmountPaise: 0,
        adjustmentsPaise: 0,
        settlementStatus: 'settled',
      });
    }
    return rowMap.get(key);
  };

  let periodCollectedPaise = 0;
  let periodDepositedPaise = 0;
  let periodAdjustedPaise = 0;

  const colCreditMap = new Map();
  for (const a of adjustments) {
    periodAdjustedPaise += a.deltaPaise;
    if (a.relatedCollectionId && a.deltaPaise < 0) {
      const k = String(a.relatedCollectionId);
      colCreditMap.set(k, (colCreditMap.get(k) || 0) + Math.abs(a.deltaPaise));
    }
    const r = touchDateDriverRow(a.adjustmentDate, a.driverId);
    r.adjustmentsPaise += a.deltaPaise;
  }

  for (const c of collections) {
    periodCollectedPaise += c.amountPaise;
    const r = touchDateDriverRow(c.collectionDate, c.driverId);
    r.ordersDelivered += 1;
    r.cashCollectedPaise += c.amountPaise;
    r.allocatedTowardsDatePaise += c.settledAmountPaise || 0;
    const credit = colCreditMap.get(String(c._id)) || 0;
    r.pendingAmountPaise += Math.max(0, c.amountPaise - (c.settledAmountPaise || 0) - credit);
  }
  for (const s of settlements) {
    periodDepositedPaise += s.amountPaise;
    const r = touchDateDriverRow(s.settlementDate, s.driverId);
    r.cashDepositedPaise += s.amountPaise;
  }

  let rows = [...rowMap.values()].map((r) => {
    const drvOut = byDriverTotals.get(r.driverId)?.outstandingPaise ?? 0;
    const effectivePending = drvOut <= 0 ? 0 : Math.min(drvOut, Math.max(0, r.pendingAmountPaise));
    return {
      ...r,
      pendingAmountPaise: effectivePending,
      settlementStatus: rowSettlementStatus(
        r.cashCollectedPaise,
        r.allocatedTowardsDatePaise,
        effectivePending,
        r.cashDepositedPaise,
      ),
    };
  });

  if (status && ['settled', 'partial', 'pending'].includes(status)) {
    rows = rows.filter((r) => r.settlementStatus === status);
  }
  rows.sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : a.driverName.localeCompare(b.driverName)));

  return {
    timezone,
    todayDate,
    filters: { from: effectiveFrom || null, to: effectiveTo || null, driverId: driverId || null, status: status || 'all' },
    summary: {
      periodCollectedPaise,
      periodDepositedPaise,
      periodAdjustedPaise,
      periodPendingOnCollectionsPaise: rows.reduce((n, r) => n + r.pendingAmountPaise, 0),
      totalOutstandingAllTimePaise,
      previousPendingTotalPaise,
      ordersCount: collections.length,
    },
    rows,
    driverBalances,
    pendingPreviousDrivers: driverBalances.filter((d) => d.previousPendingPaise > 0),
    collections: collections.map((c) => toCollectionDTO(c, { driverName: driverMap.get(String(c.driverId))?.name || '' })),
    settlements: settlements.map((s) => toSettlementDTO(s, { driverName: driverMap.get(String(s.driverId))?.name || '' })),
    adjustments: adjustments.map((a) => toAdjustmentDTO(a, { driverName: driverMap.get(String(a.driverId))?.name || '' })),
    drivers: allDrivers.map((d) => ({ id: String(d._id), name: d.name, phone: d.phone || '', active: Boolean(d.active) })),
  };
}

/**
 * Detailed driver cash ledger with chronological running outstanding balance.
 */
export async function getDriverCashLedger(driverId, { from = '', to = '' } = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(driverId || ''))) {
    throw ApiError.badRequest('Invalid driver id', undefined, 'VALIDATION_FAILED');
  }
  const driver = await DeliveryPerson.findById(driverId).lean();
  if (!driver) throw ApiError.notFound('Delivery person not found', 'DELIVERY_PERSON_NOT_FOUND');

  if (from) assertDateString(from, 'from');
  if (to) assertDateString(to, 'to');
  if (from && to && from > to) {
    throw ApiError.badRequest('Start date cannot be after end date', undefined, 'VALIDATION_FAILED');
  }

  const summary = await computeDriverCashSummary(driver._id);
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);

  // Build chronological running balance over all ledger events so every row stays historically exact.
  const chronologicalEvents = [
    ...summary.collections.map((c) => ({
      id: `col:${c._id}`,
      type: 'collection',
      date: c.collectionDate,
      at: new Date(c.collectedAt).toISOString(),
      orderNumber: c.orderNumber,
      deltaPaise: c.amountPaise,
      note: c.isPartialCollection ? `Partial COD cash collected (${c.amountPaise}/${c.orderTotalPaise} paise)` : 'COD cash collected',
    })),
    ...summary.settlements.map((s) => ({
      id: `set:${s._id}`,
      type: 'settlement',
      date: s.settlementDate,
      at: new Date(s.receivedAt).toISOString(),
      reference: s.settlementReference || '',
      deltaPaise: -s.amountPaise,
      note: s.notes || 'Cash deposited to admin',
    })),
    ...summary.adjustments.map((a) => ({
      id: `adj:${a._id}`,
      type: 'adjustment',
      date: a.adjustmentDate,
      at: new Date(a.createdAt).toISOString(),
      deltaPaise: a.deltaPaise,
      note: a.reason,
    })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  let running = 0;
  const ledgerWithBalance = chronologicalEvents.map((ev) => {
    running += ev.deltaPaise;
    return { ...ev, runningOutstandingPaise: running };
  });

  // Daily rollup for this driver
  const dayMap = new Map();
  const touchDay = (d) => {
    if (!dayMap.has(d)) {
      dayMap.set(d, {
        date: d,
        ordersDelivered: 0,
        cashCollectedPaise: 0,
        cashDepositedPaise: 0,
        allocatedTowardsDatePaise: 0,
        pendingAmountPaise: 0,
        adjustmentsPaise: 0,
      });
    }
    return dayMap.get(d);
  };
  const colCreditMap = new Map();
  for (const a of summary.adjustments) {
    if (!inRange(a.adjustmentDate)) continue;
    if (a.relatedCollectionId && a.deltaPaise < 0) {
      const k = String(a.relatedCollectionId);
      colCreditMap.set(k, (colCreditMap.get(k) || 0) + Math.abs(a.deltaPaise));
    }
    touchDay(a.adjustmentDate).adjustmentsPaise += a.deltaPaise;
  }
  for (const c of summary.collections) {
    if (!inRange(c.collectionDate)) continue;
    const row = touchDay(c.collectionDate);
    row.ordersDelivered += 1;
    row.cashCollectedPaise += c.amountPaise;
    row.allocatedTowardsDatePaise += c.settledAmountPaise || 0;
    const credit = colCreditMap.get(String(c._id)) || 0;
    row.pendingAmountPaise += Math.max(0, c.amountPaise - (c.settledAmountPaise || 0) - credit);
  }
  for (const s of summary.settlements) {
    if (!inRange(s.settlementDate)) continue;
    touchDay(s.settlementDate).cashDepositedPaise += s.amountPaise;
  }

  const dailyHistory = [...dayMap.values()]
    .map((r) => {
      const effectivePending = summary.outstandingPaise <= 0 ? 0 : Math.min(summary.outstandingPaise, r.pendingAmountPaise);
      return {
        ...r,
        pendingAmountPaise: effectivePending,
        settlementStatus: rowSettlementStatus(
          r.cashCollectedPaise,
          r.allocatedTowardsDatePaise,
          effectivePending,
          r.cashDepositedPaise,
        ),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const settlementsPopulated = await DeliveryCashSettlement.find({
    driverId: driver._id,
    status: 'confirmed',
    ...(from || to ? { settlementDate: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {}),
  })
    .populate('receivedByAdminId', 'name')
    .sort({ settlementDate: -1, receivedAt: -1 })
    .lean();

  const adjustmentsPopulated = await DeliveryCashAdjustment.find({
    driverId: driver._id,
    ...(from || to ? { adjustmentDate: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {}),
  })
    .populate('createdByAdminId', 'name')
    .sort({ adjustmentDate: -1, createdAt: -1 })
    .lean();

  return {
    driver: {
      id: String(driver._id),
      name: driver.name,
      phone: driver.phone || '',
      active: Boolean(driver.active),
      telegramLinked: Boolean(driver.telegramUserId),
    },
    summary: {
      todayDate: summary.todayDate,
      timezone: summary.timezone,
      totalOrdersDelivered: summary.totalOrdersDelivered,
      totalCollectedPaise: summary.totalCollectedPaise,
      totalDepositedPaise: summary.totalDepositedPaise,
      totalAdjustmentsPaise: summary.totalAdjustmentsPaise,
      outstandingPaise: summary.outstandingPaise,
      previousUnsettledPaise: summary.previousUnsettledPaise,
      todayCollectedPaise: summary.todayCollectedPaise,
      todayCodOrdersCount: summary.todayCodOrdersCount,
    },
    dailyHistory,
    collections: summary.collections
      .filter((c) => inRange(c.collectionDate))
      .reverse()
      .map((c) => toCollectionDTO(c, { driverName: driver.name })),
    settlements: settlementsPopulated.map((s) => toSettlementDTO(s, { driverName: driver.name })),
    adjustments: adjustmentsPopulated.map((a) => toAdjustmentDTO(a, { driverName: driver.name })),
    runningLedger: ledgerWithBalance.filter((ev) => inRange(ev.date)).reverse(),
  };
}

/**
 * Driver-only cash summary strictly scoped to the authenticated DeliveryPerson.
 * Read-only view: omits customer phone numbers, full addresses, and other drivers' records.
 */
export async function getDriverOwnCashSummary(driverId, { now = new Date() } = {}) {
  const timezone = await getStoreTimezone();
  const todayDate = toStoreDateString(now, timezone);
  const summary = await computeDriverCashSummary(driverId, { todayDate, timezone });

  return {
    todayDate: summary.todayDate,
    timezone: summary.timezone,
    todayCollectedPaise: summary.todayCollectedPaise,
    todayCodOrdersCount: summary.todayCodOrdersCount,
    todayDepositedPaise: summary.todayDepositedPaise,
    totalCollectedPaise: summary.totalCollectedPaise,
    totalDepositedPaise: summary.totalDepositedPaise,
    totalAdjustmentsPaise: summary.totalAdjustmentsPaise,
    totalOutstandingPaise: summary.outstandingPaise,
    previousUnsettledPaise: summary.previousUnsettledPaise,
    recentCollections: summary.collections
      .slice(-25)
      .reverse()
      .map((c) => ({
        id: String(c._id),
        orderNumber: c.orderNumber,
        collectionDate: c.collectionDate,
        collectedAt: new Date(c.collectedAt).toISOString(),
        amountPaise: c.amountPaise,
        settledAmountPaise: c.settledAmountPaise || 0,
        status: c.status,
        customerFirstName: c.customerFirstName || '',
        customerArea: c.customerArea || '',
      })),
    recentSettlements: summary.settlements.slice(0, 20).map((s) => ({
      id: String(s._id),
      settlementDate: s.settlementDate,
      amountPaise: s.amountPaise,
      outstandingAfterPaise: s.outstandingAfterPaise,
      settlementReference: s.settlementReference || '',
      notes: s.notes || '',
      receivedAt: new Date(s.receivedAt).toISOString(),
    })),
    recentAdjustments: summary.adjustments.slice(0, 20).map((a) => ({
      id: String(a._id),
      adjustmentDate: a.adjustmentDate,
      direction: a.direction,
      amountPaise: a.amountPaise,
      deltaPaise: a.deltaPaise,
      reason: a.reason,
    })),
  };
}

function csvSafeCell(v) {
  const raw = String(v ?? '');
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function formatInr(paise) {
  return ((Number(paise) || 0) / 100).toFixed(2);
}

/**
 * Builds a UTF-8 BOM CSV reconciliation export safe against spreadsheet formula injection.
 */
export async function exportAdminCashCsv(filters = {}) {
  const data = await getAdminCashOverview(filters);
  const headers = [
    'Date',
    'Driver',
    'Orders Delivered',
    'Cash Collected (INR)',
    'Cash Deposited (INR)',
    'Pending Amount (INR)',
    'Settlement Status',
  ];
  const lines = [
    headers.map(csvSafeCell).join(','),
    ...data.rows.map((r) =>
      [
        r.date,
        r.driverName,
        r.ordersDelivered,
        formatInr(r.cashCollectedPaise),
        formatInr(r.cashDepositedPaise),
        formatInr(r.pendingAmountPaise),
        r.settlementStatus,
      ]
        .map(csvSafeCell)
        .join(','),
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
