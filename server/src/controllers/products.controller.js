import mongoose from 'mongoose';
import { isSafeInt } from '@mks/shared/limits';
import { PriceError, computeLineBreakdown, lineMrp, linePrice } from '@mks/shared/pricing';
import { formatQuantity } from '@mks/shared/quantity';
import { validateQty } from '@mks/shared/looseRules';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { Review } from '../models/Review.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { effectiveVariantStock, toProductCardDTO, toProductDetailDTO } from '../services/catalog.service.js';
import { resolveUserWholesalePermission } from '../services/wholesaleAccount.service.js';
import { buildSearchMatch, correctQuery, hiWordRegex, normalizeQuery, queryWords, relevanceExpr, wordRegex } from '../services/search.service.js';
import { expandSearchWord } from '../services/hindiSearch.js';
import { SYNONYMS } from '../services/search.service.js';
import { ApiError } from '../utils/ApiError.js';

const HI_UNIT_LABELS = { g: 'ग्राम', kg: 'किलो', ml: 'मि.ली.', l: 'लीटर', piece: 'पीस', packet: 'पैकेट', pack: 'पैक', dozen: 'दर्जन' };

const SORTS = {
  relevance: { relevance: -1, soldCount: -1, _id: 1 },
  popular: { soldCount: -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
  price_asc: { minPrice: 1, _id: 1 },
  price_desc: { minPrice: -1, _id: 1 },
  discount: { maxDiscount: -1, soldCount: -1, _id: 1 },
  name: { name: 1, _id: 1 },
};
export const SORT_KEYS = Object.keys(SORTS);

const derivedFields = [
  { $addFields: { activeVariants: { $filter: { input: '$variants', as: 'v', cond: '$$v.isActive' } } } },
  {
    $addFields: {
      minPrice: { $min: '$activeVariants.price' },
      hasStock: {
        $anyElementTrue: {
          $map: {
            input: '$activeVariants',
            as: 'v',
            in: {
              $cond: [
                { $eq: [{ $ifNull: ['$$v.kind', 'packaged'] }, 'loose'] },
                { $gte: ['$$v.stock', { $ifNull: ['$$v.loose.minQty', 1] }] },
                { $gt: ['$$v.stock', 0] },
              ],
            },
          },
        },
      },
      maxDiscount: {
        $max: {
          $map: {
            input: '$activeVariants',
            as: 'v',
            in: { $cond: [{ $gt: ['$$v.mrp', 0] }, { $divide: [{ $subtract: ['$$v.mrp', '$$v.price'] }, '$$v.mrp'] }, 0] },
          },
        },
      },
    },
  },
];

const categoryDTO = (c) =>
  c
    ? { id: String(c._id), name: c.name, nameHi: c.nameHi || '', slug: c.slug, description: c.description, descriptionHi: c.descriptionHi || '', color: c.color, icon: c.icon }
    : null;

/**
 * Runs the listing query. Facets ignore their own filter (brand counts ignore the
 * brand filter, price range ignores the price filter, categories ignore category),
 * so shoppers can always widen a selection.
 */
async function runListing({ categoryDoc, q, brand, ids, minPrice, maxPrice, inStock, wholesale, sort, page, limit }) {
  const base = { isActive: true };
  if (q) Object.assign(base, await buildSearchMatch(q));
  if (ids?.length) base._id = { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) };
  if (wholesale === true) {
    base.variants = { $elemMatch: { isActive: true, wholesaleEnabled: true } };
  }

  const byCategory = categoryDoc ? { category: categoryDoc._id } : {};
  const byBrand = brand?.length ? { brand: { $in: brand } } : {};
  const byPrice = {};
  if (minPrice != null || maxPrice != null) {
    byPrice.minPrice = {};
    if (minPrice != null) byPrice.minPrice.$gte = minPrice;
    if (maxPrice != null) byPrice.minPrice.$lte = maxPrice;
  }
  const byStock = inStock ? { hasStock: true } : {};
  const all = { ...byCategory, ...byBrand, ...byPrice, ...byStock };
  const sortKey = sort || (q ? 'relevance' : 'popular');

  const pipeline = [
    { $match: base },
    ...derivedFields,
    ...(sortKey === 'relevance' && q ? [{ $addFields: { relevance: relevanceExpr(q) } }] : []),
    {
      $facet: {
        items: [
          { $match: all },
          { $sort: SORTS[sortKey === 'relevance' && !q ? 'popular' : sortKey] },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $lookup: { from: 'categories', localField: 'category', foreignField: '_id', as: 'category' } },
          { $set: { category: { $first: '$category' } } },
        ],
        total: [{ $match: all }, { $count: 'n' }],
        brands: [
          { $match: { ...byCategory, ...byPrice, ...byStock, brand: { $nin: ['', null] } } },
          { $group: { _id: '$brand', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $limit: 60 },
        ],
        priceRange: [
          { $match: { ...byCategory, ...byBrand, ...byStock } },
          { $group: { _id: null, min: { $min: '$minPrice' }, max: { $max: '$minPrice' } } },
        ],
        categories: [
          { $match: { ...byBrand, ...byPrice, ...byStock } },
          { $group: { _id: '$category', count: { $sum: 1 } } },
          { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'c' } },
          { $set: { c: { $first: '$c' } } },
          { $sort: { 'c.sortOrder': 1 } },
        ],
        inStockCount: [{ $match: { ...byCategory, ...byBrand, ...byPrice, hasStock: true } }, { $count: 'n' }],
      },
    },
  ];

  const [result] = await Product.aggregate(pipeline);
  return { result, sortKey };
}

export async function listProducts(req, res) {
  const query = req.valid.query;
  let categoryDoc = null;
  if (query.category) {
    categoryDoc = await Category.findOne({ slug: query.category, isActive: true }).lean();
    if (!categoryDoc) throw ApiError.notFound('Category not found');
  }

  const settings = await StoreSettings.get();
  const { allowWholesale } = await resolveUserWholesalePermission(req.user, settings);
  const allowHindiFuzzy = settings.hindiFuzzySearchEnabled !== false;
  const rawQ = (query.q || '').trim();
  const q = rawQ ? normalizeQuery(rawQ) : '';
  if (rawQ && !q) {
    return res.json({
      success: true,
      data: {
        items: [],
        page: query.page,
        limit: query.limit,
        total: 0,
        totalPages: 1,
        sort: query.sort || 'relevance',
        category: categoryDTO(categoryDoc),
        search: { query: rawQ, correctedQuery: null, effectiveQuery: '' },
        facets: { brands: [], priceRange: { min: 0, max: 0 }, categories: [], inStockCount: 0 },
      },
    });
  }
  let effectiveQ = q;
  let { result, sortKey } = await runListing({ ...query, q, categoryDoc });
  let correctedQuery = null;

  // Typo tolerance: nothing found → try a corrected query once
  if (q && (result.total[0]?.n || 0) === 0) {
    const corrected = await correctQuery(q, { allowHindiFuzzy });
    if (corrected && corrected !== q) {
      const retry = await runListing({ ...query, q: corrected, categoryDoc });
      if ((retry.result.total[0]?.n || 0) > 0) {
        ({ result, sortKey } = retry);
        correctedQuery = corrected;
        effectiveQ = corrected;
      }
    }
  }

  const total = result.total[0]?.n || 0;
  const range = result.priceRange[0];
  res.json({
    success: true,
    data: {
      items: result.items.map((p) => toProductCardDTO(p, settings.defaultLowStockThreshold, settings.defaultLooseLowStock, { allowWholesale })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
      sort: sortKey,
      category: categoryDTO(categoryDoc),
      search: q ? { query: query.q.trim(), correctedQuery, effectiveQuery: effectiveQ } : null,
      facets: {
        brands: result.brands.map((b) => ({ name: b._id, count: b.count })),
        priceRange: range ? { min: range.min ?? 0, max: range.max ?? 0 } : { min: 0, max: 0 },
        categories: result.categories
          .filter((c) => c.c?.isActive)
          .map((c) => ({ slug: c.c.slug, name: c.c.name, nameHi: c.c.nameHi || '', count: c.count })),
        inStockCount: result.inStockCount[0]?.n || 0,
      },
    },
  });
}

export async function suggest(req, res) {
  let q = normalizeQuery(req.valid.query.q);
  if (!q) return res.json({ success: true, data: { products: [], categories: [], correctedQuery: null } });

  const settings = await StoreSettings.get();
  const find = async (term) =>
    Product.aggregate([
      { $match: { isActive: true, ...(await buildSearchMatch(term)) } },
      { $addFields: { relevance: relevanceExpr(term) } },
      { $sort: { relevance: -1, soldCount: -1, _id: 1 } },
      { $limit: 8 },
      { $project: { name: 1, nameHi: 1, slug: 1, brand: 1, images: { $slice: ['$images', 1] }, variants: 1 } },
    ]);

  let products = await find(q);
  let correctedQuery = null;
  if (!products.length) {
    const corrected = await correctQuery(q, { allowHindiFuzzy: settings.hindiFuzzySearchEnabled !== false });
    if (corrected) {
      products = await find(corrected);
      if (products.length) {
        correctedQuery = corrected;
        q = corrected;
      }
    }
  }
  const words = queryWords(q);
  const catOr = words.flatMap((w) => {
    const { enTerms, hiTerms } = expandSearchWord(w, SYNONYMS);
    return [...enTerms.map((t) => ({ name: wordRegex(t) })), ...hiTerms.map((t) => ({ nameHi: hiWordRegex(t) }))];
  });
  const categories = catOr.length
    ? await Category.find({ isActive: true, $or: catOr })
        .select('name nameHi slug icon color')
        .limit(3)
        .lean()
    : [];

  res.json({
    success: true,
    data: {
      correctedQuery,
      products: products.map((p) => {
        const active = p.variants.filter((v) => v.isActive);
        return {
          id: String(p._id),
          name: p.name,
          nameHi: p.nameHi || '',
          slug: p.slug,
          brand: p.brand,
          image: p.images?.[0]?.url || '',
          fromPrice: active.length ? Math.min(...active.map((v) => v.price)) : null,
        };
      }),
      categories: categories.map((c) => ({ id: String(c._id), name: c.name, nameHi: c.nameHi || '', slug: c.slug, icon: c.icon, color: c.color })),
    },
  });
}

export async function getProduct(req, res) {
  const { slug } = req.valid.params;
  const product = await Product.findOne({ slug, isActive: true }).populate('category', 'name nameHi slug color icon isActive').lean();
  if (!product || !product.category?.isActive) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

  const settings = await StoreSettings.get();
  const { allowWholesale } = await resolveUserWholesalePermission(req.user, settings);
  const [related, sameBrand] = await Promise.all([
    Product.find({ isActive: true, category: product.category._id, _id: { $ne: product._id } })
      .sort({ soldCount: -1, _id: 1 })
      .limit(12)
      .populate('category', 'name nameHi slug color icon')
      .lean(),
    product.brand
      ? Product.find({ isActive: true, brand: product.brand, _id: { $ne: product._id }, category: { $ne: product.category._id } })
          .sort({ soldCount: -1, _id: 1 })
          .limit(8)
          .populate('category', 'name nameHi slug color icon')
          .lean()
      : [],
  ]);

  const t = settings.defaultLowStockThreshold;
  const lt = settings.defaultLooseLowStock;
  res.json({
    success: true,
    data: {
      product: toProductDetailDTO(product, t, lt, { allowWholesale }),
      related: related.map((p) => toProductCardDTO(p, t, lt, { allowWholesale })),
      moreFromBrand: sameBrand.map((p) => toProductCardDTO(p, t, lt, { allowWholesale })),
    },
  });
}

export async function listReviews(req, res) {
  const { slug } = req.valid.params;
  const { page, limit } = req.valid.query;
  const product = await Product.findOne({ slug, isActive: true }).select('_id').lean();
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

  const filter = { product: product._id, isPublished: true };
  const [items, total, dist] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
    Review.aggregate([{ $match: filter }, { $group: { _id: '$rating', n: { $sum: 1 } } }]),
  ]);
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const d of dist) {
    distribution[d._id] = d.n;
    sum += d._id * d.n;
  }
  res.json({
    success: true,
    data: {
      items: items.map((r) => ({
        id: String(r._id),
        authorName: r.authorName,
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        verifiedPurchase: r.verifiedPurchase,
        createdAt: r.createdAt,
      })),
      page,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      summary: { count: total, average: total ? Math.round((sum / total) * 10) / 10 : null, distribution },
    },
  });
}

/**
 * POST /api/v1/cart/line-quote (ARCHITECTURE.md §6, §21.2)
 * Stateless server-side validation & BigInt price calculation for a variant + quantity.
 * Independently recalculates price from DB config — never trusts client price.
 */
export async function lineQuote(req, res) {
  const { variantId, qty, mode } = req.valid.body;
  if (!isSafeInt(qty) || qty <= 0) {
    throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
  }

  const product = await Product.findOne({ isActive: true, 'variants._id': variantId })
    .select('variants isActive')
    .lean();
  if (!product) throw ApiError.notFound('Variant not found', 'NOT_FOUND');

  const variant = product.variants.find((v) => String(v._id) === variantId);
  if (!variant || !variant.isActive) {
    throw ApiError.notFound('Variant not found', 'NOT_FOUND');
  }

  const { allowWholesale } = await resolveUserWholesalePermission(req.user);
  const useWholesale = mode === 'wholesale' && allowWholesale && Boolean(variant.wholesaleEnabled);

  const ruleErr = validateQty(variant, qty, { allowWholesale: useWholesale });
  if (ruleErr) {
    throw ApiError.coded(400, ruleErr.code, 'Invalid quantity for this item', ruleErr.params);
  }

  let breakdown;
  try {
    breakdown = computeLineBreakdown(variant, qty, { allowWholesale: useWholesale });
  } catch (e) {
    if (e instanceof PriceError) {
      throw ApiError.coded(400, e.code, 'Quantity or price is out of range', e.params);
    }
    throw e;
  }

  const isLoose = (variant.kind || 'packaged') === 'loose' && variant.loose;
  const stockUnit = isLoose ? variant.loose.baseUnit : 'pack';
  const qtyLabel = isLoose ? formatQuantity(qty, variant.loose.baseUnit) : `${qty} × ${variant.label}`;
  const qtyLabelHi = isLoose ? formatQuantity(qty, variant.loose.baseUnit, { labels: HI_UNIT_LABELS }) : qtyLabel;

  const variantsById = new Map((product.variants || []).map((v) => [String(v._id), v]));
  const available = effectiveVariantStock(variant, variantsById);
  const ok = available >= qty;
  const errors = ok ? [] : [{ code: 'INSUFFICIENT_STOCK', params: { available, unit: stockUnit } }];

  res.json({
    success: true,
    data: {
      ok,
      variantId: String(variant._id),
      kind: isLoose ? 'loose' : 'packaged',
      qty,
      qtyLabel,
      qtyLabelHi,
      unitPrice: breakdown.unitPrice,
      priceMode: breakdown.priceMode,
      tierMinQty: breakdown.tierMinQty,
      crateDepositTotal: breakdown.crateDepositTotal,
      lineTotal: breakdown.lineTotal,
      lineMrp: breakdown.lineMrp,
      available,
      stockUnit,
      errors,
    },
  });
}
