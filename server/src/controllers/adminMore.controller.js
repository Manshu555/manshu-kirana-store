import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { DAY_KEYS } from '../models/StoreSettings.js';
import { isValidCoordinates } from '@mks/shared/geo';
import { MAX_DELIVERY_RADIUS_KM, MIN_DELIVERY_RADIUS_KM } from '../models/geoSchema.js';
import {
  createAdminDeliveryBoy,
  generateAdminCustomerResetLink,
  getAdminCustomer,
  listAdminCustomers,
  setAdminUserDeliveryRole,
} from '../services/adminCustomers.service.js';
import {
  createAdminCoupon,
  deleteAdminCoupon,
  listAdminCoupons,
  updateAdminCoupon,
  validateCouponForOrder,
} from '../services/coupon.service.js';
import {
  acceptLaunchChecklist,
  getAdminSettings,
  pauseStoreOrders,
  resumeStoreOrders,
  setStoreMode,
  updateAdminSettings,
} from '../services/adminSettings.service.js';
import { objectId } from '../validators/adminProducts.validators.js';

// ---- Customers ----
export const listCustomersQuerySchema = z.object({
  q: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function listCustomersAdmin(req, res) {
  const data = await listAdminCustomers(req.valid.query);
  res.json({ success: true, data });
}

export async function getCustomerAdmin(req, res) {
  const data = await getAdminCustomer(req.valid.params.id);
  res.json({ success: true, data });
}

export async function createCustomerResetLinkAdmin(req, res) {
  const data = await generateAdminCustomerResetLink(req.valid.params.id);
  res.json({ success: true, data });
}

export const customerRoleBodySchema = z
  .object({
    role: z.enum(['customer', 'delivery']),
  })
  .strict();

export async function setCustomerRoleAdmin(req, res) {
  const customer = await setAdminUserDeliveryRole(req.valid.params.id, req.valid.body.role);
  res.json({ success: true, data: { customer } });
}

export const createDeliveryBoyBodySchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    email: z.string().trim().email().max(120),
    phone: z
      .union([z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'), z.literal('')])
      .optional()
      .transform((v) => v || undefined),
    password: z.string().min(8).max(100),
  })
  .strict();

export async function createDeliveryBoyAdmin(req, res) {
  const customer = await createAdminDeliveryBoy(req.valid.body);
  res.status(201).json({ success: true, data: { customer } });
}

// ---- Coupons ----
export const upsertCouponBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may contain letters, numbers, underscores, and hyphens'),
    description: z.string().trim().max(200).optional().default(''),
    type: z.enum(['percent', 'flat']),
    value: z.number().int().min(1).max(LIMITS.PACK_PRICE_MAX),
    maxDiscount: z.number().int().min(1).max(LIMITS.PACK_PRICE_MAX).nullable().optional().default(null),
    minOrderValue: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional().default(0),
    validFrom: z.coerce.date(),
    validTo: z.coerce.date(),
    usageLimit: z.number().int().min(0).max(1_000_000).optional().default(0),
    perUserLimit: z.number().int().min(0).max(1000).optional().default(1),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const validateCouponBodySchema = z
  .object({
    code: z.string().trim().min(1).max(30),
    itemsTotalPaise: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX),
    userId: objectId.optional(),
  })
  .strict();

export async function listCouponsAdmin(_req, res) {
  const items = await listAdminCoupons();
  res.json({ success: true, data: { items } });
}

export async function createCouponAdmin(req, res) {
  const coupon = await createAdminCoupon(req.valid.body);
  res.status(201).json({ success: true, data: { coupon } });
}

export async function updateCouponAdmin(req, res) {
  const coupon = await updateAdminCoupon(req.valid.params.id, req.valid.body);
  res.json({ success: true, data: { coupon } });
}

export async function deleteCouponAdmin(req, res) {
  const data = await deleteAdminCoupon(req.valid.params.id);
  res.json({ success: true, data });
}

export async function validateCouponAdmin(req, res) {
  const data = await validateCouponForOrder(req.valid.body);
  res.json({ success: true, data });
}

// ---- Settings & store ops ----
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const dayEnum = z.enum(DAY_KEYS);

const windowInputSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  start: z.string().regex(timeRe),
  end: z.string().regex(timeRe),
  days: z.array(dayEnum).default([...DAY_KEYS]),
  cutoffMinutes: z.number().int().min(0).max(1440).default(60),
  capacity: z.number().int().min(0).max(10_000).default(0),
  isActive: z.boolean().default(true),
});

export const updateSettingsBodySchema = z
  .object({
    storeName: z.string().trim().min(2).max(100),
    tagline: z.string().trim().max(200).optional().default(''),
    storeNameHi: z.string().trim().max(100).optional().default(''),
    taglineHi: z.string().trim().max(200).optional().default(''),
    defaultLanguage: z.enum(['en', 'hi']).optional(),
    showFirstVisitLanguagePrompt: z.boolean().optional(),
    showSecondLanguageOnTiles: z.boolean().optional(),
    contactPhone: z.string().trim().max(30).optional().default(''),
    whatsappNumber: z.string().trim().max(30).optional().default(''),
    email: z.string().trim().max(120).optional().default(''),
    address: z.string().trim().max(300).optional().default(''),
    city: z.string().trim().max(80).optional().default(''),
    mapLink: z.string().trim().max(400).optional().default(''),
    mode: z.enum(['auto', 'force_open', 'force_closed']).optional(),
    ordersPaused: z.boolean().optional(),
    pauseMessage: z.string().trim().max(240).optional().default(''),
    pauseMessageHi: z.string().trim().max(240).optional().default(''),
    pausedUntil: z.coerce.date().nullable().optional(),
    businessHours: z
      .array(
        z.object({
          day: dayEnum,
          open: z.string().regex(timeRe),
          close: z.string().regex(timeRe),
          closed: z.boolean().default(false),
        }),
      )
      .optional(),
    closedDates: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(120).default('') })).optional(),
    deliveryEnabled: z.boolean().optional(),
    // Delivery geofence (admin only: this router is behind protect + adminOnly on the server)
    storeCoordinates: z
      .object({ lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180) })
      .strict()
      .refine((c) => isValidCoordinates(c), { message: 'Invalid store location' })
      .nullable()
      .optional(),
    deliveryRadiusKm: z.number().finite().min(MIN_DELIVERY_RADIUS_KM).max(MAX_DELIVERY_RADIUS_KM).optional(),
    geofenceEnabled: z.boolean().optional(),
    // Delivery routes: whole object (optimisation goal + integer-paise cost rates)
    routing: z
      .object({
        objective: z.enum(['distance', 'duration', 'cost']),
        costPerKmPaise: z.number().int().min(0).max(100_000),
        costPerHourPaise: z.number().int().min(0).max(1_000_000),
        staleLocationMinutes: z.number().int().min(1).max(120),
      })
      .strict()
      .optional(),
    deliveryDays: z.array(dayEnum).optional(),
    deliveryBlackoutDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    acceptOrdersWhenClosed: z.boolean().optional(),
    deliveryWindows: z.array(windowInputSchema).optional(),
    maxDaysAhead: z.number().int().min(0).max(7).optional(),
    deliveryFee: z.number().int().min(0).max(LIMITS.FEE_MAX).optional(),
    freeDeliveryAbove: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional(),
    minOrderAmount: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional(),
    deliveryPincodes: z
      .array(
        z.object({
          pincode: z.string().regex(/^\d{6}$/),
          area: z.string().trim().max(100).default(''),
          fee: z.number().int().min(0).max(LIMITS.FEE_MAX).nullable().optional().default(null),
          isActive: z.boolean().default(true),
        }),
      )
      .optional(),
    pickupEnabled: z.boolean().optional(),
    pickupInstructions: z.string().trim().max(300).optional().default(''),
    pickupInstructionsHi: z.string().trim().max(300).optional().default(''),
    pickupAddress: z.string().trim().max(300).optional().default(''),
    pickupWindows: z.array(windowInputSchema).optional(),
    codEnabled: z.boolean().optional(),
    codMaxAmount: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional(),
    onlinePaymentEnabled: z.boolean().optional(),
    paymentTimeoutMinutes: z.number().int().min(5).max(120).optional(),
    upiCheckoutEnabled: z.boolean().optional(),
    upiId: z
      .string()
      .trim()
      .max(100)
      .regex(/^$|^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,32}$/, 'Enter a valid UPI ID (e.g. name@okaxis)')
      .optional()
      .default(''),
    upiPayeeName: z.string().trim().max(100).optional().default(''),
    upiQrUrl: z
      .string()
      .trim()
      .max(400)
      .regex(/^$|^https?:\/\/\S+|^\/\S+$/, 'Must be an http(s) or relative image URL')
      .optional()
      .default(''),
    defaultLowStockThreshold: z.number().int().min(0).max(LIMITS.STOCK_MAX).optional(),
    defaultLooseLowStock: z
      .object({
        g: z.number().int().min(0).max(LIMITS.STOCK_MAX),
        ml: z.number().int().min(0).max(LIMITS.STOCK_MAX),
        piece: z.number().int().min(0).max(LIMITS.STOCK_MAX),
      })
      .optional(),
    hindiFuzzySearchEnabled: z.boolean().optional(),
    requireWholesaleApproval: z.boolean().optional(),
    deploymentStage: z.enum(['development', 'pilot', 'production']).optional(),
  })
  .strict();

export const acceptLaunchBodySchema = z
  .object({
    stage: z.enum(['pilot', 'production']).default('pilot'),
    docVersion: z.string().trim().min(1).max(40).default('Rev 3.1'),
    confirmed: z.literal(true),
  })
  .strict();

export const pauseStoreBodySchema = z
  .object({
    message: z.string().trim().max(240).optional().default(''),
    messageHi: z.string().trim().max(240).optional().default(''),
    until: z.coerce.date().nullable().optional().default(null),
  })
  .strict();

export const modeStoreBodySchema = z
  .object({
    mode: z.enum(['auto', 'force_open', 'force_closed']),
  })
  .strict();

export async function getSettingsAdmin(_req, res) {
  const settings = await getAdminSettings();
  res.json({ success: true, data: { settings } });
}

export async function updateSettingsAdmin(req, res) {
  const settings = await updateAdminSettings(req.valid.body);
  res.json({ success: true, data: { settings } });
}

export async function pauseStoreAdmin(req, res) {
  const settings = await pauseStoreOrders(req.valid.body);
  res.json({ success: true, data: { settings } });
}

export async function resumeStoreAdmin(_req, res) {
  const settings = await resumeStoreOrders();
  res.json({ success: true, data: { settings } });
}

export async function modeStoreAdmin(req, res) {
  const settings = await setStoreMode(req.valid.body);
  res.json({ success: true, data: { settings } });
}

export async function acceptLaunchAdmin(req, res) {
  const settings = await acceptLaunchChecklist(req.valid.body, req.user);
  res.json({ success: true, data: { settings } });
}
