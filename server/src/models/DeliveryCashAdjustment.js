import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

export const ADJUSTMENT_DIRECTIONS = Object.freeze(['increase', 'decrease']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Append-only cash ledger adjustment record.
 * - `increase`: increases driver's outstanding cash balance (e.g. unrecorded cash or short-count reversal)
 * - `decrease`: decreases driver's outstanding cash balance (e.g. shortage write-off or collection reversal)
 */
const deliveryCashAdjustmentSchema = new mongoose.Schema(
  {
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPerson',
      required: true,
      immutable: true,
    },
    adjustmentDate: {
      type: String,
      required: true,
      match: [DATE_RE, 'adjustmentDate must be YYYY-MM-DD'],
      immutable: true,
    },
    direction: {
      type: String,
      enum: ADJUSTMENT_DIRECTIONS,
      required: true,
      immutable: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX * 10,
      validate: isSafeInt,
      immutable: true,
    },
    deltaPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (v) => Number.isSafeInteger(v) && v !== 0,
        message: 'deltaPaise must be a non-zero integer',
      },
      immutable: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 300,
      immutable: true,
    },
    relatedCollectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryCashCollection',
      default: null,
      immutable: true,
    },
    relatedSettlementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryCashSettlement',
      default: null,
      immutable: true,
    },
    createdByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 140,
      default: undefined,
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

deliveryCashAdjustmentSchema.pre('validate', function syncDelta() {
  if (this.amountPaise && this.direction) {
    this.deltaPaise = this.direction === 'decrease' ? -Math.abs(this.amountPaise) : Math.abs(this.amountPaise);
  }
});

function rejectMutation() {
  throw new Error('DeliveryCashAdjustment entries are immutable and cannot be modified or deleted.');
}
deliveryCashAdjustmentSchema.pre('updateOne', { document: false, query: true }, rejectMutation);
deliveryCashAdjustmentSchema.pre('updateMany', { document: false, query: true }, rejectMutation);
deliveryCashAdjustmentSchema.pre('findOneAndUpdate', { document: false, query: true }, rejectMutation);
deliveryCashAdjustmentSchema.pre('deleteOne', { document: false, query: true }, rejectMutation);
deliveryCashAdjustmentSchema.pre('deleteOne', { document: true, query: false }, rejectMutation);
deliveryCashAdjustmentSchema.pre('deleteMany', { document: false, query: true }, rejectMutation);
deliveryCashAdjustmentSchema.pre('findOneAndDelete', { document: false, query: true }, rejectMutation);

deliveryCashAdjustmentSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
deliveryCashAdjustmentSchema.index({ driverId: 1, adjustmentDate: -1, createdAt: -1 });
deliveryCashAdjustmentSchema.index({ adjustmentDate: -1, createdAt: -1 });

export const DeliveryCashAdjustment = mongoose.model('DeliveryCashAdjustment', deliveryCashAdjustmentSchema);
