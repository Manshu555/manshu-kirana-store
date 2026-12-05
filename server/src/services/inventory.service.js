import { isSafeInt } from '@mks/shared/limits';
import { validateQty } from '@mks/shared/looseRules';
import { InventoryMovement } from '../models/InventoryMovement.js';
import { Product } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Single atomic inventory mutation & ledger path shared across orders,
 * cancellations, expiry sweeps and Phase 5 admin adjustments (ARCHITECTURE.md §13).
 */
export async function reserveStockInTxn({ orderObjectId, items, actorId = null, actorType = 'customer', session }) {
  const movements = [];

  for (const item of items) {
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Invalid item quantity');
    }

    const updated = await Product.findOneAndUpdate(
      {
        _id: item.product,
        isActive: true,
        variants: {
          $elemMatch: {
            _id: item.variantId,
            isActive: true,
            stock: { $gte: item.qty },
          },
        },
      },
      {
        $inc: {
          'variants.$.stock': -item.qty,
          soldCount: item.kind === 'loose' ? 1 : item.qty,
        },
      },
      { returnDocument: 'after', session },
    )
      .populate('category', 'isActive')
      .lean();

    if (!updated || !updated.category?.isActive) {
      const current = await Product.findById(item.product).populate('category', 'isActive').session(session).lean();
      const currentVariant = (current?.variants || []).find((v) => String(v._id) === String(item.variantId));
      if (!current || !current.isActive || !current.category?.isActive || !currentVariant || !currentVariant.isActive) {
        throw ApiError.notFound(`${item.name || 'Item'} is no longer available`, 'ITEM_UNAVAILABLE');
      }
      const stockUnit = (currentVariant.kind || 'packaged') === 'loose' ? currentVariant.loose?.baseUnit || 'g' : 'pack';
      throw ApiError.coded(409, 'INSUFFICIENT_STOCK', `Only ${currentVariant.stock} left of ${current.name}`, {
        available: currentVariant.stock,
        unit: stockUnit,
        name: current.name,
        nameHi: current.nameHi || '',
      });
    }

    const matchedVariant = (updated.variants || []).find((v) => String(v._id) === String(item.variantId));
    const expectedKind = item.kind || 'packaged';
    if ((matchedVariant?.kind || 'packaged') !== expectedKind) {
      throw ApiError.coded(409, 'ITEM_UNAVAILABLE', `${updated.name} configuration changed`);
    }

    const ruleErr = validateQty(matchedVariant, item.qty);
    if (ruleErr) {
      throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);
    }

    const newStock = matchedVariant.stock;
    const previousStock = newStock + item.qty;
    const stockUnit = expectedKind === 'loose' ? matchedVariant.loose?.baseUnit || 'g' : 'pack';

    const [mov] = await InventoryMovement.create(
      [
        {
          product: updated._id,
          variantId: matchedVariant._id,
          sku: item.sku || matchedVariant.sku,
          productName: item.name || updated.name,
          variantLabel: item.variantLabel || matchedVariant.label,
          previousStock,
          newStock,
          delta: -item.qty,
          kind: expectedKind,
          stockUnit,
          reason: 'order_placed',
          order: orderObjectId,
          performedBy: actorId,
          actorType,
          referenceKey: `order_placed:${orderObjectId}`,
        },
      ],
      { session },
    );
    movements.push(mov._id);
  }

  return movements;
}

/**
 * Restores snapshot inventory quantities atomically and idempotently on cancellation or expiry (§5.4).
 * Never derives quantities from current catalog config.
 */
export async function restoreOrderStockInTxn({
  order,
  reason = 'order_cancelled',
  actorId = null,
  actorType = 'customer',
  session,
}) {
  if (order.stockRestoration?.status === 'restored') {
    return { alreadyRestored: true, status: 'restored', movementIds: order.stockRestoration.movementIds || [] };
  }

  const refKey = `${reason}:${order._id}`;
  const existing = await InventoryMovement.find({ referenceKey: refKey }).session(session).select('_id').lean();
  if (existing.length > 0) {
    return {
      alreadyRestored: true,
      status: 'restored',
      movementIds: existing.map((m) => m._id),
    };
  }

  const movementIds = [];
  let anyFailed = false;

  for (const item of order.items || []) {
    const product = await Product.findOne({ _id: item.product, 'variants._id': item.variantId }).session(session).lean();
    const variant = (product?.variants || []).find((v) => String(v._id) === String(item.variantId));

    if (!product || !variant || (variant.kind || 'packaged') !== (item.kind || 'packaged')) {
      anyFailed = true;
      continue;
    }

    const updated = await Product.findOneAndUpdate(
      { _id: item.product, 'variants._id': item.variantId },
      { $inc: { 'variants.$.stock': item.qty } },
      { returnDocument: 'after', session },
    ).lean();

    const updatedVariant = (updated?.variants || []).find((v) => String(v._id) === String(item.variantId));
    if (!updatedVariant) {
      anyFailed = true;
      continue;
    }

    const newStock = updatedVariant.stock;
    const previousStock = Math.max(0, newStock - item.qty);

    const [mov] = await InventoryMovement.create(
      [
        {
          product: item.product,
          variantId: item.variantId,
          sku: item.sku,
          productName: item.name,
          variantLabel: item.variantLabel || '',
          previousStock,
          newStock,
          delta: item.qty,
          kind: item.kind || 'packaged',
          stockUnit: item.stockUnit,
          reason,
          order: order._id,
          performedBy: actorId,
          actorType,
          referenceKey: refKey,
        },
      ],
      { session },
    );
    movementIds.push(mov._id);
  }

  const status = anyFailed ? 'failed' : 'restored';
  return { alreadyRestored: false, status, movementIds };
}

/**
 * Shared atomic stock change helper exposed for Phase 5 admin/import operations (§13).
 * Uses compare-and-set when `setTo` is given to guarantee accurate previous/new movement deltas.
 */
export async function change({
  variantId,
  delta,
  setTo,
  reason,
  actorId = null,
  actorType = 'admin',
  orderId = null,
  note = '',
  referenceKey,
  session = null,
}) {
  if (typeof delta === 'number' && !isSafeInt(delta)) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Stock delta must be an integer');
  }
  if (typeof setTo === 'number' && (!isSafeInt(setTo) || setTo < 0)) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Target stock must be a non-negative integer');
  }
  if (delta == null && setTo == null) {
    throw ApiError.badRequest('Either delta or setTo is required', [], 'VALIDATION_FAILED');
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const product = await Product.findOne({ 'variants._id': variantId }).session(session).lean();
    const variant = (product?.variants || []).find((v) => String(v._id) === String(variantId));
    if (!product || !variant) throw ApiError.notFound('Product variant not found', 'PRODUCT_NOT_FOUND');

    const prev = variant.stock;
    const computedDelta = setTo != null ? setTo - prev : delta;
    if (computedDelta === 0) return { product, variant, movement: null };

    const targetFilter = {
      _id: product._id,
      variants: {
        $elemMatch: {
          _id: variant._id,
          stock: setTo != null ? prev : computedDelta < 0 ? { $gte: -computedDelta } : { $gte: 0 },
        },
      },
    };

    const updated = await Product.findOneAndUpdate(
      targetFilter,
      { $inc: { 'variants.$.stock': computedDelta } },
      { returnDocument: 'after', session },
    ).lean();

    if (!updated) {
      if (setTo != null) continue; // compare-and-set retry
      throw ApiError.coded(409, 'INSUFFICIENT_STOCK', `Cannot reduce stock below 0 (available ${prev})`, {
        available: prev,
        unit: (variant.kind || 'packaged') === 'loose' ? variant.loose?.baseUnit || 'g' : 'pack',
      });
    }

    const updatedVar = updated.variants.find((v) => String(v._id) === String(variant._id));
    const kind = updatedVar.kind || 'packaged';
    const stockUnit = kind === 'loose' ? updatedVar.loose?.baseUnit || 'g' : 'pack';

    const [movement] = await InventoryMovement.create(
      [
        {
          product: updated._id,
          variantId: updatedVar._id,
          sku: updatedVar.sku,
          productName: updated.name,
          variantLabel: updatedVar.label || '',
          previousStock: prev,
          newStock: updatedVar.stock,
          delta: computedDelta,
          kind,
          stockUnit,
          reason,
          order: orderId,
          performedBy: actorId,
          actorType,
          ...(referenceKey ? { referenceKey } : {}),
          note,
        },
      ],
      { session: session || undefined },
    );

    return { product: updated, variant: updatedVar, movement };
  }

  throw ApiError.coded(409, 'CONFLICT', 'Concurrent stock modification conflict, please retry');
}
