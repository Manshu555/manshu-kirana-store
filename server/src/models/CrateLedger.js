import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

export const CRATE_ACTIONS = Object.freeze(['supply', 'return', 'adjustment']);

const crateLedgerSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    wholesaleAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'WholesaleAccount', default: null },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    orderNumber: { type: String, trim: true, default: '' },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    sku: { type: String, trim: true, default: '' },
    productName: { type: String, trim: true, default: '' },

    action: { type: String, enum: CRATE_ACTIONS, required: true },
    suppliedQty: { type: Number, default: 0, min: 0, max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX, validate: isSafeInt },
    returnedQty: { type: Number, default: 0, min: 0, max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX, validate: isSafeInt },
    deltaCrates: { type: Number, required: true, validate: isSafeInt },
    previousBalance: { type: Number, required: true, min: 0, validate: isSafeInt },
    newBalance: { type: Number, required: true, min: 0, validate: isSafeInt },

    depositCharged: { type: Number, default: 0, min: 0, max: LIMITS.ORDER_TOTAL_MAX, validate: isSafeInt },
    refundOrCreditAdjustment: { type: Number, default: 0, min: 0, max: LIMITS.ORDER_TOTAL_MAX, validate: isSafeInt },
    adjustmentType: { type: String, enum: ['none', 'refund', 'credit', 'charge'], default: 'none' },

    note: { type: String, trim: true, maxlength: 400, default: '' },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String, trim: true, maxlength: 120, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

crateLedgerSchema.pre('validate', function checkCrateBalance() {
  if (this.previousBalance + this.deltaCrates !== this.newBalance) {
    this.invalidate('newBalance', 'newBalance must equal previousBalance + deltaCrates');
  }
});

crateLedgerSchema.index({ customer: 1, createdAt: -1 });
crateLedgerSchema.index({ order: 1, createdAt: -1 });
crateLedgerSchema.index({ action: 1, createdAt: -1 });
crateLedgerSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export const CrateLedger = mongoose.model('CrateLedger', crateLedgerSchema);
