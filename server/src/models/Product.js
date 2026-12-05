import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { pricePerDisplayUnit } from '@mks/shared/pricing';
import { BASE_UNITS, DISPLAY_UNITS } from '@mks/shared/units';
import { validateBulkPricingTiers, validateLooseConfig } from '@mks/shared/looseRules';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';
import { buildProductSearchIndex } from '../services/hindiDictionary.js';

export const UNITS = [
  'kg',
  'g',
  'l',
  'ml',
  'packet',
  'piece',
  'dozen',
  'pack',
  'bottle',
  'crate',
  'carton',
  'bag',
  'bundle',
  'case',
];
export const PACKAGING_TYPES = ['unit', 'pack', 'bottle', 'crate', 'carton', 'bag', 'bundle', 'case'];

const nullableSafeInt = {
  validator: (v) => v == null || isSafeInt(v),
  message: 'Value must be null or a safe non-negative integer',
};

const bulkTierSchema = new mongoose.Schema(
  {
    minQty: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX,
      validate: [isSafeInt, 'Tier minimum quantity must be a positive integer'],
    },
    pricePaise: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.PACK_PRICE_MAX,
      validate: [isSafeInt, 'Tier price must be a safe integer in paise'],
    },
  },
  { _id: false },
);

const rateSchema = new mongoose.Schema(
  {
    pricePaise: {
      type: Number,
      required: true,
      min: LIMITS.RATE_PRICE_MIN,
      max: LIMITS.RATE_PRICE_MAX,
      validate: [isSafeInt, 'Rate price must be a safe integer in paise'],
    },
    perQty: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.RATE_PER_QTY_MAX,
      validate: [isSafeInt, 'Rate quantity must be a safe integer'],
    },
  },
  { _id: false },
);

const looseConfigSchema = new mongoose.Schema(
  {
    baseUnit: { type: String, enum: BASE_UNITS, required: true },
    displayUnit: { type: String, enum: DISPLAY_UNITS, required: true },
    rate: { type: rateSchema, required: true },
    mrpRate: { type: rateSchema, default: undefined },
    minQty: { type: Number, required: true, min: 1, validate: [isSafeInt, 'minQty must be a safe integer'] },
    stepQty: { type: Number, required: true, min: 1, validate: [isSafeInt, 'stepQty must be a safe integer'] },
    maxQty: { type: Number, required: true, min: 1, validate: [isSafeInt, 'maxQty must be a safe integer'] },
    presetQtys: {
      type: [{ type: Number, validate: [isSafeInt, 'Preset must be a safe integer'] }],
      required: true,
    },
    allowCustomQty: { type: Boolean, default: true },
  },
  { _id: false },
);

const variantSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['packaged', 'loose'], default: 'packaged' },
    label: { type: String, required: true, trim: true, maxlength: 40 }, // "5 kg" or "1 kg"
    unitValue: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, enum: UNITS },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    // Money in paise (integers). For loose variants, kept synced with pricePerDisplayUnit for sorting/facets.
    mrp: { type: Number, required: true, min: 0, max: LIMITS.PACK_PRICE_MAX, validate: isSafeInt },
    price: { type: Number, required: true, min: 0, max: LIMITS.PACK_PRICE_MAX, validate: isSafeInt },
    stock: { type: Number, required: true, min: 0, max: LIMITS.STOCK_MAX, validate: isSafeInt, default: 0 },
    lowStockThreshold: { type: Number, min: 0, max: LIMITS.STOCK_MAX, default: null }, // null -> store default
    // Incremented by every inventory.service change; InventoryMovement.stockVersion orders the ledger (Phase 5)
    stockVersion: { type: Number, min: 0, default: 0, validate: isSafeInt },
    isActive: { type: Boolean, default: true },
    loose: { type: looseConfigSchema, default: undefined },
    // Wholesale & bulk packaging configuration (Phase 2 — optional, backward-compatible)
    wholesaleEnabled: { type: Boolean, default: false },
    sellingUnit: { type: String, trim: true, maxlength: 40, default: '' },
    packagingType: { type: String, enum: PACKAGING_TYPES, default: 'unit' },
    unitsPerPack: {
      type: Number,
      min: 1,
      max: LIMITS.UNITS_PER_PACK_MAX,
      default: 1,
      validate: [isSafeInt, 'unitsPerPack must be a positive safe integer'],
    },
    minimumOrderQuantity: {
      type: Number,
      min: 1,
      max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX,
      default: 1,
      validate: [isSafeInt, 'minimumOrderQuantity must be a positive safe integer'],
    },
    quantityIncrement: {
      type: Number,
      min: 1,
      max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX,
      default: 1,
      validate: [isSafeInt, 'quantityIncrement must be a positive safe integer'],
    },
    wholesalePrice: {
      type: Number,
      min: 0,
      max: LIMITS.PACK_PRICE_MAX,
      default: null,
      validate: nullableSafeInt,
    },
    bulkPricingTiers: { type: [bulkTierSchema], default: [] },
    stockSourceVariantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    returnablePackagingEnabled: { type: Boolean, default: false },
    crateDeposit: {
      type: Number,
      min: 0,
      max: LIMITS.PACK_PRICE_MAX,
      default: 0,
      validate: [isSafeInt, 'crateDeposit must be a safe integer in paise'],
    },
  },
  { _id: true },
);

variantSchema.pre('validate', function checkVariant() {
  if (this.kind === 'loose') {
    const plain = this.loose?.toObject ? this.loose.toObject() : this.loose;
    const errors = validateLooseConfig(plain);
    for (const e of errors) {
      this.invalidate(`loose.${e.field}`, `Loose variant invalid: ${e.code}`);
    }
    if (errors.length === 0) {
      const derivedPrice = pricePerDisplayUnit(plain, 'rate');
      const derivedMrp = pricePerDisplayUnit(plain, 'mrp') ?? derivedPrice;
      this.unit = plain.displayUnit;
      this.unitValue = 1;
      if (!this.label) this.label = `1 ${plain.displayUnit}`;
      this.price = derivedPrice;
      this.mrp = derivedMrp;
    }
  } else {
    this.loose = undefined;
    if (this.price > this.mrp) this.invalidate('price', 'Selling price cannot exceed MRP');
  }

  if (Array.isArray(this.bulkPricingTiers) && this.bulkPricingTiers.length > 0) {
    const tierPlain = this.bulkPricingTiers.map((t) => (t?.toObject ? t.toObject() : t));
    const tierErrs = validateBulkPricingTiers(tierPlain);
    for (const e of tierErrs) {
      this.invalidate(e.field, `Bulk pricing tier invalid: ${e.code}`);
    }
  }

  if (!this.returnablePackagingEnabled) {
    this.crateDeposit = 0;
  }

  if (this.stockSourceVariantId && this._id && String(this.stockSourceVariantId) === String(this._id)) {
    this.invalidate('stockSourceVariantId', 'Variant cannot reference itself as stockSourceVariantId');
  }
});

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
    brand: { type: String, trim: true, maxlength: 60, default: '' },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    // Hindi (Rev 3) — optional, stored exactly as entered after NFC (canonical spelling preserved)
    nameHi: { type: String, maxlength: 120, default: '', set: cleanText },
    descriptionHi: { type: String, maxlength: 2000, default: '', set: cleanMultiline },
    images: [
      {
        url: { type: String, required: true, trim: true },
        publicId: { type: String, default: '' },
        altEn: { type: String, maxlength: 120, default: '' },
        altHi: { type: String, maxlength: 120, default: '', set: cleanText },
        _id: false,
      },
    ],
    tags: [{ type: String, trim: true, lowercase: true }],
    searchKeywords: [{ type: String, trim: true, lowercase: true }],
    // Rev 3.1 Hindi search fields (§4, §22.4)
    searchKeywordsHi: [{ type: String, maxlength: 80, set: cleanText }],
    searchTermsHi: [{ type: String }],
    searchAliases: [{ type: String }],
    variants: {
      type: [variantSchema],
      validate: [
        {
          validator: (v) => Array.isArray(v) && v.length > 0,
          message: 'At least one variant is required',
        },
        {
          validator: (v) => Array.isArray(v) && v.filter((x) => x.kind === 'loose').length <= 1,
          message: 'A product may have at most one loose variant',
        },
        {
          validator(v) {
            if (!Array.isArray(v)) return true;
            const byId = new Map(v.filter((x) => x?._id).map((x) => [String(x._id), x]));
            for (const item of v) {
              if (!item?.stockSourceVariantId) continue;
              const srcId = String(item.stockSourceVariantId);
              if (item._id && srcId === String(item._id)) return false;
              const src = byId.get(srcId);
              if (!src || src.stockSourceVariantId) return false;
            }
            return true;
          },
          message: 'Shared stockSourceVariantId must point to an unlinked variant on the same product',
        },
      ],
    },
    isFeatured: { type: Boolean, default: false },
    isBestSeller: { type: Boolean, default: false },
    isDailyEssential: { type: Boolean, default: false },
    soldCount: { type: Number, default: 0, min: 0 },
    ratingAvg: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

productSchema.pre('save', function rebuildSearchIndex() {
  const { searchTermsHi, searchAliases } = buildProductSearchIndex(this);
  this.searchTermsHi = searchTermsHi;
  this.searchAliases = searchAliases;
});

productSchema.pre('insertMany', function rebuildManySearchIndexes(docs, maybeDocs) {
  const list = Array.isArray(docs) ? docs : Array.isArray(maybeDocs) ? maybeDocs : [];
  for (const doc of list) {
    const { searchTermsHi, searchAliases } = buildProductSearchIndex(doc);
    doc.searchTermsHi = searchTermsHi;
    doc.searchAliases = searchAliases;
  }
});

productSchema.index(
  { name: 'text', brand: 'text', tags: 'text', searchKeywords: 'text' },
  // English-only text index; language_override points at an unused field so no document can switch it (§22.4)
  { weights: { name: 10, brand: 6, searchKeywords: 4, tags: 3 }, name: 'product_text', default_language: 'english', language_override: '__textLanguage' },
);
productSchema.index({ searchTermsHi: 1, isActive: 1 });
productSchema.index({ searchAliases: 1, isActive: 1 });
productSchema.index({ 'variants.kind': 1 });
productSchema.index({ 'variants.sku': 1 }, { unique: true });
productSchema.index({ 'variants._id': 1 }); // inventory.service locates a product by variant id (Phase 5)
productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ brand: 1 });
productSchema.index({ soldCount: -1 });
productSchema.index({ createdAt: -1 });

export const Product = mongoose.model('Product', productSchema);
