import mongoose from 'mongoose';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';

export const WHOLESALE_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'suspended']);
export const WHOLESALE_BUSINESS_TYPES = Object.freeze([
  'kirana',
  'hotel_restaurant',
  'caterer',
  'office',
  'event',
  'retailer',
  'other',
]);

export const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const auditEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: WHOLESALE_STATUSES, default: null },
    note: { type: String, trim: true, maxlength: 400, default: '' },
    amountDelta: { type: Number, default: 0 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorType: { type: String, enum: ['customer', 'admin', 'system'], default: 'system' },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const wholesaleAccountSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    businessName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120, set: cleanText },
    contactPerson: { type: String, required: true, trim: true, minlength: 2, maxlength: 80, set: cleanText },
    phone: {
      type: String,
      required: true,
      trim: true,
      match: [/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'],
    },
    businessAddress: { type: String, required: true, trim: true, minlength: 5, maxlength: 240, set: cleanMultiline },
    pincode: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{6}$/, 'Enter a valid 6-digit pincode'],
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 15,
      default: '',
      validate: {
        validator: (v) => !v || GSTIN_REGEX.test(v),
        message: 'Enter a valid 15-character GSTIN or leave blank',
      },
    },
    businessType: { type: String, enum: WHOLESALE_BUSINESS_TYPES, default: 'kirana' },
    status: { type: String, enum: WHOLESALE_STATUSES, default: 'pending' },
    adminNote: { type: String, trim: true, maxlength: 400, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    // Credit / postpaid terms strictly disabled by default (Requirement §7, §16)
    paymentTerms: {
      allowPostpaid: { type: Boolean, default: false },
      creditLimit: { type: Number, default: 0, min: 0 },
      outstandingBalance: { type: Number, default: 0, min: 0 },
      dueDays: { type: Number, default: 0, min: 0, max: 90 },
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      approvedAt: { type: Date, default: null },
    },
    auditHistory: { type: [auditEntrySchema], default: [] },
  },
  { timestamps: true },
);

wholesaleAccountSchema.index({ status: 1, createdAt: -1 });
wholesaleAccountSchema.index({ businessName: 1 });

export const WholesaleAccount = mongoose.model('WholesaleAccount', wholesaleAccountSchema);
