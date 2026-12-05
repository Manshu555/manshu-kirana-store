import mongoose from 'mongoose';
import { formatQuantity, parseQuantity } from '@mks/shared/quantity';
import { lineMrp, linePrice, pricePerDisplayUnit } from '@mks/shared/pricing';
import { validateBulkPricingTiers, validateLooseConfig } from '@mks/shared/looseRules';
import { Category } from '../models/Category.js';
import { InventoryMovement } from '../models/InventoryMovement.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { effectiveVariantStock, stockStatus } from './catalog.service.js';
import { change, publishInventoryEvents, withInventoryTransaction } from './inventory.service.js';
import { getThresholdDefaults, stockUnitOf } from './lowStock.service.js';
import { ApiError } from '../utils/ApiError.js';
import { slugify } from '../utils/slugify.js';

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toAdminVariantDTO(v, defaults, variantsById = null) {
  const kind = v.kind || 'packaged';
  const stockUnit = stockUnitOf(v);
  const effStock = effectiveVariantStock(v, variantsById);
  return {
    id: String(v._id),
    kind,
    label: v.label,
    unitValue: v.unitValue,
    unit: v.unit,
    sku: v.sku,
    mrp: v.mrp,
    price: v.price,
    stock: v.stock,
    effectiveStock: effStock,
    stockUnit,
    stockStatus: stockStatus(v, defaults.packs, defaults.loose, variantsById),
    lowStockThreshold: v.lowStockThreshold ?? null,
    isActive: v.isActive !== false,
    wholesaleEnabled: Boolean(v.wholesaleEnabled),
    sellingUnit: v.sellingUnit || '',
    packagingType: v.packagingType || 'unit',
    unitsPerPack: v.unitsPerPack || 1,
    minimumOrderQuantity: v.minimumOrderQuantity || 1,
    quantityIncrement: v.quantityIncrement || 1,
    wholesalePrice: v.wholesalePrice ?? null,
    bulkPricingTiers: (v.bulkPricingTiers || []).map((t) => ({
      minQty: t.minQty,
      pricePaise: t.pricePaise,
    })),
    stockSourceVariantId: v.stockSourceVariantId ? String(v.stockSourceVariantId) : null,
    returnablePackagingEnabled: Boolean(v.returnablePackagingEnabled),
    crateDeposit: v.returnablePackagingEnabled ? v.crateDeposit || 0 : 0,
    loose:
      kind === 'loose' && v.loose
        ? {
            baseUnit: v.loose.baseUnit,
            displayUnit: v.loose.displayUnit,
            rate: { pricePaise: v.loose.rate.pricePaise, perQty: v.loose.rate.perQty },
            mrpRate: v.loose.mrpRate ? { pricePaise: v.loose.mrpRate.pricePaise, perQty: v.loose.mrpRate.perQty } : null,
            minQty: v.loose.minQty,
            stepQty: v.loose.stepQty,
            maxQty: v.loose.maxQty,
            presetQtys: [...(v.loose.presetQtys || [])],
            allowCustomQty: v.loose.allowCustomQty !== false,
          }
        : null,
  };
}

export function toAdminProductDTO(p, defaults, lockedVariantIds = []) {
  const cat =
    p.category && typeof p.category === 'object' && p.category.name
      ? {
          id: String(p.category._id),
          name: p.category.name,
          nameHi: p.category.nameHi || '',
          slug: p.category.slug,
        }
      : { id: String(p.category || '') };
  const variantsById = new Map((p.variants || []).map((v) => [String(v._id), v]));
  return {
    id: String(p._id),
    name: p.name,
    nameHi: p.nameHi || '',
    slug: p.slug,
    brand: p.brand || '',
    category: cat,
    description: p.description || '',
    descriptionHi: p.descriptionHi || '',
    images: (p.images || []).map((img) => ({
      url: img.url,
      publicId: img.publicId || '',
      altEn: img.altEn || '',
      altHi: img.altHi || '',
    })),
    tags: [...(p.tags || [])],
    searchKeywords: [...(p.searchKeywords || [])],
    searchKeywordsHi: [...(p.searchKeywordsHi || [])],
    variants: (p.variants || []).map((v) => toAdminVariantDTO(v, defaults, variantsById)),
    lockedVariantIds,
    isFeatured: Boolean(p.isFeatured),
    isBestSeller: Boolean(p.isBestSeller),
    isDailyEssential: Boolean(p.isDailyEssential),
    isActive: p.isActive !== false,
    soldCount: p.soldCount || 0,
    createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
    updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : null,
  };
}

function assertValidVariants(variants) {
  const looseCount = variants.filter((v) => v.kind === 'loose').length;
  if (looseCount > 1) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', 'A product may have at most one loose option', undefined, [
      { path: 'variants', code: 'TOO_MANY_LOOSE', message: 'A product may have at most one loose option' },
    ]);
  }
  const seenSkus = new Set();
  const normalized = [];

  for (const [idx, raw] of variants.entries()) {
    const sku = raw.sku.trim().toUpperCase();
    if (seenSkus.has(sku)) {
      throw ApiError.coded(400, 'DUPLICATE_SKU', `Duplicate SKU ${sku} in product options`, { sku }, [
        { path: `variants.${idx}.sku`, code: 'DUPLICATE_SKU', message: `Duplicate SKU ${sku}` },
      ]);
    }
    seenSkus.add(sku);

    const tiers = (raw.bulkPricingTiers || []).map((t) => ({ minQty: t.minQty, pricePaise: t.pricePaise }));
    if (tiers.length > 0) {
      const tierErrs = validateBulkPricingTiers(tiers);
      if (tierErrs.length) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          'Bulk pricing tiers are invalid',
          undefined,
          tierErrs.map((e) => ({
            path: `variants.${idx}.${e.field}`,
            code: e.code,
            message: `${e.field}: ${e.code}`,
          })),
        );
      }
    }

    const assignedId = raw.id ? new mongoose.Types.ObjectId(raw.id) : new mongoose.Types.ObjectId();
    const returnablePackagingEnabled = Boolean(raw.returnablePackagingEnabled);
    const wholesaleFields = {
      wholesaleEnabled: Boolean(raw.wholesaleEnabled),
      sellingUnit: raw.sellingUnit?.trim() || '',
      packagingType: raw.packagingType || 'unit',
      unitsPerPack: raw.unitsPerPack ?? 1,
      minimumOrderQuantity: raw.minimumOrderQuantity ?? 1,
      quantityIncrement: raw.quantityIncrement ?? 1,
      wholesalePrice: raw.wholesalePrice ?? null,
      bulkPricingTiers: tiers,
      stockSourceVariantId: raw.stockSourceVariantId ? new mongoose.Types.ObjectId(raw.stockSourceVariantId) : null,
      _stockSourceSku: raw.stockSourceSku ? raw.stockSourceSku.trim().toUpperCase() : '',
      returnablePackagingEnabled,
      crateDeposit: returnablePackagingEnabled ? (raw.crateDeposit ?? 0) : 0,
    };

    if (raw.kind === 'loose') {
      if (!raw.loose) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', 'Loose configuration is required for a loose option', undefined, [
          { path: `variants.${idx}.loose`, code: 'REQUIRED', message: 'Loose settings are required' },
        ]);
      }
      const looseInput = {
        ...raw.loose,
        mrpRate: raw.loose.mrpRate || undefined,
      };
      const errs = validateLooseConfig(looseInput);
      if (errs.length) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          'Loose option settings are invalid',
          undefined,
          errs.map((e) => ({
            path: `variants.${idx}.loose.${e.field}`,
            code: e.code,
            message: `${e.field}: ${e.code}`,
          })),
        );
      }
      const derivedPrice = pricePerDisplayUnit(looseInput, 'rate');
      const derivedMrp = pricePerDisplayUnit(looseInput, 'mrp') ?? derivedPrice;
      normalized.push({
        id: raw.id,
        assignedId,
        kind: 'loose',
        label: raw.label?.trim() || `1 ${looseInput.displayUnit}`,
        unitValue: 1,
        unit: looseInput.displayUnit,
        sku,
        price: derivedPrice,
        mrp: derivedMrp,
        stock: raw.stock ?? 0,
        lowStockThreshold: raw.lowStockThreshold ?? null,
        isActive: raw.isActive !== false,
        loose: looseInput,
        ...wholesaleFields,
      });
    } else {
      if (!raw.label?.trim()) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', 'Pack label is required (e.g. "500 g")', undefined, [
          { path: `variants.${idx}.label`, code: 'REQUIRED', message: 'Pack label is required' },
        ]);
      }
      if (raw.price > raw.mrp) {
        throw ApiError.coded(400, 'PRICE_ABOVE_MRP', 'Selling price cannot exceed MRP', undefined, [
          { path: `variants.${idx}.price`, code: 'PRICE_ABOVE_MRP', message: 'Selling price cannot exceed MRP' },
        ]);
      }
      normalized.push({
        id: raw.id,
        assignedId,
        kind: 'packaged',
        label: raw.label.trim(),
        unitValue: raw.unitValue ?? 1,
        unit: raw.unit || 'pack',
        sku,
        price: raw.price,
        mrp: raw.mrp,
        stock: raw.stock ?? 0,
        lowStockThreshold: raw.lowStockThreshold ?? null,
        isActive: raw.isActive !== false,
        loose: undefined,
        ...wholesaleFields,
      });
    }
  }

  // Resolve shared-stock references cleanly across variants on the same product
  const byId = new Map(normalized.map((v) => [String(v.assignedId), v]));
  const bySku = new Map(normalized.map((v) => [v.sku, v]));
  for (const [idx, v] of normalized.entries()) {
    if (!v.stockSourceVariantId && v._stockSourceSku) {
      const target = bySku.get(v._stockSourceSku);
      if (!target) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          `Shared stock SKU ${v._stockSourceSku} was not found on this product`,
          undefined,
          [{ path: `variants.${idx}.stockSourceSku`, code: 'SOURCE_NOT_FOUND', message: 'Source variant SKU not found' }],
        );
      }
      v.stockSourceVariantId = target.assignedId;
    }
    delete v._stockSourceSku;

    if (v.stockSourceVariantId) {
      const target = byId.get(String(v.stockSourceVariantId));
      if (!target || String(target.assignedId) === String(v.assignedId)) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          'Shared stock source must reference another option on this product',
          undefined,
          [{ path: `variants.${idx}.stockSourceVariantId`, code: 'INVALID_SOURCE', message: 'Invalid stock source variant' }],
        );
      }
      if (target.stockSourceVariantId) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          'Shared stock source cannot point to another linked option',
          undefined,
          [{ path: `variants.${idx}.stockSourceVariantId`, code: 'CHAINED_SOURCE', message: 'Cannot chain shared stock' }],
        );
      }
      if (!v.id && v.stock > 0) {
        throw ApiError.coded(
          400,
          'SHARED_STOCK_INITIAL_FORBIDDEN',
          `Initial stock for linked option ${v.sku} must be added on base option ${target.sku}`,
          { sku: v.sku, sourceSku: target.sku },
        );
      }
    }
  }
  return normalized;
}

async function ensureUniqueSkus(skus, excludeProductId = null) {
  const filter = { 'variants.sku': { $in: skus } };
  if (excludeProductId) filter._id = { $ne: excludeProductId };
  const conflict = await Product.findOne(filter, { name: 1, variants: 1 }).lean();
  if (conflict) {
    const taken = conflict.variants.find((v) => skus.includes(v.sku))?.sku || skus[0];
    throw ApiError.coded(409, 'SKU_TAKEN', `SKU ${taken} is already used by "${conflict.name}"`, {
      sku: taken,
      productName: conflict.name,
    });
  }
}

async function resolveUniqueSlug(name, explicitSlug, excludeId = null) {
  if (explicitSlug) {
    const existing = await Product.findOne({ slug: explicitSlug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
      .select('_id')
      .lean();
    if (existing) {
      throw ApiError.coded(409, 'SLUG_TAKEN', 'This URL slug is already in use', { slug: explicitSlug });
    }
    return explicitSlug;
  }
  const base = slugify(name) || 'product';
  let candidate = base;
  for (let i = 2; i < 100; i += 1) {
    const taken = await Product.findOne({ slug: candidate, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
      .select('_id')
      .lean();
    if (!taken) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function getLockedVariantIds(productId, variantIds) {
  if (!variantIds.length) return [];
  const objIds = variantIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const [inOrders, inMovements] = await Promise.all([
    Order.distinct('items.variantId', { product: productId, 'items.variantId': { $in: objIds } }),
    InventoryMovement.distinct('variantId', { product: productId, variantId: { $in: objIds } }),
  ]);
  const locked = new Set([...inOrders.map(String), ...inMovements.map(String)]);
  return [...locked];
}

function buildVariantDoc(v, overrides = {}) {
  return {
    _id: v.assignedId,
    kind: v.kind,
    label: v.label,
    unitValue: v.unitValue,
    unit: v.unit,
    sku: v.sku,
    mrp: v.mrp,
    price: v.price,
    stock: 0,
    stockVersion: 0,
    lowStockThreshold: v.lowStockThreshold,
    isActive: v.isActive,
    loose: v.loose,
    wholesaleEnabled: v.wholesaleEnabled,
    sellingUnit: v.sellingUnit,
    packagingType: v.packagingType,
    unitsPerPack: v.unitsPerPack,
    minimumOrderQuantity: v.minimumOrderQuantity,
    quantityIncrement: v.quantityIncrement,
    wholesalePrice: v.wholesalePrice,
    bulkPricingTiers: v.bulkPricingTiers,
    stockSourceVariantId: v.stockSourceVariantId,
    returnablePackagingEnabled: v.returnablePackagingEnabled,
    crateDeposit: v.crateDeposit,
    ...overrides,
  };
}

export async function listAdminProducts(query) {
  const { q, category, type, active, missingHindi, missingImage, wholesaleEnabled, page, limit } = query;
  const clauses = [];

  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    clauses.push({
      $or: [{ name: re }, { nameHi: re }, { brand: re }, { 'variants.sku': re }],
    });
  }
  if (category) {
    if (mongoose.isValidObjectId(category)) {
      clauses.push({ category: new mongoose.Types.ObjectId(category) });
    } else {
      const cat = await Category.findOne({ slug: category.toLowerCase() }).select('_id').lean();
      if (!cat) return { items: [], total: 0, page, totalPages: 1 };
      clauses.push({ category: cat._id });
    }
  }
  if (type === 'loose') {
    clauses.push({ 'variants.kind': 'loose' });
  } else if (type === 'packaged') {
    clauses.push({
      variants: { $elemMatch: { $or: [{ kind: 'packaged' }, { kind: { $exists: false } }] } },
    });
  }
  if (active !== undefined) {
    clauses.push({ isActive: active });
  }
  if (missingHindi) {
    clauses.push({ $or: [{ nameHi: '' }, { nameHi: null }, { nameHi: { $exists: false } }] });
  }
  if (missingImage) {
    clauses.push({
      $or: [{ images: { $size: 0 } }, { images: { $exists: false } }, { 'images.0.url': '' }],
    });
  }
  if (wholesaleEnabled !== undefined) {
    clauses.push({ 'variants.wholesaleEnabled': wholesaleEnabled });
  }

  const filter = clauses.length ? { $and: clauses } : {};
  const skip = (page - 1) * limit;

  const [items, total, defaults] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name nameHi slug')
      .sort({ updatedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
    getThresholdDefaults(),
  ]);

  return {
    items: items.map((p) => toAdminProductDTO(p, defaults)),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getAdminProduct(id) {
  const [doc, defaults] = await Promise.all([
    Product.findById(id).populate('category', 'name nameHi slug').lean(),
    getThresholdDefaults(),
  ]);
  if (!doc) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  const locked = await getLockedVariantIds(doc._id, (doc.variants || []).map((v) => v._id));
  return toAdminProductDTO(doc, defaults, locked);
}

export function previewLoosePrice({ loose, sampleQtys }) {
  const normalized = { ...loose, mrpRate: loose.mrpRate || undefined };
  const errs = validateLooseConfig(normalized);
  if (errs.length) {
    throw ApiError.coded(
      400,
      'VALIDATION_FAILED',
      'Loose option settings are invalid',
      undefined,
      errs.map((e) => ({ path: `loose.${e.field}`, code: e.code, message: `${e.field}: ${e.code}` })),
    );
  }
  const qtys = sampleQtys?.length ? sampleQtys : normalized.presetQtys;
  const variantLike = { kind: 'loose', loose: normalized };
  return {
    displayUnit: normalized.displayUnit,
    baseUnit: normalized.baseUnit,
    pricePerDisplayUnit: pricePerDisplayUnit(normalized, 'rate'),
    mrpPerDisplayUnit: pricePerDisplayUnit(normalized, 'mrp'),
    samples: qtys.map((qty) => ({
      qty,
      label: formatQuantity(qty, normalized.baseUnit),
      lineTotal: linePrice(variantLike, qty),
      lineMrp: lineMrp(variantLike, qty),
    })),
  };
}

export async function createAdminProduct(body, adminUser) {
  const category = await Category.findById(body.category).select('_id').lean();
  if (!category) {
    throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }

  const variants = assertValidVariants(body.variants);
  await ensureUniqueSkus(variants.map((v) => v.sku));
  const slug = await resolveUniqueSlug(body.name, body.slug);
  const defaults = await getThresholdDefaults();

  const initialStocks = variants.map((v) => v.stock);
  const events = [];

  const createdId = await withInventoryTransaction(async (session) => {
    const [doc] = await Product.create(
      [
        {
          name: body.name,
          nameHi: body.nameHi || '',
          slug,
          brand: body.brand || '',
          category: category._id,
          description: body.description || '',
          descriptionHi: body.descriptionHi || '',
          images: body.images || [],
          tags: body.tags || [],
          searchKeywords: body.searchKeywords || [],
          searchKeywordsHi: body.searchKeywordsHi || [],
          variants: variants.map((v) => buildVariantDoc(v)),
          isFeatured: body.isFeatured,
          isBestSeller: body.isBestSeller,
          isDailyEssential: body.isDailyEssential,
          isActive: body.isActive,
        },
      ],
      { session },
    );

    for (const [idx, qty] of initialStocks.entries()) {
      if (qty > 0) {
        const res = await change(
          {
            variantId: doc.variants[idx]._id,
            delta: qty,
            reason: 'initial',
            actor: { type: 'admin', userId: adminUser._id },
            note: 'Initial stock on product creation',
            thresholdDefaults: defaults,
          },
          { session },
        );
        events.push(res);
      }
    }
    return doc._id;
  });

  if (events.length) publishInventoryEvents(events);
  return getAdminProduct(createdId);
}

export async function updateAdminProduct(id, body, adminUser) {
  const [product, category, defaults] = await Promise.all([
    Product.findById(id),
    Category.findById(body.category).select('_id').lean(),
    getThresholdDefaults(),
  ]);
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  if (!category) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  const incoming = assertValidVariants(body.variants);
  await ensureUniqueSkus(
    incoming.map((v) => v.sku),
    product._id,
  );
  const slug = body.slug && body.slug !== product.slug ? await resolveUniqueSlug(body.name, body.slug, product._id) : product.slug;

  const existingById = new Map(product.variants.map((v) => [String(v._id), v]));
  const lockedIds = new Set(await getLockedVariantIds(product._id, product.variants.map((v) => v._id)));
  const incomingIds = new Set(incoming.map((v) => v.id).filter(Boolean));

  for (const oldV of product.variants) {
    const oldId = String(oldV._id);
    if (!incomingIds.has(oldId) && lockedIds.has(oldId)) {
      throw ApiError.coded(
        409,
        'VARIANT_IN_USE',
        `Option "${oldV.label}" (${oldV.sku}) has order or stock history. Hide it instead of removing it.`,
        { sku: oldV.sku },
      );
    }
  }

  const nextVariants = [];
  const newInitialStocks = [];

  for (const v of incoming) {
    if (v.id) {
      const existing = existingById.get(v.id);
      if (!existing) {
        throw ApiError.notFound('One of the product options was not found', 'VARIANT_NOT_FOUND');
      }
      const oldKind = existing.kind || 'packaged';
      if (oldKind !== v.kind && lockedIds.has(v.id)) {
        throw ApiError.coded(
          409,
          'VARIANT_KIND_LOCKED',
          `Cannot change option "${existing.sku}" between packaged and loose after orders or stock movements exist.`,
          { sku: existing.sku },
        );
      }
      nextVariants.push(
        buildVariantDoc(v, {
          _id: existing._id,
          // Existing variant stock always stays untouched during metadata edits; use quick stock / inventory adjust.
          stock: existing.stock,
          stockVersion: existing.stockVersion || 0,
        }),
      );
    } else {
      nextVariants.push(buildVariantDoc(v));
      if (v.stock > 0) newInitialStocks.push({ variantId: v.assignedId, qty: v.stock });
    }
  }

  const events = [];
  await withInventoryTransaction(async (session) => {
    const doc = await Product.findById(id).session(session);
    if (!doc) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    doc.name = body.name;
    doc.nameHi = body.nameHi || '';
    doc.slug = slug;
    doc.brand = body.brand || '';
    doc.category = category._id;
    doc.description = body.description || '';
    doc.descriptionHi = body.descriptionHi || '';
    doc.images = body.images || [];
    doc.tags = body.tags || [];
    doc.searchKeywords = body.searchKeywords || [];
    doc.searchKeywordsHi = body.searchKeywordsHi || [];
    doc.variants = nextVariants;
    doc.isFeatured = body.isFeatured;
    doc.isBestSeller = body.isBestSeller;
    doc.isDailyEssential = body.isDailyEssential;
    doc.isActive = body.isActive;
    await doc.save({ session });

    for (const item of newInitialStocks) {
      const res = await change(
        {
          variantId: item.variantId,
          delta: item.qty,
          reason: 'initial',
          actor: { type: 'admin', userId: adminUser._id },
          note: 'Initial stock on new option',
          thresholdDefaults: defaults,
        },
        { session },
      );
      events.push(res);
    }
  });

  if (events.length) publishInventoryEvents(events);
  return getAdminProduct(id);
}

export async function patchVariantPrice(productId, variantId, body) {
  const product = await Product.findById(productId);
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  const variant = product.variants.id(variantId);
  if (!variant) throw ApiError.notFound('Product option not found', 'VARIANT_NOT_FOUND');

  const hasWholesaleFields = [
    'wholesaleEnabled',
    'wholesalePrice',
    'bulkPricingTiers',
    'minimumOrderQuantity',
    'quantityIncrement',
    'returnablePackagingEnabled',
    'crateDeposit',
  ].some((k) => body[k] !== undefined);

  if ((variant.kind || 'packaged') === 'loose') {
    if (!body.rate && !hasWholesaleFields) {
      throw ApiError.coded(400, 'VALIDATION_FAILED', 'Rate is required for loose options');
    }
    if (body.rate) {
      const nextLoose = {
        ...(variant.loose?.toObject ? variant.loose.toObject() : variant.loose),
        rate: body.rate,
        mrpRate: body.mrpRate === null ? undefined : body.mrpRate ?? variant.loose?.mrpRate,
      };
      const errs = validateLooseConfig(nextLoose);
      if (errs.length) {
        throw ApiError.coded(
          400,
          'VALIDATION_FAILED',
          'Loose pricing is invalid',
          undefined,
          errs.map((e) => ({ path: `loose.${e.field}`, code: e.code, message: `${e.field}: ${e.code}` })),
        );
      }
      variant.loose = nextLoose;
    }
  } else {
    const updatingRetail = body.price !== undefined || body.mrp !== undefined;
    if (!updatingRetail && !hasWholesaleFields) {
      throw ApiError.coded(400, 'VALIDATION_FAILED', 'Provide selling price/MRP or wholesale pricing fields');
    }
    if (updatingRetail) {
      if (body.price === undefined || body.mrp === undefined) {
        throw ApiError.coded(400, 'VALIDATION_FAILED', 'Both selling price and MRP are required');
      }
      if (body.price > body.mrp) {
        throw ApiError.coded(400, 'PRICE_ABOVE_MRP', 'Selling price cannot exceed MRP');
      }
      variant.price = body.price;
      variant.mrp = body.mrp;
    }
  }

  if (body.wholesaleEnabled !== undefined) variant.wholesaleEnabled = Boolean(body.wholesaleEnabled);
  if (body.wholesalePrice !== undefined) variant.wholesalePrice = body.wholesalePrice;
  if (body.bulkPricingTiers !== undefined) {
    const tierErrs = validateBulkPricingTiers(body.bulkPricingTiers);
    if (tierErrs.length) {
      throw ApiError.coded(
        400,
        'VALIDATION_FAILED',
        'Bulk pricing tiers are invalid',
        undefined,
        tierErrs.map((e) => ({ path: e.field, code: e.code, message: `${e.field}: ${e.code}` })),
      );
    }
    variant.bulkPricingTiers = body.bulkPricingTiers;
  }
  if (body.minimumOrderQuantity !== undefined) variant.minimumOrderQuantity = body.minimumOrderQuantity;
  if (body.quantityIncrement !== undefined) variant.quantityIncrement = body.quantityIncrement;
  if (body.returnablePackagingEnabled !== undefined) {
    variant.returnablePackagingEnabled = Boolean(body.returnablePackagingEnabled);
    if (!variant.returnablePackagingEnabled) variant.crateDeposit = 0;
  }
  if (body.crateDeposit !== undefined) {
    variant.crateDeposit = variant.returnablePackagingEnabled ? body.crateDeposit : 0;
  }

  await product.save();
  return getAdminProduct(productId);
}

function toStockUnits(value, stockUnit, field) {
  if (typeof value === 'number') return value;
  const raw = String(value).trim();
  const negative = raw.startsWith('-');
  let parsed;
  try {
    parsed = parseQuantity(negative ? raw.slice(1) : raw);
  } catch (e) {
    throw ApiError.coded(400, e.code || 'QTY_PARSE', `Could not read quantity in ${field}`, { field });
  }
  if (parsed.baseUnit !== stockUnit) {
    throw ApiError.coded(400, 'QTY_UNIT_MISMATCH', `This item is counted in ${stockUnit}`, { field, unit: stockUnit });
  }
  return negative ? -parsed.base : parsed.base;
}

export async function patchVariantStock(productId, variantId, body, adminUser) {
  const product = await Product.findOne({ _id: productId, 'variants._id': variantId }, { variants: { $elemMatch: { _id: variantId } } }).lean();
  const variant = product?.variants?.[0];
  if (!variant) throw ApiError.notFound('Product option not found', 'VARIANT_NOT_FOUND');

  const stockUnit = stockUnitOf(variant);
  let { delta, setTo } = body;
  const reason = body.reason || 'admin_adjustment';

  if (reason === 'mark_out_of_stock') {
    if (delta !== undefined || (setTo !== undefined && setTo !== 0)) {
      throw ApiError.badRequest('Mark out of stock sets stock to 0', undefined, 'STOCK_CHANGE_INVALID');
    }
    delta = undefined;
    setTo = 0;
  }
  if (delta !== undefined) delta = toStockUnits(delta, stockUnit, 'delta');
  if (setTo !== undefined) setTo = toStockUnits(setTo, stockUnit, 'setTo');

  return change({
    variantId,
    delta,
    setTo,
    reason,
    note: body.note || '',
    idempotencyKey: body.idempotencyKey,
    actor: { type: 'admin', userId: adminUser._id },
  });
}

export async function toggleProductStatus(productId, isActive) {
  const product = await Product.findByIdAndUpdate(
    productId,
    { $set: { isActive } },
    { returnDocument: 'after' },
  ).lean();
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  return getAdminProduct(productId);
}
