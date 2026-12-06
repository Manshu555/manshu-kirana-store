import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

const settlementAllocationSchema = new mongoose.Schema(
  {
    settlementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryCashSettlement',
      required: true,
      immutable: true,
    },
    collectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryCashCollection',
      required: true,
      immutable: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPerson',
      required: true,
      immutable: true,
    },
    allocatedAmountPaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX,
      validate: isSafeInt,
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

function rejectMutation() {
  throw new Error('SettlementAllocation records are immutable and cannot be modified or deleted.');
}
settlementAllocationSchema.pre('updateOne', { document: false, query: true }, rejectMutation);
settlementAllocationSchema.pre('updateMany', { document: false, query: true }, rejectMutation);
settlementAllocationSchema.pre('findOneAndUpdate', { document: false, query: true }, rejectMutation);
settlementAllocationSchema.pre('deleteOne', { document: false, query: true }, rejectMutation);
settlementAllocationSchema.pre('deleteOne', { document: true, query: false }, rejectMutation);
settlementAllocationSchema.pre('deleteMany', { document: false, query: true }, rejectMutation);
settlementAllocationSchema.pre('findOneAndDelete', { document: false, query: true }, rejectMutation);

settlementAllocationSchema.index({ settlementId: 1, collectionId: 1 }, { unique: true });
settlementAllocationSchema.index({ collectionId: 1, createdAt: 1 });
settlementAllocationSchema.index({ driverId: 1, createdAt: -1 });

export const SettlementAllocation = mongoose.model('SettlementAllocation', settlementAllocationSchema);
