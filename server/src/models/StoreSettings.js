import mongoose from 'mongoose';
import {
  DEFAULT_DAILY_CUTOFF_TIME,
  DEFAULT_DAILY_DELIVERY_WINDOW,
  DEFAULT_DELIVERY_RADIUS_KM,
  MAX_DELIVERY_RADIUS_KM,
  MIN_DELIVERY_RADIUS_KM,
  coordinatesSchema,
} from './geoSchema.js';

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const dailyDeliveryWindowSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, maxlength: 80, default: DEFAULT_DAILY_DELIVERY_WINDOW.label },
    start: { type: String, match: [timeRe, 'Start time must be in HH:MM 24-hour format'], default: DEFAULT_DAILY_DELIVERY_WINDOW.start },
    end: {
      type: String,
      match: [timeRe, 'End time must be in HH:MM 24-hour format'],
      default: DEFAULT_DAILY_DELIVERY_WINDOW.end,
      validate: {
        validator(v) {
          return !this.start || !v || v > this.start;
        },
        message: 'Daily delivery window end time must be after start time',
      },
    },
  },
  { _id: false },
);

const hoursSchema = new mongoose.Schema(
  {
    day: { type: String, enum: DAYS, required: true },
    open: { type: String, match: timeRe, default: '06:00' },
    close: { type: String, match: timeRe, default: '20:00' },
    closed: { type: Boolean, default: false },
  },
  { _id: false },
);

const windowSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    label: { type: String, required: true },
    start: { type: String, match: timeRe, required: true },
    end: { type: String, match: timeRe, required: true },
    days: [{ type: String, enum: DAYS }],
    cutoffMinutes: { type: Number, default: 60, min: 0 },
    capacity: { type: Number, default: 0, min: 0 }, // 0 = unlimited
    isActive: { type: Boolean, default: true },
  },
  { _id: false },
);

const bannerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    eyebrow: String,
    title: { type: String, required: true },
    subtitle: String,
    ctaLabel: { type: String, default: 'Shop now' },
    // Hindi (Rev 3)
    eyebrowHi: String,
    titleHi: String,
    subtitleHi: String,
    ctaLabelHi: String,
    ctaLink: { type: String, default: '/products' },
    image: String,
    theme: { type: String, enum: ['green', 'saffron', 'leaf', 'cream'], default: 'green' },
    isActive: { type: Boolean, default: true },
  },
  { _id: false },
);

const storeSettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'store' }, // singleton
    storeName: { type: String, default: 'Manshu Kirana Store' },
    tagline: { type: String, default: 'Fresh groceries from your neighbourhood store' },
    storeNameHi: { type: String, default: 'मनशु किराना स्टोर' },
    taglineHi: { type: String, default: 'आपके मोहल्ले की दुकान से ताज़ा सामान' },
    // Language (Rev 3)
    defaultLanguage: { type: String, enum: ['en', 'hi'], default: 'en' },
    showFirstVisitLanguagePrompt: { type: Boolean, default: true },
    showSecondLanguageOnTiles: { type: Boolean, default: true },
    logoUrl: { type: String, default: '' },
    contactPhone: { type: String, default: '' },
    whatsappNumber: { type: String, default: '' },
    email: { type: String, default: '' },
    address: { type: String, default: '' },
    city: { type: String, default: '' },
    mapLink: { type: String, default: '' },

    // Status
    mode: { type: String, enum: ['auto', 'force_open', 'force_closed'], default: 'auto' },
    ordersPaused: { type: Boolean, default: false },
    pauseMessage: { type: String, default: '' },
    pauseMessageHi: { type: String, default: '' },
    pausedUntil: { type: Date, default: null },

    timezone: { type: String, default: 'Asia/Kolkata' },
    businessHours: { type: [hoursSchema], default: () => DAYS.map((day) => ({ day })) },
    closedDates: [{ date: String, reason: String, _id: false }], // "YYYY-MM-DD"

    // Delivery
    deliveryEnabled: { type: Boolean, default: true },
    storeCoordinates: { type: coordinatesSchema, default: null },
    // Home delivery only within deliveryRadiusKm of storeCoordinates (inactive until the store pin is saved)
    geofenceEnabled: { type: Boolean, default: true },
    deliveryRadiusKm: {
      type: Number,
      default: DEFAULT_DELIVERY_RADIUS_KM,
      min: [MIN_DELIVERY_RADIUS_KM, `Delivery radius must be at least ${MIN_DELIVERY_RADIUS_KM} km`],
      max: [MAX_DELIVERY_RADIUS_KM, `Delivery radius cannot exceed ${MAX_DELIVERY_RADIUS_KM} km`],
      validate: {
        validator: (v) => typeof v === 'number' && Number.isFinite(v),
        message: 'Delivery radius must be a valid finite number',
      },
    },
    // Delivery routes (admin-only): optimisation goal and cost rates for the estimate shown to the
    // shop. Integer paise; never added to customer totals.
    routing: {
      objective: { type: String, enum: ['distance', 'duration', 'cost'], default: 'duration' },
      costPerKmPaise: { type: Number, default: 500, min: 0, max: 100_000, validate: { validator: Number.isSafeInteger, message: 'Cost per km must be whole paise' } },
      costPerHourPaise: { type: Number, default: 0, min: 0, max: 1_000_000, validate: { validator: Number.isSafeInteger, message: 'Cost per hour must be whole paise' } },
      staleLocationMinutes: { type: Number, default: 10, min: 1, max: 120, validate: { validator: Number.isSafeInteger, message: 'Must be whole minutes' } },
    },
    dailyCutoffTime: {
      type: String,
      match: [timeRe, 'Daily cutoff time must be in HH:MM 24-hour format'],
      default: DEFAULT_DAILY_CUTOFF_TIME,
    },
    dailyDeliveryWindow: {
      type: dailyDeliveryWindowSchema,
      default: () => ({}),
    },
    deliveryDays: { type: [{ type: String, enum: DAYS }], default: () => [...DAYS] },
    deliveryBlackoutDates: [String],
    acceptOrdersWhenClosed: { type: Boolean, default: true },
    deliveryWindows: [windowSchema],
    maxDaysAhead: { type: Number, default: 2, min: 0, max: 7 },
    deliveryFee: { type: Number, default: 3000, min: 0 }, // paise
    freeDeliveryAbove: { type: Number, default: 49900, min: 0 },
    minOrderAmount: { type: Number, default: 19900, min: 0 },
    deliveryPincodes: [
      {
        pincode: { type: String, match: /^\d{6}$/ },
        area: String,
        fee: { type: Number, default: null },
        isActive: { type: Boolean, default: true },
        _id: false,
      },
    ],

    // Pickup
    pickupEnabled: { type: Boolean, default: true },
    pickupInstructions: { type: String, default: '' },
    pickupInstructionsHi: { type: String, default: '' },
    pickupAddress: { type: String, default: '' },
    pickupWindows: [windowSchema],

    // Payments
    codEnabled: { type: Boolean, default: true },
    codMaxAmount: { type: Number, default: 0 }, // 0 = no limit
    onlinePaymentEnabled: { type: Boolean, default: true },
    paymentTimeoutMinutes: { type: Number, default: 30, min: 5, max: 120 },
    // Customers can pay straight to upiId at checkout (QR / UPI app) when this is on and upiId is set.
    upiCheckoutEnabled: { type: Boolean, default: true },
    upiId: { type: String, trim: true, default: '' },
    upiPayeeName: { type: String, trim: true, default: '' },
    upiQrUrl: { type: String, trim: true, default: '' },

    // Inventory
    defaultLowStockThreshold: { type: Number, default: 5, min: 0 },
    defaultLooseLowStock: {
      g: { type: Number, default: 2000, min: 0 },
      ml: { type: Number, default: 2000, min: 0 },
      piece: { type: Number, default: 20, min: 0 },
    },
    defaultPresets: {
      g: { type: [Number], default: () => [250, 500, 750, 1000, 2000, 5000] },
      ml: { type: [Number], default: () => [250, 500, 1000, 2000] },
      piece: { type: [Number], default: () => [6, 12] },
    },
    defaultStep: {
      g: { type: Number, default: 50, min: 1 },
      ml: { type: Number, default: 50, min: 1 },
      piece: { type: Number, default: 1, min: 1 },
    },

    // Search (Rev 3.1)
    hindiFuzzySearchEnabled: { type: Boolean, default: true },

    // Wholesale settings (Phase 3)
    requireWholesaleApproval: { type: Boolean, default: true },

    // Launch stage & owner acceptance (§17.8)
    deploymentStage: { type: String, enum: ['development', 'pilot', 'production'], default: 'development' },
    launchAcceptance: {
      acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      acceptedAt: { type: Date, default: null },
      docVersion: { type: String, default: '' },
    },

    // Content
    banners: [bannerSchema],
    social: {
      instagram: { type: String, default: '' },
      facebook: { type: String, default: '' },
      youtube: { type: String, default: '' },
    },
    appliedMigrations: { type: [String], default: [] },
  },
  { timestamps: true },
);

/**
 * Standard time windows, used when the store has not configured its own. A live database is not
 * seeded, so without these its checkout would offer no delivery or pickup times at all.
 */
// One daily evening delivery run, no capacity limit. Orders until 4:59 PM go out the same evening.
export const DEFAULT_DELIVERY_WINDOWS = Object.freeze([
  { id: 'evening', label: '5:00 PM – 8:00 PM', start: '17:00', end: '20:00', days: [], cutoffMinutes: 0, capacity: 0, isActive: true },
]);
export const DEFAULT_PICKUP_WINDOWS = Object.freeze([
  { id: 'pickup-day', label: '6:00 AM – 8:00 PM', start: '06:00', end: '20:00', days: [], cutoffMinutes: 30, capacity: 0, isActive: true },
]);

/** The configured windows for a method, or the standard ones when none are configured. */
export function effectiveWindows(settings, method = 'home_delivery') {
  const own = method === 'store_pickup' ? settings?.pickupWindows : settings?.deliveryWindows;
  if (Array.isArray(own) && own.length > 0) return own;
  return method === 'store_pickup' ? DEFAULT_PICKUP_WINDOWS : DEFAULT_DELIVERY_WINDOWS;
}

storeSettingsSchema.statics.get = async function get() {
  let doc = await this.findById('store');
  if (!doc) doc = await this.create({ _id: 'store' });
  return doc;
};

export const DAY_KEYS = DAYS;
export const StoreSettings = mongoose.model('StoreSettings', storeSettingsSchema);
