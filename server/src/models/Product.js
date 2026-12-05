import mongoose from 'mongoose';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';

export const UNITS = ['kg', 'g', 'l', 'ml', 'packet', 'piece', 'dozen', 'pack'];

const variantSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 40 }, // "5 kg"
    unitValue: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, enum: UNITS },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    // Money in paise (integers)
    mrp: { type: Number, required: true, min: 0, validate: Number.isInteger },
    price: { type: Number, required: true, min: 0, validate: Number.isInteger },
    stock: { type: Number, required: true, min: 0, validate: Number.isInteger, default: 0 },
    lowStockThreshold: { type: Number, min: 0, default: null }, // null -> store default
    isActive: { type: Boolean, default: true },
  },
  { _id: true },
);

variantSchema.pre('validate', function checkPrice() {
  if (this.price > this.mrp) this.invalidate('price', 'Selling price cannot exceed MRP');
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
    variants: {
      type: [variantSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one variant is required'],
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

productSchema.index(
  { name: 'text', brand: 'text', tags: 'text', searchKeywords: 'text' },
  // English-only text index; language_override points at an unused field so no document can switch it (§22.4)
  { weights: { name: 10, brand: 6, searchKeywords: 4, tags: 3 }, name: 'product_text', default_language: 'english', language_override: '__textLanguage' },
);
productSchema.index({ 'variants.sku': 1 }, { unique: true });
productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ brand: 1 });
productSchema.index({ soldCount: -1 });
productSchema.index({ createdAt: -1 });

export const Product = mongoose.model('Product', productSchema);
