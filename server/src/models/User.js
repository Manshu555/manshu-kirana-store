import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';
import { coordinatesSchema } from './geoSchema.js';

const BCRYPT_ROUNDS = 12;
export const ADDRESS_MAX = 10;

const addressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, maxlength: 30, default: 'Home', set: cleanText },
    name: { type: String, required: true, minlength: 2, maxlength: 60, set: cleanText },
    phone: {
      type: String,
      required: true,
      trim: true,
      match: [/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'],
    },
    line1: { type: String, required: true, minlength: 3, maxlength: 160, set: cleanText },
    line2: { type: String, maxlength: 160, default: '', set: cleanText },
    landmark: { type: String, maxlength: 120, default: '', set: cleanText },
    city: { type: String, required: true, minlength: 2, maxlength: 60, set: cleanText },
    pincode: { type: String, required: true, trim: true, match: [/^\d{6}$/, 'Enter a valid 6-digit pincode'] },
    coordinates: { type: coordinatesSchema, default: null },
    formattedAddress: { type: String, maxlength: 300, default: '', set: cleanText },
    deliveryInstructions: { type: String, maxlength: 200, default: '', set: cleanMultiline },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true, timestamps: false },
);

const preferencesSchema = new mongoose.Schema(
  {
    language: { type: String, enum: ['en', 'hi'], default: 'en' },
    largeText: { type: Boolean, default: false },
    audioHints: { type: Boolean, default: false },
    visualMode: { type: Boolean, default: false },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, minlength: 2, maxlength: 60, set: cleanText },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    phone: {
      type: String,
      trim: true,
      match: [/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'],
      unique: true,
      sparse: true,
    },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ['customer', 'delivery', 'admin'], default: 'customer' },
    customerType: { type: String, enum: ['retail', 'wholesale'], default: 'retail' },
    isActive: { type: Boolean, default: true },
    whatsappOptIn: {
      granted: { type: Boolean, default: false },
      at: { type: Date, default: null },
      source: { type: String, default: '' },
    },
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lockUntil: { type: Date, default: null },
    resetPasswordTokenHash: { type: String, default: null, select: false },
    resetPasswordExpires: { type: Date, default: null, select: false },
    refreshTokenVersion: { type: Number, default: 0, min: 0 },
    preferences: { type: preferencesSchema, default: () => ({}) },
    addresses: {
      type: [addressSchema],
      default: [],
      validate: [
        (list) => Array.isArray(list) && list.length <= ADDRESS_MAX,
        `You can save up to ${ADDRESS_MAX} addresses`,
      ],
    },
  },
  { timestamps: true },
);

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(String(candidate ?? ''), this.password);
};

userSchema.methods.toPublicDTO = function toPublicDTO() {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    phone: this.phone || null,
    role: this.role,
    customerType: this.customerType || 'retail',
    whatsappOptIn: Boolean(this.whatsappOptIn?.granted),
    preferences: {
      language: this.preferences?.language || 'en',
      largeText: Boolean(this.preferences?.largeText),
      audioHints: Boolean(this.preferences?.audioHints),
      visualMode: Boolean(this.preferences?.visualMode),
    },
  };
};

export const User = mongoose.model('User', userSchema);
