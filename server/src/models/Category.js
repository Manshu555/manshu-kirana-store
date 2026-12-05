import mongoose from 'mongoose';
import { cleanText } from '../utils/textSanitize.js';

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60, unique: true },
    slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    // Hindi (Rev 3) — optional; English is shown when missing
    nameHi: { type: String, maxlength: 60, default: '', set: cleanText },
    descriptionHi: { type: String, maxlength: 300, default: '', set: cleanText },
    // Picture-first tiles (Rev 3.1, §23.4)
    shortLabel: { type: String, maxlength: 20, default: '', set: cleanText },
    shortLabelHi: { type: String, maxlength: 20, default: '', set: cleanText },
    tileImage: {
      url: { type: String, trim: true, default: '' },
      publicId: { type: String, default: '' },
      altEn: { type: String, maxlength: 120, default: '', set: cleanText },
      altHi: { type: String, maxlength: 120, default: '', set: cleanText },
    },
    showOnHome: { type: Boolean, default: true },
    homeOrder: { type: Number, default: 0 },
    image: { type: String, trim: true, default: '' },
    // Visual identity used by category tiles and image fallbacks
    color: { type: String, trim: true, default: '#EEF8F0' },
    icon: { type: String, trim: true, default: 'ShoppingBasket' },
    sortOrder: { type: Number, default: 0 },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

categorySchema.index({ isActive: 1, sortOrder: 1 });

export const Category = mongoose.model('Category', categorySchema);
