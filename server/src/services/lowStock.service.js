import { formatQuantity } from '@mks/shared/quantity';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';

/**
 * Low-stock thresholds (ARCHITECTURE.md §4 StoreSettings.Inventory, §13).
 * Packaged stock is in packs; loose stock and its thresholds are in base units
 * (g / ml / piece), so 2 kg of dal is compared as 2000 g against e.g. 2000 g.
 */

export const FALLBACK_DEFAULTS = Object.freeze({ packs: 5, loose: Object.freeze({ g: 2000, ml: 2000, piece: 20 }) });

export async function getThresholdDefaults() {
  const s = await StoreSettings.get();
  return {
    packs: s.defaultLowStockThreshold ?? FALLBACK_DEFAULTS.packs,
    loose: {
      g: s.defaultLooseLowStock?.g ?? FALLBACK_DEFAULTS.loose.g,
      ml: s.defaultLooseLowStock?.ml ?? FALLBACK_DEFAULTS.loose.ml,
      piece: s.defaultLooseLowStock?.piece ?? FALLBACK_DEFAULTS.loose.piece,
    },
  };
}

export const stockUnitOf = (variant) =>
  (variant.kind || 'packaged') === 'loose' && variant.loose ? variant.loose.baseUnit : 'pack';

/** Effective threshold in the variant's stock unit: per-variant value, else the store default. */
export function effectiveThreshold(variant, defaults = FALLBACK_DEFAULTS) {
  if (variant.lowStockThreshold !== null && variant.lowStockThreshold !== undefined) return variant.lowStockThreshold;
  const unit = stockUnitOf(variant);
  return unit === 'pack' ? defaults.packs : defaults.loose[unit];
}

/** True when a change moves stock from above the threshold to at/below it. */
export function crossedLowThreshold(previousStock, newStock, threshold) {
  return previousStock > threshold && newStock <= threshold;
}

/**
 * Active variants at or below their threshold (out-of-stock first).
 * One aggregation; thresholds resolved in the pipeline so the database does the filtering.
 */
export async function listLowStock({ limit = 200, includeOutOfStock = true } = {}) {
  const d = await getThresholdDefaults();
  const thresholdExpr = {
    $ifNull: [
      '$variants.lowStockThreshold',
      {
        $cond: [
          { $eq: ['$variants.kind', 'loose'] },
          {
            $switch: {
              branches: [
                { case: { $eq: ['$variants.loose.baseUnit', 'g'] }, then: d.loose.g },
                { case: { $eq: ['$variants.loose.baseUnit', 'ml'] }, then: d.loose.ml },
                { case: { $eq: ['$variants.loose.baseUnit', 'piece'] }, then: d.loose.piece },
              ],
              default: d.packs,
            },
          },
          d.packs,
        ],
      },
    ],
  };
  const rows = await Product.aggregate([
    { $match: { isActive: true } },
    { $unwind: '$variants' },
    { $match: { 'variants.isActive': true, ...(includeOutOfStock ? {} : { 'variants.stock': { $gt: 0 } }) } },
    { $addFields: { threshold: thresholdExpr } },
    { $match: { $expr: { $lte: ['$variants.stock', '$threshold'] } } },
    { $sort: { 'variants.stock': 1, name: 1 } },
    { $limit: limit },
    {
      $project: {
        _id: 0,
        productId: '$_id',
        name: 1,
        nameHi: 1,
        slug: 1,
        variantId: '$variants._id',
        sku: '$variants.sku',
        label: '$variants.label',
        kind: { $ifNull: ['$variants.kind', 'packaged'] },
        baseUnit: '$variants.loose.baseUnit',
        displayUnit: '$variants.loose.displayUnit',
        stock: '$variants.stock',
        threshold: 1,
        usesStoreDefault: { $eq: [{ $ifNull: ['$variants.lowStockThreshold', null] }, null] },
      },
    },
  ]);
  return rows.map((r) => {
    const stockUnit = r.kind === 'loose' ? r.baseUnit : 'pack';
    const fmt = (n) => (stockUnit === 'pack' ? `${n} pack${n === 1 ? '' : 's'}` : formatQuantity(n, stockUnit, { unit: r.displayUnit }));
    return {
      productId: String(r.productId),
      name: r.name,
      nameHi: r.nameHi || '',
      slug: r.slug,
      variantId: String(r.variantId),
      sku: r.sku,
      label: r.label,
      kind: r.kind,
      stockUnit,
      stock: r.stock,
      threshold: r.threshold,
      usesStoreDefault: r.usesStoreDefault,
      status: r.stock === 0 ? 'out_of_stock' : 'low_stock',
      stockLabel: fmt(r.stock),
      thresholdLabel: fmt(r.threshold),
    };
  });
}
