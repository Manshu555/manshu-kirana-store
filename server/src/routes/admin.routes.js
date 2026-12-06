import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { adminOnly, checkOrigin, protect } from '../middleware/auth.js';
import {
  cancelRouteAdmin,
  createDeliveryPersonAdmin,
  deliveryPersonLinkCodeAdmin,
  createRouteAdmin,
  createRouteBodySchema,
  deliveryPersonBodySchema,
  deliveryPersonPatchSchema,
  eligibleOrdersAdmin,
  eligibleOrdersQuerySchema,
  getRouteAdminCtrl,
  listDeliveryPersonsAdmin,
  listRoutesAdmin,
  listRoutesQuerySchema,
  previewRouteAdmin,
  previewRouteBodySchema,
  recalculateRouteAdmin,
  routeRefParam,
  updateDeliveryPersonAdmin,
} from '../controllers/adminDeliveryRoutes.controller.js';
import {
  cashOverviewAdmin,
  cashOverviewQuerySchema,
  confirmSettlementAdmin,
  createAdjustmentAdmin,
  createAdjustmentBodySchema,
  createSettlementBodySchema,
  driverCashLedgerAdmin,
  driverLedgerQuerySchema,
  exportCashCsvAdmin,
} from '../controllers/adminCash.controller.js';
import {
  getWholesaleAccountAdmin,
  listAdminWholesaleQuerySchema,
  listWholesaleAccountsAdmin,
  reviewWholesaleAccountAdmin,
  reviewWholesaleStatusBodySchema,
} from '../controllers/wholesale.controller.js';
import {
  crateBalancesAdmin,
  crateLedgerAdmin,
  crateLedgerQuerySchema,
  crateMovementBodySchema,
  recordCrateMovementAdmin,
  wholesaleOverviewAdmin,
  wholesaleRangeQuerySchema,
  wholesaleReportsAdmin,
} from '../controllers/adminWholesale.controller.js';
import { singleImageUpload } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { getAdminStats, STATS_RANGES } from '../services/adminStats.service.js';
import {
  createCategoryAdmin,
  deleteCategoryAdmin,
  listCategoriesAdmin,
  updateCategoryAdmin,
  upsertCategoryBodySchema,
} from '../controllers/adminCategories.controller.js';
import {
  cancelAdminOrderBodySchema,
  cancelOrderAdmin,
  rejectUpiBodySchema,
  rejectUpiPaymentAdmin,
  verifyUpiBodySchema,
  verifyUpiPaymentAdmin,
  getOrderAdmin,
  initiateRefundAdmin,
  listAdminOrdersQuerySchema,
  listOrdersAdmin,
  logOrderWhatsappAdmin,
  manualRefundAdmin,
  manualRefundBodySchema,
  orderRefParam,
  orderWhatsappLinkAdmin,
  packingQueueAdmin,
  packingQueueQuerySchema,
  patchAdminOrderStatusBodySchema,
  patchOrderPackingBodySchema,
  patchOrderStatusAdmin,
  patchPackingAdmin,
  recordCodPaymentBodySchema,
  recordOrderPaymentAdmin,
  whatsappLinkQuerySchema,
  whatsappLogBodySchema,
} from '../controllers/adminOrders.controller.js';
import {
  acceptLaunchAdmin,
  acceptLaunchBodySchema,
  createCouponAdmin,
  createCustomerResetLinkAdmin,
  createDeliveryBoyAdmin,
  createDeliveryBoyBodySchema,
  customerRoleBodySchema,
  deleteCouponAdmin,
  getCustomerAdmin,
  getSettingsAdmin,
  listCouponsAdmin,
  listCustomersAdmin,
  listCustomersQuerySchema,
  modeStoreAdmin,
  modeStoreBodySchema,
  pauseStoreAdmin,
  pauseStoreBodySchema,
  resumeStoreAdmin,
  setCustomerRoleAdmin,
  updateCouponAdmin,
  updateSettingsAdmin,
  updateSettingsBodySchema,
  upsertCouponBodySchema,
  validateCouponAdmin,
  validateCouponBodySchema,
} from '../controllers/adminMore.controller.js';
import {
  applyImportAdmin,
  applyImportBodySchema,
  downloadImportErrorsAdmin,
  downloadTemplateAdmin,
  exportMovementsAdmin,
  exportOrdersAdmin,
  exportProductsAdmin,
  getImportJobAdmin,
  previewImportAdmin,
  singleSheetUpload,
} from '../controllers/adminImportExport.controller.js';
import {
  createProductAdmin,
  getProductAdmin,
  listProductsAdmin,
  patchProductStatusAdmin,
  patchVariantPriceAdmin,
  patchVariantStockAdmin,
  previewLoosePriceAdmin,
  updateProductAdmin,
  uploadImageAdmin,
} from '../controllers/adminProducts.controller.js';
import {
  listAdminProductsQuerySchema,
  objectId,
  patchProductStatusBodySchema,
  patchVariantPriceBodySchema,
  patchVariantStockBodySchema,
  previewLoosePriceBodySchema,
  upsertAdminProductBodySchema,
} from '../validators/adminProducts.validators.js';

/**
 * Phase 6 admin API, mounted at /api/v1/admin (routes/index.js).
 *
 * Security boundary (ARCHITECTURE.md §15): `protect` + `adminOnly` run once here for every path under
 * /admin, including paths that do not exist (unknown admin paths answer 401/403, never 404, so the API
 * does not reveal which admin routes exist). The client's AdminRoute is only a convenience.
 * Every new admin route must be added to this router (or another router that applies the same guard);
 * tests/phase6.adminAuth.test.js walks the whole app and fails on any /admin route that does not answer
 * 401 without a session and 403 for a customer.
 *
 * State-changing admin routes added in later sections must also use `checkOrigin` and `adminWriteLimiter`.
 * The Phase 5 inventory routes (/admin/inventory/*) keep their own identical guard in phase5.routes.js.
 */

const router = Router();

// Per-admin limits: generous for one shopkeeper, but they stop a stolen session from scraping or hammering.
const keyByUser = (req) => `admin:${req.user?._id ?? 'none'}`;
const adminReadLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.isProd ? 300 : 10_000,
  keyGenerator: keyByUser,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' },
});
export const adminWriteLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.isProd ? 60 : 10_000,
  keyGenerator: keyByUser,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many changes in a short time. Please wait a moment.' },
});

router.use(protect, adminOnly, adminReadLimiter, (_req, res, next) => {
  // Admin data is per-session and changes constantly: never cache it in a browser or proxy.
  res.set('Cache-Control', 'no-store');
  next();
});

// ---- 6.1 overview ----
router.get(
  '/stats',
  validate({ query: z.object({ range: z.enum(Object.keys(STATS_RANGES)).default('today') }).strict() }),
  async (req, res) => {
    const data = await getAdminStats({ range: req.valid.query.range });
    res.json({ success: true, data });
  },
);

// ---- 6.2 products & image uploads ----
router.get('/products', validate({ query: listAdminProductsQuerySchema }), listProductsAdmin);
router.post('/products/preview-price', checkOrigin, validate({ body: previewLoosePriceBodySchema }), previewLoosePriceAdmin);
router.get('/products/:id', validate({ params: z.object({ id: objectId }) }), getProductAdmin);
router.post('/products', checkOrigin, adminWriteLimiter, validate({ body: upsertAdminProductBodySchema }), createProductAdmin);
router.put(
  '/products/:id',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: upsertAdminProductBodySchema }),
  updateProductAdmin,
);
router.patch(
  '/products/:id/status',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: patchProductStatusBodySchema }),
  patchProductStatusAdmin,
);
router.patch(
  '/products/:id/variants/:variantId/price',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId, variantId: objectId }), body: patchVariantPriceBodySchema }),
  patchVariantPriceAdmin,
);
router.patch(
  '/products/:id/variants/:variantId/stock',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId, variantId: objectId }), body: patchVariantStockBodySchema }),
  patchVariantStockAdmin,
);
router.post('/uploads/image', checkOrigin, adminWriteLimiter, singleImageUpload('image'), uploadImageAdmin);

// ---- 6.3 categories ----
router.get('/categories', listCategoriesAdmin);
router.post('/categories', checkOrigin, adminWriteLimiter, validate({ body: upsertCategoryBodySchema }), createCategoryAdmin);
router.put(
  '/categories/:id',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: upsertCategoryBodySchema }),
  updateCategoryAdmin,
);
router.delete('/categories/:id', checkOrigin, adminWriteLimiter, validate({ params: z.object({ id: objectId }) }), deleteCategoryAdmin);

// ---- 6.5 orders & 6.11 WhatsApp links ----
router.get('/orders', validate({ query: listAdminOrdersQuerySchema }), listOrdersAdmin);
router.get('/orders/:id', validate({ params: orderRefParam }), getOrderAdmin);
router.patch(
  '/orders/:id/status',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: patchAdminOrderStatusBodySchema }),
  patchOrderStatusAdmin,
);
router.patch(
  '/orders/:id/payment',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: recordCodPaymentBodySchema }),
  recordOrderPaymentAdmin,
);
router.post(
  '/orders/:id/cancel',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: cancelAdminOrderBodySchema }),
  cancelOrderAdmin,
);
router.post(
  '/orders/:id/upi/verify',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: verifyUpiBodySchema }),
  verifyUpiPaymentAdmin,
);
router.post(
  '/orders/:id/upi/reject',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: rejectUpiBodySchema }),
  rejectUpiPaymentAdmin,
);
router.post('/orders/:id/refund', checkOrigin, adminWriteLimiter, validate({ params: orderRefParam }), initiateRefundAdmin);
router.post(
  '/orders/:id/refund/manual',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: manualRefundBodySchema }),
  manualRefundAdmin,
);
router.get(
  '/orders/:id/whatsapp-link',
  validate({ params: orderRefParam, query: whatsappLinkQuerySchema }),
  orderWhatsappLinkAdmin,
);
router.post(
  '/orders/:id/whatsapp-log',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: whatsappLogBodySchema }),
  logOrderWhatsappAdmin,
);

// ---- 6.6 packing queue ----
router.get('/packing-queue', validate({ query: packingQueueQuerySchema }), packingQueueAdmin);
router.patch(
  '/orders/:id/packing',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: orderRefParam, body: patchOrderPackingBodySchema }),
  patchPackingAdmin,
);

// ---- 6.7 customers ----
router.get('/customers', validate({ query: listCustomersQuerySchema }), listCustomersAdmin);
router.post(
  '/customers/delivery-boy',
  checkOrigin,
  adminWriteLimiter,
  validate({ body: createDeliveryBoyBodySchema }),
  createDeliveryBoyAdmin,
);
router.get('/customers/:id', validate({ params: z.object({ id: objectId }) }), getCustomerAdmin);
router.post(
  '/customers/:id/reset-link',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }) }),
  createCustomerResetLinkAdmin,
);
router.patch(
  '/customers/:id/role',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: customerRoleBodySchema }),
  setCustomerRoleAdmin,
);

// ---- 6.8 coupons ----
router.get('/coupons', listCouponsAdmin);
router.post('/coupons', checkOrigin, adminWriteLimiter, validate({ body: upsertCouponBodySchema }), createCouponAdmin);
router.post('/coupons/validate', checkOrigin, validate({ body: validateCouponBodySchema }), validateCouponAdmin);
router.put(
  '/coupons/:id',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: upsertCouponBodySchema }),
  updateCouponAdmin,
);
router.delete('/coupons/:id', checkOrigin, adminWriteLimiter, validate({ params: z.object({ id: objectId }) }), deleteCouponAdmin);

// ---- 6.9 settings & store ops ----
router.get('/settings', getSettingsAdmin);
router.put('/settings', checkOrigin, adminWriteLimiter, validate({ body: updateSettingsBodySchema }), updateSettingsAdmin);
router.post('/store/pause', checkOrigin, adminWriteLimiter, validate({ body: pauseStoreBodySchema }), pauseStoreAdmin);
router.post('/store/resume', checkOrigin, adminWriteLimiter, resumeStoreAdmin);
router.put('/store/mode', checkOrigin, adminWriteLimiter, validate({ body: modeStoreBodySchema }), modeStoreAdmin);
router.post('/store/accept-launch', checkOrigin, adminWriteLimiter, validate({ body: acceptLaunchBodySchema }), acceptLaunchAdmin);

// ---- 6.10 Excel/CSV import & export ----
const extParam = z.object({ ext: z.enum(['xlsx', 'csv']) });
router.get(
  '/import/templates/:type/:ext',
  validate({ params: z.object({ type: z.enum(['products', 'stock_price']), ext: z.enum(['xlsx', 'csv']) }) }),
  downloadTemplateAdmin,
);
router.post('/import/preview', checkOrigin, adminWriteLimiter, singleSheetUpload('file'), previewImportAdmin);
router.get('/import/:jobId', validate({ params: z.object({ jobId: objectId }) }), getImportJobAdmin);
router.post(
  '/import/:jobId/apply',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ jobId: objectId }), body: applyImportBodySchema }),
  applyImportAdmin,
);
router.get('/import/:jobId/errors.csv', validate({ params: z.object({ jobId: objectId }) }), downloadImportErrorsAdmin);
router.get('/export/products/:ext', validate({ params: extParam }), exportProductsAdmin);
router.get(
  '/export/orders/:ext',
  validate({
    params: extParam,
    query: z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }),
  }),
  exportOrdersAdmin,
);
router.get('/export/inventory-movements.csv', exportMovementsAdmin);

// ---- Wholesale admin accounts ----
router.get('/wholesale/accounts', validate({ query: listAdminWholesaleQuerySchema }), listWholesaleAccountsAdmin);
router.get('/wholesale/accounts/:id', validate({ params: z.object({ id: objectId }) }), getWholesaleAccountAdmin);
router.patch(
  '/wholesale/accounts/:id/status',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: reviewWholesaleStatusBodySchema }),
  reviewWholesaleAccountAdmin,
);
router.get('/wholesale/overview', validate({ query: wholesaleRangeQuerySchema }), wholesaleOverviewAdmin);
router.get('/wholesale/reports', validate({ query: wholesaleRangeQuerySchema }), wholesaleReportsAdmin);
router.get('/wholesale/crates/balances', crateBalancesAdmin);
router.get('/wholesale/crates/ledger', validate({ query: crateLedgerQuerySchema }), crateLedgerAdmin);
router.post(
  '/wholesale/crates/movements',
  checkOrigin,
  adminWriteLimiter,
  validate({ body: crateMovementBodySchema }),
  recordCrateMovementAdmin,
);

// ---- Smart delivery routes ----
router.get('/delivery-persons', listDeliveryPersonsAdmin);
router.post('/delivery-persons', checkOrigin, adminWriteLimiter, validate({ body: deliveryPersonBodySchema }), createDeliveryPersonAdmin);
router.patch(
  '/delivery-persons/:id',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }), body: deliveryPersonPatchSchema }),
  updateDeliveryPersonAdmin,
);
router.post(
  '/delivery-persons/:id/link-code',
  checkOrigin,
  adminWriteLimiter,
  validate({ params: z.object({ id: objectId }) }),
  deliveryPersonLinkCodeAdmin,
);
router.get('/routes/eligible-orders', validate({ query: eligibleOrdersQuerySchema }), eligibleOrdersAdmin);
router.post('/routes/preview', checkOrigin, adminWriteLimiter, validate({ body: previewRouteBodySchema }), previewRouteAdmin);
router.get('/routes', validate({ query: listRoutesQuerySchema }), listRoutesAdmin);
router.post('/routes', checkOrigin, adminWriteLimiter, validate({ body: createRouteBodySchema }), createRouteAdmin);
router.get('/routes/:id', validate({ params: routeRefParam }), getRouteAdminCtrl);
router.post('/routes/:id/recalculate', checkOrigin, adminWriteLimiter, validate({ params: routeRefParam }), recalculateRouteAdmin);
router.post('/routes/:id/cancel', checkOrigin, adminWriteLimiter, validate({ params: routeRefParam }), cancelRouteAdmin);

// ---- Delivery cash collection & settlements ----
router.get('/cash-collections', validate({ query: cashOverviewQuerySchema }), cashOverviewAdmin);
router.get('/cash-collections/export.csv', validate({ query: cashOverviewQuerySchema }), exportCashCsvAdmin);
router.get(
  '/cash-collections/drivers/:driverId',
  validate({ params: z.object({ driverId: objectId }), query: driverLedgerQuerySchema }),
  driverCashLedgerAdmin,
);
router.post(
  '/cash-collections/settlements',
  checkOrigin,
  adminWriteLimiter,
  validate({ body: createSettlementBodySchema }),
  confirmSettlementAdmin,
);
router.post(
  '/cash-collections/adjustments',
  checkOrigin,
  adminWriteLimiter,
  validate({ body: createAdjustmentBodySchema }),
  createAdjustmentAdmin,
);

export default router;
