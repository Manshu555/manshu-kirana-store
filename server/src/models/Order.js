import mongoose from 'mongoose';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { coordinatesSchema } from './geoSchema.js';

export const ORDER_STATUSES = [
  'pending_payment',
  'Pending',
  'Confirmed',
  'Packed',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

export const CUSTOMER_CANCEL_REASONS = [
  'changed_mind',
  'ordered_by_mistake',
  'delivery_slot_unsuitable',
  'want_to_change_items',
  'other',
];

export const ADMIN_CANCEL_REASONS = [
  'out_of_stock',
  'outside_delivery_area',
  'store_closed',
  'customer_unreachable',
  'delivery_failed',
  'suspected_fraud',
  'customer_request',
  'other',
];

export const SYSTEM_CANCEL_REASONS = ['payment_timeout', 'payment_failed'];

export const ALL_CANCEL_REASONS = [
  ...new Set([...CUSTOMER_CANCEL_REASONS, ...ADMIN_CANCEL_REASONS, ...SYSTEM_CANCEL_REASONS]),
];

const paiseField = (required = true) => ({
  type: Number,
  required,
  min: 0,
  max: LIMITS.ORDER_TOTAL_MAX * 2,
  validate: [isSafeInt, 'Money values must be safe non-negative integers in paise'],
});

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    sku: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    nameHi: { type: String, default: '' },
    variantLabel: { type: String, default: '' },
    image: { type: String, default: '' },
    kind: { type: String, enum: ['packaged', 'loose'], default: 'packaged' },
    stockUnit: { type: String, enum: ['pack', 'g', 'ml', 'piece'], required: true },
    qty: {
      type: Number,
      required: true,
      min: 1,
      validate: [isSafeInt, 'Quantity must be a positive safe integer'],
    },
    qtyLabel: { type: String, default: '' },
    qtyLabelHi: { type: String, default: '' },
    price: paiseField(),
    mrp: paiseField(),
    lineTotal: paiseField(),
    lineMrp: paiseField(),
    // Phase 5 wholesale & shared-stock snapshot fields (optional, backward-compatible)
    sellingUnit: { type: String, default: '' },
    packagingType: { type: String, default: 'unit' },
    unitsPerPack: { type: Number, default: 1, min: 1 },
    priceMode: { type: String, enum: ['retail', 'wholesale', 'tier', 'loose'], default: 'retail' },
    tierMinQty: { type: Number, default: null },
    crateDepositPerUnit: { type: Number, default: 0, min: 0 },
    crateDepositTotal: { type: Number, default: 0, min: 0 },
    stockSourceVariantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    stockSourceKind: { type: String, default: '' },
    stockSourceUnit: { type: String, default: '' },
    rate: {
      pricePaise: { type: Number },
      perQty: { type: Number },
      displayUnit: { type: String },
    },
    mrpRate: {
      pricePaise: { type: Number },
      perQty: { type: Number },
    },
  },
  { _id: false },
);

const addressSnapshotSchema = new mongoose.Schema(
  {
    label: { type: String, default: 'Home' },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String, default: '' },
    landmark: { type: String, default: '' },
    city: { type: String, required: true },
    pincode: { type: String, required: true },
    coordinates: { type: coordinatesSchema, default: null },
    distanceKm: {
      type: Number,
      default: null,
      min: [0, 'Distance cannot be negative'],
      validate: {
        validator: (v) => v == null || (typeof v === 'number' && Number.isFinite(v)),
        message: 'Distance must be a finite non-negative number',
      },
    },
    deliveryInstructions: { type: String, default: '' },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true, unique: true, trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    customerLanguage: { type: String, enum: ['en', 'hi'], default: 'en' },
    orderType: { type: String, enum: ['retail', 'wholesale'], default: 'retail' },
    wholesaleSummary: {
      type: new mongoose.Schema(
        {
          wholesaleAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'WholesaleAccount', default: null },
          businessName: { type: String, default: '' },
          gstin: { type: String, default: '' },
          notes: { type: String, default: '', maxlength: 400 },
          totalPacks: { type: Number, default: 0, min: 0 },
          crateDepositTotal: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
      default: null,
    },
    items: {
      type: [orderItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'Order must contain at least one item'],
    },
    shippingAddress: { type: addressSnapshotSchema, default: null },
    deliveryMethod: { type: String, enum: ['home_delivery', 'store_pickup'], required: true },
    pickupDetails: {
      address: { type: String, default: '' },
      instructions: { type: String, default: '' },
      instructionsHi: { type: String, default: '' },
    },
    deliverySlot: {
      date: { type: String, required: true },
      windowId: { type: String, required: true },
      label: { type: String, required: true },
      start: { type: String, default: '' },
      end: { type: String, default: '' },
    },
    deliveryBatch: {
      type: new mongoose.Schema(
        {
          date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
          cutoffTime: { type: String, default: '' },
          label: { type: String, required: true },
          start: { type: String, default: '' },
          end: { type: String, default: '' },
          placedAfterCutoff: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: null,
    },
    pricing: {
      itemsTotal: paiseField(),
      mrpTotal: paiseField(),
      couponDiscount: { ...paiseField(false), default: 0 },
      crateDepositTotal: { ...paiseField(false), default: 0 },
      deliveryFee: paiseField(),
      grandTotal: paiseField(),
    },
    coupon: {
      code: { type: String, default: null },
      discount: { type: Number, default: 0, min: 0 },
    },
    payment: {
      method: { type: String, enum: ['cod', 'razorpay', 'upi'], required: true },
      status: {
        type: String,
        enum: ['pending', 'partially_paid', 'paid', 'failed', 'partially_refunded', 'refunded'],
        default: 'pending',
      },
      razorpayOrderId: { type: String, default: null },
      razorpayPaymentId: { type: String, default: null },
      attempts: {
        type: [
          {
            paymentId: { type: String, default: null },
            razorpayOrderId: { type: String, default: null },
            status: { type: String, required: true },
            errorCode: { type: String, default: '' },
            errorDescription: { type: String, default: '' },
            at: { type: Date, default: Date.now },
          },
        ],
        default: [],
      },
      // Direct UPI to the store's own UPI ID: the customer reports the UTR, the shop checks it and confirms.
      upi: {
        verification: {
          type: String,
          enum: ['awaiting_utr', 'submitted', 'verified', 'rejected', null],
          default: null,
        },
        utr: { type: String, default: null },
        submittedAt: { type: Date, default: null },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        reviewedAt: { type: Date, default: null },
        rejectReason: { type: String, default: '', maxlength: 200 },
      },
      paidAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
      codCollected: { type: Boolean, default: false },
      collectedAmountPaise: {
        type: Number,
        default: null,
        min: 0,
        validate: {
          validator: (v) => v == null || (Number.isSafeInteger(v) && v >= 0),
          message: 'Money values must be safe non-negative integers in paise',
        },
      },
      collectionMethod: { type: String, enum: ['cash', 'upi_qr', 'online', null], default: null },
      collectedAt: { type: Date, default: null },
      collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      collectionNote: { type: String, default: '', maxlength: 120 },
    },
    deliveryOtp: {
      code: { type: String, default: null, trim: true, maxlength: 8 },
      generatedAt: { type: Date, default: null },
      verifiedAt: { type: Date, default: null },
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      attempts: { type: Number, default: 0, min: 0 },
    },
    status: { type: String, enum: ORDER_STATUSES, default: 'Pending' },
    // Active delivery route holding this order (null when not on a route). Set with an atomic
    // conditional update so an order can never be on two active routes.
    deliveryRoute: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryRoute', default: null },
    lastDeliveryFailure: {
      type: new mongoose.Schema(
        {
          reason: { type: String, required: true },
          note: { type: String, default: '', maxlength: 300 },
          at: { type: Date, required: true },
          routeId: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: null,
    },
    statusHistory: {
      type: [
        {
          status: { type: String, enum: ORDER_STATUSES, required: true },
          at: { type: Date, default: Date.now },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          actorType: { type: String, enum: ['customer', 'admin', 'system', 'delivery'], required: true },
          deliveryPerson: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPerson', default: null },
          note: { type: String, default: '' },
        },
      ],
      default: [],
    },
    cancellation: {
      reasonCode: { type: String, enum: [...ALL_CANCEL_REASONS, null], default: null },
      reasonNote: { type: String, default: '', maxlength: 400 },
      cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      actorType: { type: String, enum: ['customer', 'admin', 'system', null], default: null },
      cancelledAt: { type: Date, default: null },
    },
    stockRestoration: {
      status: { type: String, enum: ['not_required', 'restored', 'failed'], default: 'not_required' },
      restoredAt: { type: Date, default: null },
      movementIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'InventoryMovement' }],
      slotReleased: { type: Boolean, default: false },
    },
    refund: {
      status: {
        type: String,
        enum: ['not_applicable', 'pending', 'initiated', 'processed', 'failed'],
        default: 'not_applicable',
      },
      amount: { type: Number, default: 0, min: 0 },
      reference: { type: String, default: null },
      mode: { type: String, enum: ['razorpay', 'manual', null], default: null },
      initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      initiatedAt: { type: Date, default: null },
      processedAt: { type: Date, default: null },
      failureReason: { type: String, default: '' },
      confirmedVia: {
        type: String,
        enum: ['webhook', 'api_fetch', 'admin_manual_confirmation', null],
        default: null,
      },
      lateCaptureFlag: { type: Boolean, default: false },
    },
    packing: {
      packedItems: [
        {
          variantId: mongoose.Schema.Types.ObjectId,
          qty: Number,
          _id: false,
        },
      ],
      packedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      packedAt: { type: Date, default: null },
    },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 120 },
    whatsappLog: {
      type: [
        {
          status: String,
          sentVia: { type: String, enum: ['click_to_chat_link', 'cloud_api'] },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ deliveryRoute: 1 }, { partialFilterExpression: { deliveryRoute: { $type: 'objectId' } } });
orderSchema.index({ 'payment.razorpayOrderId': 1 });
// One UPI payment (UTR) can be claimed by one order only.
orderSchema.index(
  { 'payment.upi.utr': 1 },
  { unique: true, partialFilterExpression: { 'payment.upi.utr': { $type: 'string' } } },
);
orderSchema.index({ 'payment.method': 1, 'payment.upi.verification': 1 });
orderSchema.index({ 'deliverySlot.date': 1, status: 1 });
orderSchema.index({ 'deliveryBatch.date': 1, status: 1 });
orderSchema.index({ orderType: 1, status: 1, createdAt: -1 });
orderSchema.index({ 'refund.status': 1 });

export const Order = mongoose.model('Order', orderSchema);
