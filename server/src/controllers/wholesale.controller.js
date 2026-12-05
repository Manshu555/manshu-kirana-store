import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { StoreSettings } from '../models/StoreSettings.js';
import { GSTIN_REGEX, WHOLESALE_BUSINESS_TYPES, WHOLESALE_STATUSES } from '../models/WholesaleAccount.js';
import { computeDailyBatchSchedule } from '../services/batchSchedule.service.js';
import {
  addWholesaleCartItem,
  clearWholesaleCart,
  getWholesaleCart,
  quoteWholesaleCart,
  removeWholesaleCartItem,
  setWholesaleCartItemQty,
  updateWholesaleCartNotes,
} from '../services/cart.service.js';
import { evaluateDelivery } from '../services/slot.service.js';
import { computeStoreStatus } from '../services/storeStatus.service.js';
import { getMyCrateSummary } from '../services/crateLedger.service.js';
import {
  applyWholesaleAccount,
  getAdminWholesaleAccount,
  getMyWholesaleAccount,
  listAdminWholesaleAccounts,
  reviewWholesaleAccountStatus,
} from '../services/wholesaleAccount.service.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const deliveryMethodSchema = z.enum(['home_delivery', 'store_pickup']).optional();
const pincodeSchema = z.string().trim().regex(/^\d{6}$/, 'Invalid pincode').optional();

export const applyWholesaleBodySchema = z
  .object({
    businessName: z.string().trim().min(2).max(120),
    contactPerson: z.string().trim().min(2).max(80),
    phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
    businessAddress: z.string().trim().min(5).max(240),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode'),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => !v || GSTIN_REGEX.test(v), 'Enter a valid 15-character GSTIN or leave blank')
      .optional()
      .default(''),
    businessType: z.enum(WHOLESALE_BUSINESS_TYPES).optional().default('kirana'),
  })
  .strict();

export const listAdminWholesaleQuerySchema = z.object({
  status: z.enum(WHOLESALE_STATUSES).optional(),
  q: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reviewWholesaleStatusBodySchema = z
  .object({
    status: z.enum(['approved', 'rejected', 'suspended']),
    adminNote: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const wholesaleScheduleQuerySchema = z.object({
  method: deliveryMethodSchema.default('home_delivery'),
  pincode: pincodeSchema,
});

export const wholesaleCartQuerySchema = z.object({
  deliveryMethod: deliveryMethodSchema,
  pincode: pincodeSchema,
});

export const wholesaleCartItemBodySchema = z.object({
  variantId: objectId,
  productId: objectId.optional(),
  qty: z.any(),
});

export const wholesaleCartNotesBodySchema = z.object({
  notes: z.string().trim().max(400).optional().default(''),
});

export const wholesaleCartQuoteBodySchema = z.object({
  items: z.array(wholesaleCartItemBodySchema).max(LIMITS.LINES_MAX),
  deliveryMethod: deliveryMethodSchema,
  pincode: pincodeSchema,
});

export async function getWholesaleSchedule(req, res) {
  const { method, pincode } = req.valid.query;
  const settings = await StoreSettings.get();
  const storeStatus = computeStoreStatus(settings);
  const delivery = evaluateDelivery(settings, method, pincode || null);
  const batch = computeDailyBatchSchedule(settings, { method });
  res.json({
    success: true,
    data: {
      method,
      pincode: pincode || null,
      storeStatus,
      delivery,
      batch,
    },
  });
}

export async function getWholesaleCartMe(req, res) {
  const data = await getWholesaleCart(req.user, req.valid.query);
  res.json({ success: true, data });
}

export async function postWholesaleCartItemMe(req, res) {
  const data = await addWholesaleCartItem(req.user, req.valid.body);
  res.json({ success: true, data });
}

export async function patchWholesaleCartItemMe(req, res) {
  const data = await setWholesaleCartItemQty(req.user, {
    variantId: req.valid.params.variantId,
    qty: req.valid.body.qty,
  });
  res.json({ success: true, data });
}

export async function deleteWholesaleCartItemMe(req, res) {
  const data = await removeWholesaleCartItem(req.user, req.valid.params.variantId);
  res.json({ success: true, data });
}

export async function deleteWholesaleCartMe(req, res) {
  const data = await clearWholesaleCart(req.user);
  res.json({ success: true, data });
}

export async function patchWholesaleCartNotesMe(req, res) {
  const data = await updateWholesaleCartNotes(req.user, req.valid.body.notes);
  res.json({ success: true, data });
}

export async function postWholesaleCartQuote(req, res) {
  const data = await quoteWholesaleCart(req.user, req.valid.body);
  res.json({ success: true, data });
}

export async function getWholesaleAccountMe(req, res) {
  const data = await getMyWholesaleAccount(req.user);
  res.json({ success: true, data });
}

export async function getWholesaleCratesMe(req, res) {
  const data = await getMyCrateSummary(req.user._id);
  res.json({ success: true, data });
}

export async function applyWholesaleAccountMe(req, res) {
  const data = await applyWholesaleAccount(req.user, req.valid.body);
  res.status(200).json({ success: true, data });
}

export async function listWholesaleAccountsAdmin(req, res) {
  const data = await listAdminWholesaleAccounts(req.valid.query);
  res.json({ success: true, data });
}

export async function getWholesaleAccountAdmin(req, res) {
  const account = await getAdminWholesaleAccount(req.valid.params.id);
  res.json({ success: true, data: { account } });
}

export async function reviewWholesaleAccountAdmin(req, res) {
  const account = await reviewWholesaleAccountStatus(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { account } });
}
