import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

export const SETTLEMENT_STATUSES = Object.freeze(['confirmed']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const deliveryCashSettlementSchema = new mongoose.Schema(
  {
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPerson',
      required: true,
      immutable: true,
    },
    settlementDate: {
      type: String,
      required: true,
      match: [DATE_RE, 'settlementDate must be YYYY-MM-DD'],
      immutable: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX * 50,
      validate: isSafeInt,
      immutable: true,
    },
    allocatedToCollectionsPaise: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.ORDER_TOTAL_MAX * 50,
      validate: isSafeInt,
      immutable: true,
    },
    outstandingBeforePaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX * 50,
      validate: isSafeInt,
      immutable: true,
    },
    outstandingAfterPaise: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.ORDER_TOTAL_MAX * 50,
      validate: isSafeInt,
      immutable: true,
    },
    receivedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    receivedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    settlementReference: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
      immutable: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
      immutable: true,
    },
    status: {
      type: String,
      enum: SETTLEMENT_STATUSES,
      default: 'confirmed',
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

// Historical settlements are strictly append-only and cannot be modified or deleted.
function rejectMutation() {
  throw new Error('DeliveryCashSettlement records are immutable; create an adjustment entry for corrections.');
}
deliveryCashSettlementSchema.pre('updateOne', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('updateMany', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('findOneAndUpdate', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('replaceOne', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('deleteOne', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('deleteOne', { document: true, query: false }, rejectMutation);
deliveryCashSettlementSchema.pre('deleteMany', { document: false, query: true }, rejectMutation);
deliveryCashSettlementSchema.pre('findOneAndDelete', { document: false, query: true }, rejectMutation);

deliveryCashSettlementSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
deliveryCashSettlementSchema.index({ driverId: 1, settlementDate: -1, receivedAt: -1 });
deliveryCashSettlementSchema.index({ settlementDate: -1, receivedAt: -1 });

export const DeliveryCashSettlement = mongoose.model('DeliveryCashSettlement', deliveryCashSettlementSchema);
