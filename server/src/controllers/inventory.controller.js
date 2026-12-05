import mongoose from 'mongoose';
import { parseQuantity } from '@mks/shared/quantity';
import { Product } from '../models/Product.js';
import { InventoryMovement } from '../models/InventoryMovement.js';
import { ApiError } from '../utils/ApiError.js';
import { stockStatus } from '../services/catalog.service.js';
import { change, reconcileAll, reconcileVariant } from '../services/inventory.service.js';
import { getThresholdDefaults, listLowStock, stockUnitOf } from '../services/lowStock.service.js';

/**
 * GET /products/stock?ids= — polling fallback for clients without a socket (§13).
 * Public stock only: { productId, variantId, kind, stock, stockUnit, status }.
 */
export async function productStock(req, res) {
  const ids = req.valid.query.ids.map((id) => new mongoose.Types.ObjectId(id));
  const [products, d] = await Promise.all([
    Product.find({ _id: { $in: ids }, isActive: true }).select('variants').lean(),
    getThresholdDefaults(),
  ]);
  const items = [];
  for (const p of products) {
    for (const v of p.variants) {
      if (!v.isActive) continue;
      items.push({
        productId: String(p._id),
        variantId: String(v._id),
        kind: v.kind || 'packaged',
        stock: v.stock,
        stockUnit: stockUnitOf(v),
        status: stockStatus(v, d.packs, d.loose),
      });
    }
  }
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { items, at: new Date().toISOString() } });
}

/** Converts an integer or a quantity string ("2.5 kg", "-500 g") to the variant's stock unit. */
function toStockUnits(value, stockUnit, field) {
  if (typeof value === 'number') return value;
  const raw = String(value).trim();
  const negative = raw.startsWith('-');
  let parsed;
  try {
    parsed = parseQuantity(negative ? raw.slice(1) : raw);
  } catch (e) {
    throw ApiError.coded(400, e.code || 'QTY_PARSE', `Could not read the quantity in ${field}`, { field });
  }
  if (parsed.baseUnit !== stockUnit) {
    throw ApiError.coded(400, 'QTY_UNIT_MISMATCH', `This item is counted in ${stockUnit}`, { field, unit: stockUnit });
  }
  return negative ? -parsed.base : parsed.base;
}

/** POST /admin/inventory/adjust {variantId, delta | setTo (int or "2.5 kg"), reason, note, idempotencyKey?} */
export async function adjustStock(req, res) {
  const { variantId, reason, note, idempotencyKey } = req.valid.body;
  let { delta, setTo } = req.valid.body;

  const product = await Product.findOne({ 'variants._id': variantId }, { variants: { $elemMatch: { _id: variantId } } }).lean();
  const variant = product?.variants?.[0];
  if (!variant) throw ApiError.notFound('This product option no longer exists', 'VARIANT_NOT_FOUND');
  const stockUnit = stockUnitOf(variant);

  if (reason === 'mark_out_of_stock') {
    if (delta !== undefined || (setTo !== undefined && setTo !== 0)) {
      throw ApiError.badRequest('Mark out of stock sets stock to 0', undefined, 'STOCK_CHANGE_INVALID');
    }
    delta = undefined;
    setTo = 0;
  }
  if (delta !== undefined) delta = toStockUnits(delta, stockUnit, 'delta');
  if (setTo !== undefined) setTo = toStockUnits(setTo, stockUnit, 'setTo');

  const result = await change({
    variantId,
    delta,
    setTo,
    reason,
    note,
    idempotencyKey,
    actor: { type: 'admin', userId: req.user._id },
  });
  res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
}

/** GET /admin/inventory/movements?product&variantId&sku&reason&from&to&page&limit */
export async function listMovements(req, res) {
  const { product, variantId, sku, reason, from, to, page, limit } = req.valid.query;
  const filter = {};
  if (product) filter.product = new mongoose.Types.ObjectId(product);
  if (variantId) filter.variantId = new mongoose.Types.ObjectId(variantId);
  if (sku) {
    const p = await Product.findOne({ 'variants.sku': sku.toUpperCase() }, { _id: 1, variants: { $elemMatch: { sku: sku.toUpperCase() } } }).lean();
    if (!p) return res.json({ success: true, data: { items: [], page, total: 0, totalPages: 1 } });
    filter.product = p._id;
    filter.variantId = p.variants[0]._id;
  }
  if (reason) filter.reason = reason;
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const [items, total] = await Promise.all([
    InventoryMovement.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    InventoryMovement.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: {
      items: items.map((m) => ({
        id: String(m._id),
        productId: String(m.product),
        variantId: String(m.variantId),
        sku: m.sku,
        productName: m.productName,
        variantLabel: m.variantLabel,
        kind: m.kind,
        stockUnit: m.stockUnit,
        previousStock: m.previousStock,
        newStock: m.newStock,
        delta: m.delta,
        stockVersion: m.stockVersion,
        reason: m.reason,
        orderId: m.order ? String(m.order) : null,
        reference: m.reference,
        actorType: m.actorType,
        performedBy: m.performedBy ? String(m.performedBy) : null,
        note: m.note,
        createdAt: m.createdAt,
      })),
      page,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

/** GET /admin/inventory/low-stock */
export async function lowStock(req, res) {
  const items = await listLowStock({ limit: req.valid.query.limit, includeOutOfStock: req.valid.query.includeOutOfStock });
  res.json({ success: true, data: { items } });
}

/** GET /admin/inventory/verify?variantId= — the "Verify inventory" reconciliation (§13). */
export async function verifyInventory(req, res) {
  const { variantId } = req.valid.query;
  const data = variantId ? await reconcileVariant(variantId) : await reconcileAll();
  res.json({ success: true, data });
}
