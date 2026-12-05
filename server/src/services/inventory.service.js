import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { validateQty } from '@mks/shared/looseRules';
import { Product } from '../models/Product.js';
import {
  ACTOR_TYPES,
  InventoryMovement,
  byIdempotencyKey,
  MOVEMENT_REASONS,
  NOTE_REQUIRED,
  ORDER_REASONS,
} from '../models/InventoryMovement.js';
import { ApiError } from '../utils/ApiError.js';
import { stockStatus } from './catalog.service.js';
import { crossedLowThreshold, effectiveThreshold, getThresholdDefaults, stockUnitOf } from './lowStock.service.js';
import { emitStockUpdate, emitToAdmins } from '../realtime/index.js';

/**
 * The single stock-changing code path (ARCHITECTURE.md §5.2, §5.4, §13, §21).
 *
 *   change({ variantId, delta | setTo, reason, actor, ... }, { session })
 *
 * - Atomic: one conditional update per change; `delta < 0` needs `stock >= -delta`,
 *   so stock can never go negative; `setTo` is a compare-and-set on the value read.
 * - Audited: an InventoryMovement with previous/new stock, delta, reason, actor,
 *   source reference and kind/stockUnit snapshots is written in the same transaction.
 * - Ordered: each change increments `variant.stockVersion`; the movement records it
 *   under a unique {variantId, stockVersion} index (exact ledger order, gap detection).
 * - Idempotent: an `idempotencyKey` can be applied once; a retry with the same key and
 *   the same change returns the original movement (`replayed: true`) without touching stock.
 * - Transactional: pass `{ session }` to join the caller's transaction (orders, Phase 4);
 *   without one the service runs its own `withTransaction` (auto-retry on transient errors).
 *   Realtime events are published only after commit: automatically for the service's own
 *   transaction, via `publishInventoryEvents(results)` by callers who own the transaction.
 *
 * Quantities are integers in the variant's stock unit: packs for packaged variants,
 * base units (g / ml / piece) for loose variants.
 */

const CAS_ATTEMPTS = 5;

// ---------- transactions ----------

export const TXN_OPTIONS = Object.freeze({
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
  readPreference: 'primary',
});

/** Runs `fn(session)` inside the given session, or in a new transaction with retries. */
export async function withInventoryTransaction(fn, { session } = {}) {
  if (session) return fn(session);
  const s = await mongoose.startSession();
  try {
    let result;
    await s.withTransaction(async () => {
      result = await fn(s);
    }, TXN_OPTIONS);
    return result;
  } finally {
    await s.endSession();
  }
}

// ---------- validation ----------

function assertInput(input) {
  const { variantId, delta, setTo, reason, actor = {}, note = '', idempotencyKey } = input;
  if (!mongoose.isValidObjectId(variantId)) throw ApiError.badRequest('Invalid variant id', undefined, 'INVALID_ID');
  const hasDelta = delta !== undefined && delta !== null;
  const hasSetTo = setTo !== undefined && setTo !== null;
  if (hasDelta === hasSetTo) throw ApiError.badRequest('Provide exactly one of delta or setTo', undefined, 'STOCK_CHANGE_INVALID');
  if (hasDelta && (!isSafeInt(delta) || delta === 0 || Math.abs(delta) > LIMITS.STOCK_MAX)) {
    throw ApiError.coded(400, 'STOCK_DELTA_INVALID', 'Stock change must be a non-zero whole number in the stock unit', {
      max: LIMITS.STOCK_MAX,
    });
  }
  if (hasSetTo && (!isSafeInt(setTo) || setTo < 0 || setTo > LIMITS.STOCK_MAX)) {
    throw ApiError.coded(400, 'STOCK_VALUE_INVALID', 'Stock must be a whole number between 0 and the maximum', {
      max: LIMITS.STOCK_MAX,
    });
  }
  if (!MOVEMENT_REASONS.includes(reason)) throw ApiError.badRequest('Unknown stock change reason', undefined, 'STOCK_REASON_INVALID');
  if (!ACTOR_TYPES.includes(actor.type)) throw ApiError.badRequest('Unknown actor type', undefined, 'STOCK_ACTOR_INVALID');
  if (actor.type === 'admin' && !mongoose.isValidObjectId(actor.userId)) {
    throw ApiError.badRequest('Admin changes need the admin user id', undefined, 'STOCK_ACTOR_INVALID');
  }
  if (NOTE_REQUIRED.includes(reason) && !String(note).trim()) {
    throw ApiError.coded(400, 'STOCK_NOTE_REQUIRED', 'A note is required for this kind of stock change', { reason });
  }
  if (reason === 'weighing_variance') {
    // §21.4: stock-only admin correction; never tied to an order, never changes what a customer paid.
    if (actor.type !== 'admin') throw ApiError.forbidden('Weighing variance can only be recorded by an admin', 'STOCK_ACTOR_INVALID');
    if (input.orderId) throw ApiError.badRequest('Weighing variance cannot be linked to an order', undefined, 'WEIGHING_VARIANCE_NO_ORDER');
  }
  if (ORDER_REASONS.includes(reason) && !input.orderId && !input.reference) {
    throw ApiError.badRequest('Order stock changes need an order reference', undefined, 'STOCK_ORDER_REQUIRED');
  }
  if (input.orderId && !mongoose.isValidObjectId(input.orderId)) throw ApiError.badRequest('Invalid order id', undefined, 'INVALID_ID');
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 200)) {
    throw ApiError.badRequest('Invalid idempotency key', undefined, 'IDEMPOTENCY_KEY_INVALID');
  }
}

const insufficient = (available, unit) =>
  ApiError.coded(409, 'INSUFFICIENT_STOCK', `Only ${available} ${unit} available`, { available, unit });

// ---------- core ----------

function toResult(movement, variant, { replayed = false, threshold = null, crossedLow = false, productName, defaults } = {}) {
  return {
    replayed,
    movementId: String(movement._id),
    productId: String(movement.product),
    productName: productName ?? movement.productName,
    variantId: String(movement.variantId),
    sku: movement.sku,
    kind: movement.kind,
    stockUnit: movement.stockUnit,
    previousStock: movement.previousStock,
    newStock: movement.newStock,
    delta: movement.delta,
    stockVersion: movement.stockVersion,
    reason: movement.reason,
    status: variant ? stockStatus(variant, defaults?.packs, defaults?.loose) : null,
    threshold,
    crossedLow,
  };
}

async function replayIfKnown(input, session) {
  if (!input.idempotencyKey) return null;
  const existing = await InventoryMovement.findOne(byIdempotencyKey(input.idempotencyKey)).session(session).lean();
  if (!existing) return null;
  const sameTarget = String(existing.variantId) === String(input.variantId);
  const sameChange = input.setTo !== undefined && input.setTo !== null ? existing.newStock === input.setTo : existing.delta === input.delta;
  if (!sameTarget || !sameChange) {
    throw ApiError.coded(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different stock change');
  }
  return toResult(existing, null, { replayed: true });
}

async function applyChange(input, session) {
  const replay = await replayIfKnown(input, session);
  if (replay) return replay;

  const vid = new mongoose.Types.ObjectId(String(input.variantId));
  const product = await Product.findOne({ 'variants._id': vid }).select('name variants').session(session).lean();
  const variant = product?.variants.find((v) => String(v._id) === String(vid));
  if (!variant) throw ApiError.notFound('This product option no longer exists', 'VARIANT_NOT_FOUND');

  // Guard direct admin stock edits on linked packaging options so stock stays single-source-of-truth.
  if (variant.stockSourceVariantId && !ORDER_REASONS.includes(input.reason)) {
    const src = product.variants.find((v) => String(v._id) === String(variant.stockSourceVariantId));
    throw ApiError.coded(
      409,
      'SHARED_STOCK_CONTROLLED',
      `Stock for ${variant.sku} is shared with ${src?.sku || 'its base variant'}. Adjust stock on the base variant instead.`,
      { stockSourceVariantId: String(variant.stockSourceVariantId), sourceSku: src?.sku || '' },
    );
  }

  const kind = variant.kind || 'packaged';
  const stockUnit = stockUnitOf(variant);
  if (input.expect) {
    // Snapshot check (§5.4): a restore uses the order's unit; refuse if the variant changed meaning.
    if ((input.expect.kind && input.expect.kind !== kind) || (input.expect.stockUnit && input.expect.stockUnit !== stockUnit)) {
      throw ApiError.coded(409, 'VARIANT_UNIT_MISMATCH', 'The product option changed since the order was placed', {
        expected: input.expect,
        actual: { kind, stockUnit },
      });
    }
  }
  if (input.reason === 'weighing_variance' && kind !== 'loose') {
    throw ApiError.badRequest('Weighing variance applies to loose products only', undefined, 'WEIGHING_VARIANCE_LOOSE_ONLY');
  }
  if (input.requireActive && !variant.isActive) {
    throw ApiError.coded(409, 'VARIANT_INACTIVE', 'This product option is not available now');
  }

  let updated = null;
  let delta;
  if (input.setTo !== undefined && input.setTo !== null) {
    // Compare-and-set loop (§13): conditional on the value read, so the movement's
    // previousStock is exact. Inside a transaction a concurrent commit surfaces as a
    // WriteConflict, which withTransaction retries from the start.
    let current = variant.stock;
    for (let attempt = 0; attempt < CAS_ATTEMPTS && !updated; attempt += 1) {
      updated = await Product.findOneAndUpdate(
        { _id: product._id, variants: { $elemMatch: { _id: vid, stock: current } } },
        { $set: { 'variants.$.stock': input.setTo }, $inc: { 'variants.$.stockVersion': 1 } },
        { returnDocument: 'after', session, projection: { variants: 1 }, runValidators: false },
      ).lean();
      if (!updated) {
        const fresh = await Product.findOne({ _id: product._id }, { variants: { $elemMatch: { _id: vid } } }).session(session).lean();
        if (!fresh?.variants?.length) throw ApiError.notFound('This product option no longer exists', 'VARIANT_NOT_FOUND');
        current = fresh.variants[0].stock;
      }
    }
    if (!updated) throw ApiError.coded(409, 'STOCK_CHANGED_CONCURRENTLY', 'Stock changed while saving; please try again');
    delta = input.setTo - current;
  } else {
    delta = input.delta;
    const guard = delta < 0 ? { stock: { $gte: -delta } } : { stock: { $lte: LIMITS.STOCK_MAX - delta } };
    const inc = { 'variants.$.stock': delta, 'variants.$.stockVersion': 1 };
    // Popularity counter (§5.2): a loose line counts as one sale, a packaged line as its packs.
    if (input.sale === 'place') inc.soldCount = kind === 'loose' ? 1 : -delta;
    if (input.sale === 'restore') inc.soldCount = kind === 'loose' ? -1 : -delta;
    updated = await Product.findOneAndUpdate(
      { _id: product._id, variants: { $elemMatch: { _id: vid, ...guard, ...(input.requireActive ? { isActive: true } : {}) } } },
      { $inc: inc },
      { returnDocument: 'after', session, projection: { variants: 1 }, runValidators: false },
    ).lean();
    if (!updated) {
      const fresh = await Product.findOne({ _id: product._id }, { variants: { $elemMatch: { _id: vid } } }).session(session).lean();
      const v = fresh?.variants?.[0];
      if (!v) throw ApiError.notFound('This product option no longer exists', 'VARIANT_NOT_FOUND');
      if (input.requireActive && !v.isActive) throw ApiError.coded(409, 'VARIANT_INACTIVE', 'This product option is not available now');
      if (delta < 0) throw insufficient(v.stock, stockUnit);
      throw ApiError.coded(400, 'STOCK_TOO_LARGE', 'Stock would exceed the maximum allowed', { max: LIMITS.STOCK_MAX });
    }
  }

  const after = updated.variants.find((v) => String(v._id) === String(vid));
  const newStock = after.stock;
  const previousStock = newStock - delta;

  const [movement] = await InventoryMovement.create(
    [
      {
        product: product._id,
        variantId: vid,
        sku: variant.sku,
        productName: product.name,
        variantLabel: variant.label || '',
        kind,
        stockUnit,
        previousStock,
        newStock,
        delta,
        stockVersion: after.stockVersion,
        reason: input.reason,
        order: input.orderId ? new mongoose.Types.ObjectId(String(input.orderId)) : undefined,
        importJob: input.importJobId ? new mongoose.Types.ObjectId(String(input.importJobId)) : undefined,
        reference: input.reference || '',
        performedBy: input.actor.type === 'system' ? null : input.actor.userId || null,
        actorType: input.actor.type,
        note: input.note || '',
        idempotencyKey: input.idempotencyKey || undefined,
      },
    ],
    { session },
  );

  const threshold = effectiveThreshold(after, input.thresholdDefaults);
  return toResult(movement.toObject(), after, {
    threshold,
    crossedLow: delta < 0 && crossedLowThreshold(previousStock, newStock, threshold),
    productName: product.name,
    defaults: input.thresholdDefaults,
  });
}

const isDuplicateKey = (e) => e?.code === 11000 || /E11000/.test(e?.message || '');

/**
 * Changes one variant's stock atomically and records the movement.
 * @returns {Promise<object>} result with previous/new stock, movement id, status, crossedLow, replayed
 */
export async function change(input, { session } = {}) {
  assertInput(input);
  const thresholdDefaults = input.thresholdDefaults || (await getThresholdDefaults());
  const withDefaults = { ...input, thresholdDefaults };
  try {
    const result = await withInventoryTransaction((s) => applyChange(withDefaults, s), { session });
    if (!session) publishInventoryEvents([result]);
    return result;
  } catch (e) {
    // Two requests with the same key raced: the loser's insert hit the unique index and its
    // transaction rolled back (no stock change). Return the winner's movement instead.
    if (!session && input.idempotencyKey && isDuplicateKey(e)) {
      const replay = await replayIfKnown(withDefaults, null);
      if (replay) return replay;
    }
    throw e;
  }
}

/** Publishes stock + low-stock events for committed results (skips replays). */
export function publishInventoryEvents(results) {
  for (const r of results.flat().filter(Boolean)) {
    if (r.replayed) continue;
    emitStockUpdate({
      productId: r.productId,
      variantId: r.variantId,
      stock: r.newStock,
      stockUnit: r.stockUnit,
      kind: r.kind,
      status: r.status,
    });
    if (r.crossedLow) {
      emitToAdmins('inventory:low', {
        productId: r.productId,
        variantId: r.variantId,
        productName: r.productName,
        sku: r.sku,
        stock: r.newStock,
        stockUnit: r.stockUnit,
        kind: r.kind,
        threshold: r.threshold,
        status: r.status,
      });
    }
  }
}

// ---------- publishing after commit ----------

/**
 * Socket events must go out only for changes that were committed. Order code runs its transaction with
 * `session.withTransaction()` and ends the session afterwards (order.service `runInOrderTxn`), so results
 * are buffered per session and published when it ends, and only if its final transaction committed.
 * `withTransaction` may retry the callback; each attempt gets a new Transaction object, so results from
 * an aborted attempt are dropped.
 */
const pendingBySession = new WeakMap();

function publishAfterCommit(session, results) {
  if (!session || !results.length) return;
  let entries = pendingBySession.get(session);
  if (!entries) {
    entries = [];
    pendingBySession.set(session, entries);
    session.once('ended', () => {
      pendingBySession.delete(session);
      const txn = session.transaction;
      if (txn?.state !== 'TRANSACTION_COMMITTED') return;
      try {
        publishInventoryEvents(entries.filter((e) => e.txn === txn).map((e) => e.result));
      } catch (err) {
        console.error('[inventory] publishing stock events failed:', err.message);
      }
    });
  }
  for (const result of results) entries.push({ txn: session.transaction, result });
}

// ---------- order line helpers (the Phase 4 integration contract) ----------

/**
 * Reserves (decrements) stock for order lines inside the caller's transaction.
 * lines: [{ variantId, qty, kind?, stockUnit? }] — qty in the variant's stock unit.
 * Throws 409 INSUFFICIENT_STOCK / VARIANT_INACTIVE; the caller's transaction then aborts,
 * so no line of the order keeps its decrement.
 */
export async function reserveOrderLines(lines, { orderId, reference = '', actor = { type: 'customer' }, session }) {
  if (!session) throw new Error('reserveOrderLines must run inside the order transaction (pass { session })');
  const thresholdDefaults = await getThresholdDefaults();
  const results = [];
  for (const [i, line] of lines.entries()) {
    results.push(
      await change(
        {
          variantId: line.variantId,
          delta: -line.qty,
          reason: 'order_placed',
          actor,
          orderId,
          reference,
          requireActive: true,
          expect: line.kind || line.stockUnit ? { kind: line.kind, stockUnit: line.stockUnit } : undefined,
          sale: 'place',
          idempotencyKey: `order:${orderId || reference}:place:${i}`,
          thresholdDefaults,
        },
        { session },
      ),
    );
  }
  return results;
}

/**
 * Restores stock for order lines exactly once (cancellation, payment failure, expiry).
 * Uses the order's snapshot qty + kind + stockUnit, never the product's current config.
 * All restore paths share the key `order:<id>:restore:<line>`, so cancellation and expiry
 * racing each other (or a retried request) restore each line at most once.
 *
 * Lines whose variant was deleted or changed kind/unit are not guessed: they are reported
 * in `failed` so the caller can set `stockRestoration.status = 'failed'` and alert an admin.
 *
 * @returns {{ status: 'restored'|'failed', results: object[], failed: object[], movementIds: string[] }}
 */
export async function restoreOrderLines(lines, { orderId, reference = '', reason = 'order_cancelled', actor = { type: 'system' }, session }) {
  if (!session) throw new Error('restoreOrderLines must run inside the caller transaction (pass { session })');
  if (!['order_cancelled', 'payment_failed', 'payment_expired'].includes(reason)) throw new Error(`Not a restore reason: ${reason}`);
  const thresholdDefaults = await getThresholdDefaults();
  const results = [];
  const failed = [];
  for (const [i, line] of lines.entries()) {
    const unitsPerPack = line.stockSourceVariantId ? Math.max(1, line.unitsPerPack || 1) : 1;
    const targetVariantId = line.stockSourceVariantId || line.variantId;
    const restoreDelta = line.qty * unitsPerPack;
    const expectKind = line.stockSourceKind || line.kind || 'packaged';
    const expectUnit = line.stockSourceUnit || line.stockUnit || 'pack';
    try {
      results.push(
        await change(
          {
            variantId: targetVariantId,
            delta: restoreDelta,
            reason,
            actor,
            orderId,
            reference,
            note: line.stockSourceVariantId
              ? `Restore ${line.qty} × ${line.sku || 'pack'} (${unitsPerPack}/pack)`
              : undefined,
            expect: { kind: expectKind, stockUnit: expectUnit },
            sale: 'restore',
            idempotencyKey: `order:${orderId || reference}:restore:${i}`,
            thresholdDefaults,
          },
          { session },
        ),
      );
    } catch (e) {
      if (e instanceof ApiError && ['VARIANT_NOT_FOUND', 'VARIANT_UNIT_MISMATCH'].includes(e.code)) {
        failed.push({ line: i, variantId: String(line.variantId), code: e.code });
        continue;
      }
      throw e;
    }
  }
  return {
    status: failed.length ? 'failed' : 'restored',
    results,
    failed,
    movementIds: results.map((r) => r.movementId),
  };
}

// ---------- Phase 4 order-service API (names, arguments, results and error codes kept) ----------

const lineStockUnit = (item, variant) => item.stockUnit || stockUnitOf(variant);

/**
 * Reserves stock for a new order inside its transaction (order.service `createOrder`).
 * Keeps Phase 4's checkout contract: 404 ITEM_UNAVAILABLE for an inactive product / category / option,
 * 409 ITEM_UNAVAILABLE when the option changed kind, 400 with the loose-rule code for a bad quantity, and
 * 409 INSUFFICIENT_STOCK `{ available, unit, name, nameHi }`. The stock write goes through `change()`.
 * @returns {Promise<import('mongoose').Types.ObjectId[]>} movement ids, one per line
 */
export async function reserveStockInTxn({ orderObjectId, items, actorId = null, actorType = 'customer', allowWholesale = false, session }) {
  if (!session) throw new Error('reserveStockInTxn must run inside the order transaction (pass { session })');
  const thresholdDefaults = await getThresholdDefaults();
  const results = [];

  for (const [i, item] of items.entries()) {
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Invalid item quantity');
    }
    const product = await Product.findOne({ _id: item.product, 'variants._id': item.variantId })
      .populate('category', 'isActive')
      .session(session)
      .lean();
    const variant = (product?.variants || []).find((v) => String(v._id) === String(item.variantId));
    const unavailable = () => ApiError.notFound(`${item.name || 'Item'} is no longer available`, 'ITEM_UNAVAILABLE');
    if (!product || !product.isActive || !product.category?.isActive || !variant || !variant.isActive) throw unavailable();

    const expectedKind = item.kind || 'packaged';
    const changed = () => ApiError.coded(409, 'ITEM_UNAVAILABLE', `${product.name} configuration changed`);
    if ((variant.kind || 'packaged') !== expectedKind) throw changed();

    const ruleErr = validateQty(variant, item.qty, { allowWholesale: Boolean(allowWholesale) });
    if (ruleErr) throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);

    // Resolve shared underlying stock variant when configured by admin (Requirement §10)
    const isLinked = Boolean(variant.stockSourceVariantId);
    const unitsPerPack = isLinked ? Math.max(1, variant.unitsPerPack || 1) : 1;
    const targetVariant = isLinked
      ? (product.variants || []).find((v) => String(v._id) === String(variant.stockSourceVariantId))
      : variant;
    if (isLinked && (!targetVariant || !targetVariant.isActive)) throw unavailable();

    const deductQty = item.qty * unitsPerPack;
    const targetKind = targetVariant.kind || 'packaged';
    const targetStockUnit = stockUnitOf(targetVariant);

    try {
      results.push(
        await change(
          {
            variantId: targetVariant._id,
            delta: -deductQty,
            reason: 'order_placed',
            actor: { type: actorType, userId: actorId || undefined },
            orderId: orderObjectId,
            requireActive: true,
            note: isLinked ? `Sold ${item.qty} × ${variant.sku} (${unitsPerPack} ${targetStockUnit}/pack)` : undefined,
            expect: isLinked
              ? { kind: targetKind, stockUnit: targetStockUnit }
              : { kind: expectedKind, stockUnit: lineStockUnit(item, variant) },
            sale: 'place',
            idempotencyKey: `order:${orderObjectId}:place:${i}`,
            thresholdDefaults,
          },
          { session },
        ),
      );
    } catch (err) {
      if (err?.code === 'INSUFFICIENT_STOCK') {
        const rawAvailable = err.params?.available ?? targetVariant.stock;
        const available = isLinked ? Math.floor(Math.max(0, rawAvailable) / unitsPerPack) : rawAvailable;
        throw ApiError.coded(409, 'INSUFFICIENT_STOCK', `Only ${available} left of ${product.name}`, {
          available,
          unit: isLinked ? 'pack' : (err.params?.unit ?? stockUnitOf(variant)),
          name: product.name,
          nameHi: product.nameHi || '',
        });
      }
      if (err?.code === 'VARIANT_NOT_FOUND' || err?.code === 'VARIANT_INACTIVE') throw unavailable();
      if (err?.code === 'VARIANT_UNIT_MISMATCH') throw changed();
      throw err;
    }
  }

  publishAfterCommit(session, results);
  return results.map((r) => r.movementId);
}

/**
 * Restores an order's stock from its snapshot lines on cancellation, payment failure or expiry
 * (order.service `cancelOrderInTxn`). Every restore path shares the key `order:<id>:restore:<line>`,
 * so each line is restored at most once whichever path (or retry) gets there first. Lines whose option
 * was deleted or changed kind / unit are not guessed: `status` is then 'failed'.
 * @returns {Promise<{ alreadyRestored: boolean, status: 'restored'|'failed', movementIds: object[] }>}
 */
export async function restoreOrderStockInTxn({ order, reason = 'order_cancelled', actorId = null, actorType = 'customer', session }) {
  if (order.stockRestoration?.status === 'restored') {
    return { alreadyRestored: true, status: 'restored', movementIds: order.stockRestoration.movementIds || [] };
  }
  const res = await restoreOrderLines(
    (order.items || []).map((it) => ({
      variantId: it.variantId,
      sku: it.sku,
      qty: it.qty,
      kind: it.kind || 'packaged',
      stockUnit: it.stockUnit,
      stockSourceVariantId: it.stockSourceVariantId || null,
      stockSourceKind: it.stockSourceKind || '',
      stockSourceUnit: it.stockSourceUnit || '',
      unitsPerPack: it.unitsPerPack || 1,
    })),
    {
      orderId: order._id,
      reference: order.orderId || '',
      reason,
      actor: { type: actorType, userId: actorId || undefined },
      session,
    },
  );
  publishAfterCommit(session, res.results);
  return {
    alreadyRestored: res.results.length > 0 && res.results.every((r) => r.replayed),
    status: res.status,
    movementIds: res.movementIds,
  };
}

// ---------- reconciliation ----------

/**
 * Checks one variant's ledger: versions contiguous, each movement starts where the
 * previous ended, Σdelta == current − baseline, and the last movement equals current stock.
 * The baseline is the first movement's previousStock (seeded stock has no movement).
 */
export async function reconcileVariant(variantId) {
  const vid = new mongoose.Types.ObjectId(String(variantId));
  const product = await Product.findOne({ 'variants._id': vid }, { variants: { $elemMatch: { _id: vid } } }).lean();
  const variant = product?.variants?.[0];
  if (!variant) return { variantId: String(vid), ok: false, issues: ['VARIANT_NOT_FOUND'] };
  const movements = await InventoryMovement.find({ variantId: vid }).sort({ stockVersion: 1 }).lean();
  const issues = [];
  let sumDelta = 0;
  for (const [i, m] of movements.entries()) {
    sumDelta += m.delta;
    if (m.previousStock + m.delta !== m.newStock) issues.push(`ARITHMETIC@v${m.stockVersion}`);
    if (i > 0) {
      const prev = movements[i - 1];
      if (m.stockVersion !== prev.stockVersion + 1) issues.push(`VERSION_GAP@v${prev.stockVersion}->v${m.stockVersion}`);
      if (m.previousStock !== prev.newStock) issues.push(`CHAIN_BREAK@v${m.stockVersion}`);
    }
    if (m.newStock < 0) issues.push(`NEGATIVE@v${m.stockVersion}`);
  }
  const baseline = movements.length ? movements[0].previousStock : variant.stock;
  if (movements.length) {
    if (baseline + sumDelta !== variant.stock) issues.push('SUM_MISMATCH');
    if (movements.at(-1).newStock !== variant.stock) issues.push('LAST_MOVEMENT_MISMATCH');
    if (movements.at(-1).stockVersion !== (variant.stockVersion ?? 0)) issues.push('VERSION_MISMATCH');
  }
  return {
    variantId: String(vid),
    sku: variant.sku,
    ok: issues.length === 0,
    currentStock: variant.stock,
    baseline,
    sumDelta,
    movements: movements.length,
    issues,
  };
}

/** Reconciles every variant that has movements. */
export async function reconcileAll() {
  const ids = await InventoryMovement.distinct('variantId');
  const reports = [];
  for (const id of ids) reports.push(await reconcileVariant(id));
  return { ok: reports.every((r) => r.ok), checked: reports.length, problems: reports.filter((r) => !r.ok) };
}
