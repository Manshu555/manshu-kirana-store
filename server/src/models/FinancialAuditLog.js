import mongoose from 'mongoose';

export const FINANCIAL_AUDIT_ACTIONS = Object.freeze([
  'collection_recorded',
  'settlement_confirmed',
  'adjustment_created',
]);

const financialAuditLogSchema = new mongoose.Schema(
  {
    action: { type: String, enum: FINANCIAL_AUDIT_ACTIONS, required: true, immutable: true },
    actorType: { type: String, enum: ['admin', 'delivery', 'system'], required: true, immutable: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPerson', required: true, immutable: true },
    entityType: {
      type: String,
      enum: ['DeliveryCashCollection', 'DeliveryCashSettlement', 'DeliveryCashAdjustment'],
      required: true,
      immutable: true,
    },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    amountPaise: { type: Number, required: true, validate: Number.isSafeInteger, immutable: true },
    reason: { type: String, trim: true, maxlength: 300, default: '', immutable: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

function rejectMutation() {
  throw new Error('FinancialAuditLog entries are immutable.');
}
financialAuditLogSchema.pre('updateOne', { document: false, query: true }, rejectMutation);
financialAuditLogSchema.pre('updateMany', { document: false, query: true }, rejectMutation);
financialAuditLogSchema.pre('findOneAndUpdate', { document: false, query: true }, rejectMutation);
financialAuditLogSchema.pre('deleteOne', { document: false, query: true }, rejectMutation);
financialAuditLogSchema.pre('deleteOne', { document: true, query: false }, rejectMutation);
financialAuditLogSchema.pre('deleteMany', { document: false, query: true }, rejectMutation);
financialAuditLogSchema.pre('findOneAndDelete', { document: false, query: true }, rejectMutation);

financialAuditLogSchema.index({ driverId: 1, createdAt: -1 });
financialAuditLogSchema.index({ action: 1, createdAt: -1 });

export const FinancialAuditLog = mongoose.model('FinancialAuditLog', financialAuditLogSchema);
