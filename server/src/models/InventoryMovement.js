import mongoose from 'mongoose';
import { LIMITS } from '@mks/shared/limits';

/**
 * Append-only stock ledger (ARCHITECTURE.md §4 InventoryMovement, §13, §21.4).
 * Every stock change is written through `inventory.service.change()` in the same
 * transaction as the stock update, so previous/new values are exact under concurrency.
 */

export const MOVEMENT_REASONS = Object.freeze([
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
]);

/** Reasons that must be linked to an order (Phase 4 supplies the order). */
export const ORDER_REASONS = Object.freeze(['order_placed', 'order_cancelled', 'payment_failed', 'payment_expired']);
/** Reasons an admin may use for a manual adjustment. */
export const ADMIN_REASONS = Object.freeze([
  'admin_adjustment',
  'restock',
  'mark_out_of_stock',
  'damage_or_expiry',
  'correction',
  'weighing_variance',
]);
/** A note is required for these (§4, §21.4). */
export const NOTE_REQUIRED = Object.freeze(['correction', 'damage_or_expiry', 'weighing_variance']);

export const STOCK_UNITS = Object.freeze(['pack', 'g', 'ml', 'piece']);
export const ACTOR_TYPES = Object.freeze(['admin', 'customer', 'system']);

const int = { validator: Number.isSafeInteger, message: '{PATH} must be a safe integer' };

const inventoryMovementSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Snapshots so history stays readable after product edits
    sku: { type: String, required: true },
    productName: { type: String, required: true },
    variantLabel: { type: String, default: '' },
    kind: { type: String, enum: ['packaged', 'loose'], required: true },
    stockUnit: { type: String, enum: STOCK_UNITS, required: true },

    previousStock: { type: Number, required: true, min: 0, max: LIMITS.STOCK_MAX, validate: int },
    newStock: { type: Number, required: true, min: 0, max: LIMITS.STOCK_MAX, validate: int },
    delta: { type: Number, required: true, validate: int },
    // Per-variant sequence: the variant's stockVersion after this change (total order + gap detection)
    stockVersion: { type: Number, required: true, min: 1, validate: int },

    reason: { type: String, enum: MOVEMENT_REASONS, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: undefined },
    importJob: { type: mongoose.Schema.Types.ObjectId, ref: 'ImportJob', default: undefined },
    // Human-readable source reference (e.g. order number "MKS-261205-0042"); never customer data
    reference: { type: String, trim: true, maxlength: 80, default: '' },

    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorType: { type: String, enum: ACTOR_TYPES, required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },

    // Retry protection: the same key can never apply a second stock change
    idempotencyKey: { type: String, trim: true, maxlength: 200, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

inventoryMovementSchema.pre('validate', function checkArithmetic() {
  if (this.previousStock + this.delta !== this.newStock) {
    this.invalidate('newStock', 'newStock must equal previousStock + delta');
  }
});

// Append-only: no update or delete path through Mongoose.
const BLOCKED = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];
inventoryMovementSchema.pre(BLOCKED, function blockMutation() {
  throw new Error('InventoryMovement is append-only');
});
inventoryMovementSchema.pre('save', function blockResave() {
  if (!this.isNew) throw new Error('InventoryMovement is append-only');
});

// Indexes — each backs a query in inventory.service / inventory.controller (Phase 5 index audit)
inventoryMovementSchema.index({ product: 1, variantId: 1, createdAt: -1 }); // history per product / variant
inventoryMovementSchema.index({ variantId: 1, stockVersion: 1 }, { unique: true }); // reconciliation order + one movement per change
inventoryMovementSchema.index({ reason: 1, createdAt: -1 }); // history filtered by reason
// Movements of an order. Not partial: order code looks movements up with a plain { order: id }, which a
// partial ($type) index could not serve. Movements without an order cost one small index entry each.
inventoryMovementSchema.index({ order: 1 });
inventoryMovementSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

/**
 * Query filter for the partial idempotency index. MongoDB uses a partial index only when the query itself
 * implies the partial filter; a plain equality ({ idempotencyKey: k }) does not imply `$type`, so it would
 * fall back to a collection scan. Always look keys up through this helper.
 */
export const byIdempotencyKey = (key) => ({ idempotencyKey: { $eq: String(key), $type: 'string' } });
export const byOrder = (orderId) => ({ order: new mongoose.Types.ObjectId(String(orderId)) });

export const InventoryMovement = mongoose.model('InventoryMovement', inventoryMovementSchema);
