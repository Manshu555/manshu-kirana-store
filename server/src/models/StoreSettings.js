import mongoose from 'mongoose';

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const hoursSchema = new mongoose.Schema(
  {
    day: { type: String, enum: DAYS, required: true },
    open: { type: String, match: timeRe, default: '07:00' },
    close: { type: String, match: timeRe, default: '22:00' },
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
  },
  { timestamps: true },
);

storeSettingsSchema.statics.get = async function get() {
  let doc = await this.findById('store');
  if (!doc) doc = await this.create({ _id: 'store' });
  return doc;
};

export const DAY_KEYS = DAYS;
export const StoreSettings = mongoose.model('StoreSettings', storeSettingsSchema);
