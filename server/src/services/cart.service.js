import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { PriceError, computeLineBreakdown, linePrice } from '@mks/shared/pricing';
import { validateQty } from '@mks/shared/looseRules';
import { Cart, MERGE_HISTORY_MAX, MERGE_UNDO_WINDOW_MS } from '../models/Cart.js';
import { Product } from '../models/Product.js';
import { effectiveVariantStock } from './catalog.service.js';
import { computeCart } from './pricing.service.js';
import { resolveUserWholesalePermission } from './wholesaleAccount.service.js';
import { ApiError } from '../utils/ApiError.js';

async function loadActiveVariant(variantId, session) {
  const product = await Product.findOne({ isActive: true, 'variants._id': variantId })
    .populate('category', 'isActive')
    .session(session)
    .lean();
  if (!product || !product.category?.isActive) {
    throw ApiError.notFound('Product not found or unavailable', 'PRODUCT_NOT_FOUND');
  }
  const variant = (product.variants || []).find((v) => String(v._id) === String(variantId));
  if (!variant || !variant.isActive) {
    throw ApiError.notFound('Variant not found or unavailable', 'PRODUCT_NOT_FOUND');
  }
  return { product, variant };
}

function validateLineAgainstVariant(variant, qty) {
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }
  const ruleErr = validateQty(variant, qty);
  if (ruleErr) {
    throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);
  }
  try {
    linePrice(variant, qty);
  } catch (e) {
    if (e instanceof PriceError) {
      throw ApiError.coded(400, e.code, 'Quantity or price is out of range', e.params);
    }
    throw e;
  }
  const stockUnit = (variant.kind || 'packaged') === 'loose' ? variant.loose?.baseUnit || 'g' : 'pack';
  if (variant.stock < qty) {
    throw ApiError.coded(409, 'INSUFFICIENT_STOCK', `Only ${variant.stock} left`, {
      available: variant.stock,
      unit: stockUnit,
    });
  }
}

async function ensureCartExists(userId) {
  try {
    await Cart.updateOne(
      { user: userId },
      { $setOnInsert: { user: userId, items: [], mutationSeq: 0, mergeHistory: [] } },
      { upsert: true },
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

async function runInTxn(fn) {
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

export async function getCart(userId, opts = {}) {
  const cart = await Cart.findOne({ user: userId }).lean();
  return computeCart(cart?.items || [], opts);
}

/**
 * Adds an item to the user's cart (or increments packaged qty / sets loose qty)
 * atomically inside a transaction so concurrent requests cannot create duplicate lines or oversell.
 */
export async function addCartItem(userId, { variantId, qty }) {
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }

  await ensureCartExists(userId);
  const savedItems = await runInTxn(async (session) => {
    const { product, variant } = await loadActiveVariant(variantId, session);
    const cart = await Cart.findOne({ user: userId }).session(session);

    const existing = cart.items.find((i) => String(i.variantId) === String(variantId));
    const isLoose = (variant.kind || 'packaged') === 'loose';
    const nextQty = isLoose ? qty : (existing ? existing.qty : 0) + qty;

    validateLineAgainstVariant(variant, nextQty);

    if (existing) {
      existing.product = product._id;
      existing.qty = nextQty;
    } else {
      if (cart.items.length >= LIMITS.LINES_MAX) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} items`);
      }
      cart.items.push({ product: product._id, variantId: variant._id, qty: nextQty });
    }

    cart.mutationSeq = (cart.mutationSeq || 0) + 1;
    await cart.save({ session });
    return cart.items.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty }));
  });

  return computeCart(savedItems);
}

/** Sets exact quantity for one variant line (upserts cleanly with zero duplicates). */
export async function setCartItemQty(userId, { variantId, qty }) {
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }

  await ensureCartExists(userId);
  const savedItems = await runInTxn(async (session) => {
    const { product, variant } = await loadActiveVariant(variantId, session);
    validateLineAgainstVariant(variant, qty);

    const cart = await Cart.findOne({ user: userId }).session(session);
    const existing = cart.items.find((i) => String(i.variantId) === String(variantId));
    if (existing) {
      existing.product = product._id;
      existing.qty = qty;
    } else {
      if (cart.items.length >= LIMITS.LINES_MAX) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} items`);
      }
      cart.items.push({ product: product._id, variantId: variant._id, qty });
    }

    cart.mutationSeq = (cart.mutationSeq || 0) + 1;
    await cart.save({ session });
    return cart.items.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty }));
  });

  return computeCart(savedItems);
}

/** Replaces the entire cart atomically after validating all items and rejecting duplicates. */
export async function replaceCart(userId, rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length > LIMITS.LINES_MAX) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} items`);
  }
  const seen = new Set();
  for (const item of rawItems) {
    const vid = String(item.variantId);
    if (seen.has(vid)) {
      throw ApiError.coded(400, 'DUPLICATE_CART_LINE', 'Duplicate variant lines are not allowed');
    }
    seen.add(vid);
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
    }
  }

  await ensureCartExists(userId);
  const savedItems = await runInTxn(async (session) => {
    const nextItems = [];
    for (const item of rawItems) {
      const { product, variant } = await loadActiveVariant(item.variantId, session);
      validateLineAgainstVariant(variant, item.qty);
      nextItems.push({ product: product._id, variantId: variant._id, qty: item.qty });
    }
    const cart = await Cart.findOneAndUpdate(
      { user: userId },
      { $set: { items: nextItems }, $inc: { mutationSeq: 1 } },
      { upsert: true, returnDocument: 'after', runValidators: true, session },
    ).lean();
    return cart.items;
  });

  return computeCart(savedItems);
}

export async function removeCartItem(userId, variantId) {
  const cart = await Cart.findOneAndUpdate(
    { user: userId },
    { $pull: { items: { variantId } }, $inc: { mutationSeq: 1 } },
    { returnDocument: 'after' },
  ).lean();
  return computeCart(cart?.items || []);
}

export async function clearUserCart(userId) {
  await Cart.findOneAndUpdate(
    { user: userId },
    { $set: { items: [] }, $inc: { mutationSeq: 1 } },
    { returnDocument: 'after' },
  );
  return computeCart([]);
}

function buildItemMeta(found, vid) {
  const isLoose = (found.variant.kind || 'packaged') === 'loose' && found.variant.loose;
  return {
    variantId: vid,
    productId: String(found.product._id),
    name: found.product.name,
    nameHi: found.product.nameHi || '',
    kind: isLoose ? 'loose' : 'packaged',
    label: found.variant.label,
    baseUnit: isLoose ? found.variant.loose.baseUnit : null,
    loose: isLoose ? found.variant.loose : null,
  };
}

/**
 * Idempotent additive merge of a guest cart into the user's persistent server cart (§5.6).
 * Preserves unavailable / insufficient-stock items, caps sum overflow with explicit adjustment
 * records, and stores a 15-minute snapshot keyed by mergeId for guarded undo/revert.
 */
export async function mergeGuestCart(
  userId,
  { mergeId, items: rawGuestItems = [], deliveryMethod = 'home_delivery', pincode = null },
) {
  const guestList = Array.isArray(rawGuestItems) ? rawGuestItems : [];
  if (guestList.length > LIMITS.LINES_MAX) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} items`);
  }

  const seenGuest = new Set();
  for (const item of guestList) {
    const vid = String(item.variantId);
    if (seenGuest.has(vid)) {
      throw ApiError.coded(400, 'DUPLICATE_CART_LINE', 'Duplicate variant lines are not allowed');
    }
    seenGuest.add(vid);
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
    }
  }

  await ensureCartExists(userId);
  const txnOut = await runInTxn(async (session) => {
    const cart = await Cart.findOne({ user: userId }).session(session);
    const existingMerge = (cart.mergeHistory || []).find((m) => m.mergeId === mergeId);

    if (existingMerge) {
      const expiresMs = new Date(existingMerge.expiresAt).getTime();
      const canUndo =
        !existingMerge.revertedAt &&
        existingMerge.hasChanges &&
        (cart.mutationSeq || 0) === existingMerge.postMergeSeq &&
        Date.now() <= expiresMs;
      return {
        mergeId,
        idempotentReplay: true,
        hasChanges: existingMerge.hasChanges,
        savedCount: existingMerge.savedCount,
        canUndo,
        undoExpiresAt: existingMerge.expiresAt ? new Date(existingMerge.expiresAt).toISOString() : null,
        summary: existingMerge.summary,
        adjustments: existingMerge.adjustments,
        flags: existingMerge.flags,
        rawItems: cart.items.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty })),
      };
    }

    const savedSnapshot = cart.items.map((i) => ({
      product: i.product || null,
      variantId: i.variantId,
      qty: i.qty,
    }));

    const savedByVid = new Map(savedSnapshot.map((i) => [String(i.variantId), i]));
    const guestByVid = new Map(guestList.map((i) => [String(i.variantId), i]));
    const orderedVids = [...savedByVid.keys()];
    for (const vid of guestByVid.keys()) {
      if (!savedByVid.has(vid)) orderedVids.push(vid);
    }

    if (orderedVids.length > LIMITS.LINES_MAX) {
      throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} items`);
    }

    const products = orderedVids.length
      ? await Product.find({ 'variants._id': { $in: orderedVids } })
          .populate('category', 'name nameHi slug color icon isActive')
          .session(session)
          .lean()
      : [];

    const byVariantId = new Map();
    for (const p of products) {
      for (const v of p.variants || []) {
        byVariantId.set(String(v._id), { product: p, variant: v });
      }
    }

    // Validate guest items individually BEFORE modifying cart so tampering leaves saved cart intact
    for (const entry of guestList) {
      const vid = String(entry.variantId);
      const found = byVariantId.get(vid);
      if (!found || !found.product.isActive || !found.product.category?.isActive || !found.variant.isActive) {
        continue;
      }
      if (entry.productId && String(entry.productId) !== String(found.product._id)) {
        throw ApiError.notFound('Product not found or unavailable', 'PRODUCT_NOT_FOUND');
      }
      const ruleErr = validateQty(found.variant, entry.qty);
      if (ruleErr) {
        throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);
      }
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + MERGE_UNDO_WINDOW_MS);

    const added = [];
    const merged = [];
    const adjusted = [];
    const insufficientStock = [];
    const unavailable = [];
    const adjustments = [];
    const flags = [];
    const nextItems = [];
    const deviceSnapshot = [];

    for (const vid of orderedVids) {
      const sItem = savedByVid.get(vid);
      const gItem = guestByVid.get(vid);
      const sQty = sItem?.qty || 0;
      const gQty = gItem?.qty || 0;
      const found = byVariantId.get(vid);

      const isActive = Boolean(
        found && found.product.isActive && found.product.category?.isActive && found.variant.isActive,
      );

      if (!isActive) {
        const keptQty = sQty > 0 && gQty > 0 ? Math.min(sQty + gQty, 50_000) : sQty || gQty;
        const prodId = found?.product?._id ?? sItem?.product ?? gItem?.productId ?? null;
        nextItems.push({ product: prodId, variantId: vid, qty: keptQty });
        if (gQty > 0) {
          deviceSnapshot.push({ product: prodId, variantId: vid, qty: gQty });
        }
        const unavailEntry = {
          variantId: vid,
          productId: prodId ? String(prodId) : null,
          name: found?.product?.name || 'Unavailable item',
          nameHi: found?.product?.nameHi || '',
          kind: found?.variant?.kind || 'packaged',
          label: found?.variant?.label || '',
          qty: keptQty,
          fromSaved: sQty > 0,
          fromGuest: gQty > 0,
          code: 'UNAVAILABLE',
        };
        unavailable.push(unavailEntry);
        flags.push(unavailEntry);
        continue;
      }

      const meta = buildItemMeta(found, vid);
      const isLoose = meta.kind === 'loose';
      const requestedQty = sQty + gQty;
      const ceiling = isLoose
        ? Math.min(found.variant.loose.maxQty, LIMITS.LOOSE_QTY_MAX[found.variant.loose.baseUnit] ?? 50_000)
        : LIMITS.PACKS_PER_LINE_MAX;

      let finalQty = requestedQty;
      let adjustment = null;

      if (finalQty > ceiling) {
        finalQty = isLoose ? ceiling - (ceiling % found.variant.loose.stepQty) : ceiling;
        adjustment = {
          ...meta,
          code: 'QTY_CAPPED',
          requestedQty,
          finalQty,
          maxQty: ceiling,
        };
      } else if (
        isLoose &&
        !found.variant.loose.allowCustomQty &&
        !(found.variant.loose.presetQtys || []).includes(finalQty)
      ) {
        const validPresets = (found.variant.loose.presetQtys || []).filter((q) => q <= ceiling && q <= finalQty);
        if (validPresets.length > 0) {
          finalQty = validPresets[validPresets.length - 1];
          adjustment = {
            ...meta,
            code: 'PRESET_ADJUSTED',
            requestedQty,
            finalQty,
            maxQty: ceiling,
          };
        }
      }

      try {
        linePrice(found.variant, finalQty);
      } catch (e) {
        if (e instanceof PriceError) {
          throw ApiError.coded(400, e.code, 'Quantity or price is out of range', e.params);
        }
        throw e;
      }

      nextItems.push({ product: found.product._id, variantId: found.variant._id, qty: finalQty });
      if (gQty > 0) {
        deviceSnapshot.push({ product: found.product._id, variantId: found.variant._id, qty: gQty });
      }

      if (sQty > 0 && gQty > 0) {
        merged.push({ ...meta, prevSavedQty: sQty, guestQty: gQty, requestedQty, finalQty });
      } else if (gQty > 0) {
        added.push({ ...meta, qty: finalQty, guestQty: gQty });
      }

      if (adjustment) {
        adjusted.push(adjustment);
        adjustments.push(adjustment);
      }

      if (found.variant.stock < finalQty) {
        const stockUnit = isLoose ? found.variant.loose.baseUnit : 'pack';
        const stockEntry = {
          ...meta,
          code: 'INSUFFICIENT_STOCK',
          requestedQty: finalQty,
          available: found.variant.stock,
          stockUnit,
        };
        insufficientStock.push(stockEntry);
        flags.push(stockEntry);
      }
    }

    const hasChanges = guestList.length > 0;
    const summary = { added, merged, adjusted, insufficientStock, unavailable };

    if (hasChanges) {
      cart.items = nextItems;
      cart.mutationSeq = (cart.mutationSeq || 0) + 1;
    }

    cart.mergeHistory = [
      ...(cart.mergeHistory || []),
      {
        mergeId,
        createdAt: now,
        expiresAt,
        hasChanges,
        savedCount: savedSnapshot.length,
        postMergeSeq: cart.mutationSeq || 0,
        revertedAt: null,
        revertedKeep: null,
        savedSnapshot,
        deviceSnapshot,
        summary,
        adjustments,
        flags,
      },
    ].slice(-MERGE_HISTORY_MAX);

    await cart.save({ session });

    return {
      mergeId,
      idempotentReplay: false,
      hasChanges,
      savedCount: savedSnapshot.length,
      canUndo: hasChanges,
      undoExpiresAt: expiresAt.toISOString(),
      summary,
      adjustments,
      flags,
      rawItems: cart.items.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty })),
    };
  });

  const cart = await computeCart(txnOut.rawItems, { deliveryMethod, pincode });
  const { rawItems: _ignored, ...rest } = txnOut;
  return { ...rest, cart };
}

/**
 * Restores either the pre-merge server cart ('saved') or device cart ('device')
 * within the 15-minute undo window, ONLY if no subsequent cart mutations occurred.
 */
export async function revertCartMerge(
  userId,
  { mergeId, keep = 'saved', deliveryMethod = 'home_delivery', pincode = null },
) {
  await ensureCartExists(userId);
  const savedItems = await runInTxn(async (session) => {
    const cart = await Cart.findOne({ user: userId }).session(session);
    const entry = (cart?.mergeHistory || []).find((m) => m.mergeId === mergeId);

    if (!entry) {
      throw ApiError.notFound('Merge record not found', 'MERGE_NOT_FOUND');
    }
    if (entry.revertedAt) {
      throw ApiError.coded(409, 'MERGE_ALREADY_REVERTED', 'This cart merge has already been undone');
    }
    if (Date.now() > new Date(entry.expiresAt).getTime()) {
      throw ApiError.coded(410, 'MERGE_UNDO_EXPIRED', 'The 15-minute window to undo this merge has expired');
    }
    if ((cart.mutationSeq || 0) !== entry.postMergeSeq) {
      throw ApiError.coded(
        409,
        'MERGE_UNDO_STALE',
        'Cart was modified after merging, so undo is no longer available',
      );
    }

    const chosen = keep === 'device' ? entry.deviceSnapshot : entry.savedSnapshot;
    cart.items = (chosen || []).map((i) => ({
      product: i.product || null,
      variantId: i.variantId,
      qty: i.qty,
    }));
    cart.mutationSeq = (cart.mutationSeq || 0) + 1;
    entry.revertedAt = new Date();
    entry.revertedKeep = keep;

    await cart.save({ session });
    return cart.items.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty }));
  });

  const cart = await computeCart(savedItems, { deliveryMethod, pincode });
  return { mergeId, revertedKeep: keep, cart };
}

// ---- Phase 4: Separate Wholesale / Bulk Cart helpers ----

function validateWholesaleLineAgainstVariant(product, variant, qty, allowWholesale) {
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }
  const bulkRule = Boolean(variant.wholesaleEnabled);
  const ruleErr = validateQty(variant, qty, { allowWholesale: bulkRule });
  if (ruleErr) {
    throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);
  }
  try {
    computeLineBreakdown(variant, qty, {
      allowWholesale: Boolean(allowWholesale && variant.wholesaleEnabled),
      allowBulkQty: bulkRule,
    });
  } catch (e) {
    if (e instanceof PriceError) {
      throw ApiError.coded(400, e.code, 'Quantity or price is out of range', e.params);
    }
    throw e;
  }
  const variantsById = new Map((product.variants || []).map((v) => [String(v._id), v]));
  const available = effectiveVariantStock(variant, variantsById);
  const stockUnit = (variant.kind || 'packaged') === 'loose' ? variant.loose?.baseUnit || 'g' : 'pack';
  if (available < qty) {
    throw ApiError.coded(409, 'INSUFFICIENT_STOCK', `Only ${available} left`, { available, unit: stockUnit });
  }
}

async function mutateWholesaleCartLine(user, { variantId, qty, replaceQty }) {
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }
  const perm = await resolveUserWholesalePermission(user);
  await ensureCartExists(user._id);

  const out = await runInTxn(async (session) => {
    const { product, variant } = await loadActiveVariant(variantId, session);
    const cart = await Cart.findOne({ user: user._id }).session(session);
    const list = cart.wholesaleItems || [];
    const existing = list.find((i) => String(i.variantId) === String(variantId));
    const isLoose = (variant.kind || 'packaged') === 'loose';
    const nextQty = replaceQty || isLoose ? qty : (existing ? existing.qty : 0) + qty;

    validateWholesaleLineAgainstVariant(product, variant, nextQty, perm.allowWholesale);

    if (existing) {
      existing.product = product._id;
      existing.qty = nextQty;
    } else {
      if (list.length >= LIMITS.LINES_MAX) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', `Wholesale cart cannot exceed ${LIMITS.LINES_MAX} items`);
      }
      cart.wholesaleItems.push({ product: product._id, variantId: variant._id, qty: nextQty });
    }
    await cart.save({ session });
    return {
      items: cart.wholesaleItems.map((i) => ({ product: i.product, variantId: i.variantId, qty: i.qty })),
      notes: cart.wholesaleNotes || '',
    };
  });

  const computed = await computeCart(out.items, {
    orderMode: 'wholesale',
    allowWholesale: perm.allowWholesale,
  });
  return { ...computed, notes: out.notes };
}

export async function getWholesaleCart(user, opts = {}) {
  const [cart, perm] = await Promise.all([
    Cart.findOne({ user: user._id }).lean(),
    resolveUserWholesalePermission(user),
  ]);
  const computed = await computeCart(cart?.wholesaleItems || [], {
    ...opts,
    orderMode: 'wholesale',
    allowWholesale: perm.allowWholesale,
  });
  return { ...computed, notes: cart?.wholesaleNotes || '' };
}

export function addWholesaleCartItem(user, { variantId, qty }) {
  return mutateWholesaleCartLine(user, { variantId, qty, replaceQty: false });
}

export function setWholesaleCartItemQty(user, { variantId, qty }) {
  return mutateWholesaleCartLine(user, { variantId, qty, replaceQty: true });
}

export async function removeWholesaleCartItem(user, variantId) {
  const [cart, perm] = await Promise.all([
    Cart.findOneAndUpdate(
      { user: user._id },
      { $pull: { wholesaleItems: { variantId } } },
      { returnDocument: 'after' },
    ).lean(),
    resolveUserWholesalePermission(user),
  ]);
  const computed = await computeCart(cart?.wholesaleItems || [], {
    orderMode: 'wholesale',
    allowWholesale: perm.allowWholesale,
  });
  return { ...computed, notes: cart?.wholesaleNotes || '' };
}

export async function clearWholesaleCart(user) {
  const [cart, perm] = await Promise.all([
    Cart.findOneAndUpdate(
      { user: user._id },
      { $set: { wholesaleItems: [], wholesaleNotes: '' } },
      { returnDocument: 'after' },
    ).lean(),
    resolveUserWholesalePermission(user),
  ]);
  const computed = await computeCart([], { orderMode: 'wholesale', allowWholesale: perm.allowWholesale });
  return { ...computed, notes: cart?.wholesaleNotes || '' };
}

export async function updateWholesaleCartNotes(user, notes = '') {
  const [cart, perm] = await Promise.all([
    Cart.findOneAndUpdate(
      { user: user._id },
      { $set: { wholesaleNotes: String(notes || '').trim() } },
      { upsert: true, returnDocument: 'after' },
    ).lean(),
    resolveUserWholesalePermission(user),
  ]);
  const computed = await computeCart(cart?.wholesaleItems || [], {
    orderMode: 'wholesale',
    allowWholesale: perm.allowWholesale,
  });
  return { ...computed, notes: cart?.wholesaleNotes || '' };
}

export async function quoteWholesaleCart(user, { items = [], deliveryMethod = 'home_delivery', pincode = null } = {}) {
  const perm = await resolveUserWholesalePermission(user);
  return computeCart(items, {
    deliveryMethod,
    pincode,
    orderMode: 'wholesale',
    allowWholesale: perm.allowWholesale,
  });
}
