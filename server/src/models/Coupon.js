import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 30,
    },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    type: { type: String, enum: ['percent', 'flat'], required: true },
    value: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.PACK_PRICE_MAX,
      validate: [isSafeInt, 'Coupon value must be a safe positive integer'],
    },
    maxDiscount: {
      type: Number,
      default: null,
      min: 1,
      max: LIMITS.PACK_PRICE_MAX,
      validate: {
        validator: (v) => v === null || isSafeInt(v),
        message: 'maxDiscount must be null or a safe positive integer',
      },
    },
    minOrderValue: {
      type: Number,
      default: 0,
      min: 0,
      max: LIMITS.ORDER_TOTAL_MAX,
      validate: [isSafeInt, 'minOrderValue must be a safe non-negative integer'],
    },
    validFrom: { type: Date, required: true },
    validTo: { type: Date, required: true },
    usageLimit: { type: Number, default: 0, min: 0, validate: [isSafeInt, 'usageLimit must be an integer'] }, // 0 = unlimited
    usedCount: { type: Number, default: 0, min: 0, validate: [isSafeInt, 'usedCount must be an integer'] },
    perUserLimit: { type: Number, default: 1, min: 0, validate: [isSafeInt, 'perUserLimit must be an integer'] }, // 0 = unlimited
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Coupon = mongoose.model('Coupon', couponSchema);
