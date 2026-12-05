import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

export const MERGE_HISTORY_MAX = 20;
export const MERGE_UNDO_WINDOW_MS = 15 * 60 * 1000;

const cartItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    qty: {
      type: Number,
      required: true,
      min: 1,
      validate: [isSafeInt, 'Cart quantity must be a positive safe integer'],
    },
  },
  { _id: false },
);

const mergeRecordSchema = new mongoose.Schema(
  {
    mergeId: { type: String, required: true, trim: true, maxlength: 80 },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    hasChanges: { type: Boolean, default: false },
    savedCount: { type: Number, default: 0 },
    postMergeSeq: { type: Number, required: true },
    revertedAt: { type: Date, default: null },
    revertedKeep: { type: String, enum: ['saved', 'device', null], default: null },
    savedSnapshot: { type: [cartItemSchema], default: [] },
    deviceSnapshot: { type: [cartItemSchema], default: [] },
    summary: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ added: [], merged: [], adjusted: [], insufficientStock: [], unavailable: [] }),
    },
    adjustments: { type: [mongoose.Schema.Types.Mixed], default: [] },
    flags: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const uniqueVariants = (items) => {
  if (!Array.isArray(items)) return true;
  const seen = new Set();
  for (const item of items) {
    const id = String(item.variantId);
    if (seen.has(id)) return false;
    seen.add(id);
  }
  return true;
};

const cartSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    mutationSeq: { type: Number, default: 0, min: 0 },
    items: {
      type: [cartItemSchema],
      default: [],
      validate: [
        {
          validator: (items) => Array.isArray(items) && items.length <= LIMITS.LINES_MAX,
          message: `Cart cannot exceed ${LIMITS.LINES_MAX} items`,
        },
        {
          validator: uniqueVariants,
          message: 'Duplicate variant lines are not allowed in cart',
        },
      ],
    },
    wholesaleItems: {
      type: [cartItemSchema],
      default: [],
      validate: [
        {
          validator: (items) => Array.isArray(items) && items.length <= LIMITS.LINES_MAX,
          message: `Wholesale cart cannot exceed ${LIMITS.LINES_MAX} items`,
        },
        {
          validator: uniqueVariants,
          message: 'Duplicate variant lines are not allowed in wholesale cart',
        },
      ],
    },
    wholesaleNotes: { type: String, trim: true, maxlength: 400, default: '' },
    mergeHistory: {
      type: [mergeRecordSchema],
      default: [],
    },
  },
  { timestamps: true },
);

export const Cart = mongoose.model('Cart', cartSchema);
