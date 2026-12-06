import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';

export const COLLECTION_STATUSES = Object.freeze([
  'unsettled',
  'partially_settled',
  'settled',
  'reversed',
]);

const DELIVERY_CASH_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const deliveryCashCollectionSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      immutable: true,
    },
    orderNumber: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
      immutable: true,
    },
    routeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRoute',
      default: null,
      immutable: true,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryPerson',
      required: true,
      immutable: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX,
      validate: isSafeInt,
      immutable: true,
    },
    orderTotalPaise: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.ORDER_TOTAL_MAX,
      validate: isSafeInt,
      immutable: true,
    },
    isPartialCollection: {
      type: Boolean,
      default: false,
      immutable: true,
    },
    settledAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      max: LIMITS.ORDER_TOTAL_MAX,
      validate: isSafeInt,
    },
    collectionDate: {
      type: String,
      required: true,
      match: [DELIVERY_CASH_DATE_RE, 'collectionDate must be YYYY-MM-DD'],
      immutable: true,
    },
    collectedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
    paymentMethod: {
      type: String,
      enum: ['cash'],
      default: 'cash',
      required: true,
      immutable: true,
    },
    status: {
      type: String,
      enum: COLLECTION_STATUSES,
      default: 'unsettled',
      required: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 140,
      default: undefined,
      immutable: true,
    },
    recordedByActorType: {
      type: String,
      enum: ['delivery', 'admin', 'system'],
      default: 'delivery',
      immutable: true,
    },
    customerFirstName: {
      type: String,
      trim: true,
      maxlength: 60,
      default: '',
      immutable: true,
    },
    customerArea: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

deliveryCashCollectionSchema.pre('validate', function checkSettledBounds() {
  if (this.settledAmountPaise > this.amountPaise) {
    this.invalidate('settledAmountPaise', 'settledAmountPaise cannot exceed amountPaise');
  }
});

// Block deletion of financial ledger records.
function rejectDelete() {
  throw new Error('DeliveryCashCollection entries cannot be deleted; create an adjustment instead.');
}
deliveryCashCollectionSchema.pre('deleteOne', { document: false, query: true }, rejectDelete);
deliveryCashCollectionSchema.pre('deleteOne', { document: true, query: false }, rejectDelete);
deliveryCashCollectionSchema.pre('deleteMany', { document: false, query: true }, rejectDelete);
deliveryCashCollectionSchema.pre('findOneAndDelete', { document: false, query: true }, rejectDelete);

// Guarantee at most one active cash collection per COD order.
deliveryCashCollectionSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['unsettled', 'partially_settled', 'settled'] } },
  },
);
deliveryCashCollectionSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
deliveryCashCollectionSchema.index({ driverId: 1, collectionDate: 1, collectedAt: 1 });
deliveryCashCollectionSchema.index({ collectionDate: -1, collectedAt: -1 });
deliveryCashCollectionSchema.index({ driverId: 1, status: 1, collectionDate: 1, collectedAt: 1 });

export const DeliveryCashCollection = mongoose.model('DeliveryCashCollection', deliveryCashCollectionSchema);
