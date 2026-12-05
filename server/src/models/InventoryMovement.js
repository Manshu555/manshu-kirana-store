import mongoose from 'mongoose';
import { isSafeInt } from '@mks/shared/limits';

export const MOVEMENT_REASONS = [
  'initial',
  'order_placed',
  'order_cancelled',
  'payment_failed',
  'payment_expired',
  'admin_adjustment',
  'restock',
  'mark_out_of_stock',
  'csv_import',
  'damage_or_expiry',
  'correction',
  'weighing_variance',
];

const inventoryMovementSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    sku: { type: String, required: true, trim: true },
    productName: { type: String, required: true, trim: true },
    variantLabel: { type: String, default: '', trim: true },
    previousStock: {
      type: Number,
      required: true,
      min: 0,
      validate: [isSafeInt, 'previousStock must be a safe non-negative integer'],
    },
    newStock: {
      type: Number,
      required: true,
      min: 0,
      validate: [isSafeInt, 'newStock must be a safe non-negative integer'],
    },
    delta: {
      type: Number,
      required: true,
      validate: [(v) => isSafeInt(v) && v !== 0, 'delta must be a non-zero safe integer'],
    },
    kind: { type: String, enum: ['packaged', 'loose'], required: true },
    stockUnit: { type: String, enum: ['pack', 'g', 'ml', 'piece'], required: true },
    reason: { type: String, enum: MOVEMENT_REASONS, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    importJob: { type: mongoose.Schema.Types.ObjectId, default: null },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorType: { type: String, enum: ['admin', 'customer', 'system'], required: true },
    referenceKey: { type: String, default: undefined },
    note: { type: String, default: '', maxlength: 400 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

inventoryMovementSchema.index({ product: 1, variantId: 1, createdAt: -1 });
inventoryMovementSchema.index({ reason: 1, createdAt: 1 });
inventoryMovementSchema.index({ order: 1 });
inventoryMovementSchema.index(
  { referenceKey: 1, variantId: 1 },
  { unique: true, partialFilterExpression: { referenceKey: { $type: 'string' } } },
);

// Append-only protection: never mutate historical ledger records
for (const hook of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne']) {
  inventoryMovementSchema.pre(hook, function blockMutation() {
    throw new Error('InventoryMovement records are append-only and cannot be modified');
  });
}

export const InventoryMovement = mongoose.model('InventoryMovement', inventoryMovementSchema);
