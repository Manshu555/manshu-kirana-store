import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { BASE_UNITS, DISPLAY_UNITS } from '@mks/shared/units';
import { PACKAGING_TYPES, UNITS } from '../models/Product.js';
import { ADMIN_REASONS } from '../models/InventoryMovement.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const safeInt = (min, max) => z.number().int().finite().min(min).max(max);

const rateSchema = z
  .object({
    pricePaise: safeInt(LIMITS.RATE_PRICE_MIN, LIMITS.RATE_PRICE_MAX),
    perQty: safeInt(1, LIMITS.RATE_PER_QTY_MAX),
  })
  .strict();

export const looseConfigSchema = z
  .object({
    baseUnit: z.enum(BASE_UNITS),
    displayUnit: z.enum(DISPLAY_UNITS),
    rate: rateSchema,
    mrpRate: rateSchema.nullable().optional(),
    minQty: safeInt(1, LIMITS.STOCK_MAX),
    stepQty: safeInt(1, LIMITS.STOCK_MAX),
    maxQty: safeInt(1, LIMITS.STOCK_MAX),
    presetQtys: z.array(safeInt(1, LIMITS.STOCK_MAX)).min(1).max(LIMITS.PRESETS_MAX),
    allowCustomQty: z.boolean().default(true),
  })
  .strict();

const bulkTierInputSchema = z
  .object({
    minQty: safeInt(1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX),
    pricePaise: safeInt(0, LIMITS.PACK_PRICE_MAX),
  })
  .strict();

const variantInputSchema = z
  .object({
    id: objectId.optional(),
    kind: z.enum(['packaged', 'loose']).default('packaged'),
    label: z.string().trim().max(40).optional().default(''),
    unitValue: z.number().finite().positive().max(100_000).optional().default(1),
    unit: z.enum(UNITS).optional().default('pack'),
    sku: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9._-]+$/, 'SKU may contain letters, numbers, dots, underscores, and hyphens'),
    mrp: safeInt(0, LIMITS.PACK_PRICE_MAX).optional().default(0),
    price: safeInt(0, LIMITS.PACK_PRICE_MAX).optional().default(0),
    stock: safeInt(0, LIMITS.STOCK_MAX).optional().default(0),
    lowStockThreshold: safeInt(0, LIMITS.STOCK_MAX).nullable().optional().default(null),
    isActive: z.boolean().optional().default(true),
    loose: looseConfigSchema.optional(),
    // Phase 2 wholesale & bulk packaging fields (optional, backward-compatible)
    wholesaleEnabled: z.boolean().optional().default(false),
    sellingUnit: z.string().trim().max(40).optional().default(''),
    packagingType: z.enum(PACKAGING_TYPES).optional().default('unit'),
    unitsPerPack: safeInt(1, LIMITS.UNITS_PER_PACK_MAX).optional().default(1),
    minimumOrderQuantity: safeInt(1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX).optional().default(1),
    quantityIncrement: safeInt(1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX).optional().default(1),
    wholesalePrice: safeInt(0, LIMITS.PACK_PRICE_MAX).nullable().optional().default(null),
    bulkPricingTiers: z.array(bulkTierInputSchema).max(LIMITS.WHOLESALE_TIERS_MAX).optional().default([]),
    stockSourceVariantId: objectId.nullable().optional().default(null),
    stockSourceSku: z.string().trim().max(40).optional().default(''),
    returnablePackagingEnabled: z.boolean().optional().default(false),
    crateDeposit: safeInt(0, LIMITS.PACK_PRICE_MAX).optional().default(0),
  })
  .strict();

const imageInputSchema = z
  .object({
    url: z.string().trim().url().max(500),
    publicId: z.string().trim().max(200).optional().default(''),
    altEn: z.string().trim().max(120).optional().default(''),
    altHi: z.string().trim().max(120).optional().default(''),
  })
  .strict();

export const listAdminProductsQuerySchema = z.object({
  q: z.string().trim().max(80).optional().default(''),
  category: z.string().trim().max(80).optional().default(''),
  type: z.enum(['packaged', 'loose']).optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  missingHindi: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  missingImage: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  wholesaleEnabled: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const upsertAdminProductBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    nameHi: z.string().trim().max(120).optional().default(''),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]{2,100}$/)
      .optional(),
    brand: z.string().trim().max(60).optional().default(''),
    category: objectId,
    description: z.string().trim().max(2000).optional().default(''),
    descriptionHi: z.string().trim().max(2000).optional().default(''),
    images: z.array(imageInputSchema).max(8).optional().default([]),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    searchKeywords: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    searchKeywordsHi: z.array(z.string().trim().min(1).max(80)).max(20).optional().default([]),
    variants: z.array(variantInputSchema).min(1).max(20),
    isFeatured: z.boolean().optional().default(false),
    isBestSeller: z.boolean().optional().default(false),
    isDailyEssential: z.boolean().optional().default(false),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const previewLoosePriceBodySchema = z
  .object({
    loose: looseConfigSchema,
    sampleQtys: z.array(safeInt(1, LIMITS.STOCK_MAX)).max(10).optional(),
  })
  .strict();

export const patchVariantPriceBodySchema = z
  .object({
    price: safeInt(0, LIMITS.PACK_PRICE_MAX).optional(),
    mrp: safeInt(0, LIMITS.PACK_PRICE_MAX).optional(),
    rate: rateSchema.optional(),
    mrpRate: rateSchema.nullable().optional(),
    wholesaleEnabled: z.boolean().optional(),
    wholesalePrice: safeInt(0, LIMITS.PACK_PRICE_MAX).nullable().optional(),
    bulkPricingTiers: z.array(bulkTierInputSchema).max(LIMITS.WHOLESALE_TIERS_MAX).optional(),
    minimumOrderQuantity: safeInt(1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX).optional(),
    quantityIncrement: safeInt(1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX).optional(),
    returnablePackagingEnabled: z.boolean().optional(),
    crateDeposit: safeInt(0, LIMITS.PACK_PRICE_MAX).optional(),
  })
  .strict();

const stockValue = z.union([z.number().int().safe(), z.string().trim().min(1).max(30)]);
export const patchVariantStockBodySchema = z
  .object({
    delta: stockValue.optional(),
    setTo: stockValue.optional(),
    reason: z.enum(ADMIN_REASONS).optional().default('admin_adjustment'),
    note: z.string().trim().max(500).optional().default(''),
    idempotencyKey: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_:-]+$/).optional(),
  })
  .strict();

export const patchProductStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();
