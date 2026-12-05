import mongoose from 'mongoose';

/**
 * Product reviews. Only customers with a delivered order containing the
 * product can review (enforced when posting, Phase 5); ratings shown on
 * products are computed from published reviews only.
 */
const reviewSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    authorName: { type: String, trim: true, maxlength: 60, required: true },
    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    title: { type: String, trim: true, maxlength: 100, default: '' },
    comment: { type: String, trim: true, maxlength: 1000, default: '' },
    verifiedPurchase: { type: Boolean, default: false },
    isPublished: { type: Boolean, default: true },
  },
  { timestamps: true },
);

reviewSchema.index({ user: 1, product: 1 }, { unique: true });
reviewSchema.index({ product: 1, isPublished: 1, createdAt: -1 });

export const Review = mongoose.model('Review', reviewSchema);
