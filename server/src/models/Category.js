import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60, unique: true },
    slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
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
