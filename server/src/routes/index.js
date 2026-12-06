import { Router } from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { optionalProtect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { homeSections, listCategories } from '../controllers/catalog.controller.js';
import { getProduct, lineQuote, listProducts, listReviews, suggest, SORT_KEYS } from '../controllers/products.controller.js';
import { checkDelivery, checkLocation, publicSettings, storeSlots, storeStatus } from '../controllers/store.controller.js';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import cartRoutes from './cart.routes.js';
import wishlistRoutes from './wishlist.routes.js';
import ordersRoutes from './orders.routes.js';
import paymentRoutes from './payment.routes.js';
import adminRoutes from './admin.routes.js';
import wholesaleRoutes from './wholesale.routes.js';
import telegramRoutes from './telegram.routes.js';
import driverRoutes from './driver.routes.js';
import deliveryBoyRoutes from './deliveryBoy.routes.js';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      time: new Date().toISOString(),
    },
  });
});

router.get('/categories', listCategories);
router.get('/products/sections/home', optionalProtect, homeSections);

const csv = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean).slice(0, 20));
const rupeesToPaise = z.coerce.number().min(0).max(1e6).transform((r) => Math.round(r * 100));

router.get(
  '/products',
  optionalProtect,
  validate({
    query: z.object({
      category: z.string().trim().toLowerCase().max(80).optional(),
      q: z.string().trim().max(60).optional(),
      brand: csv.optional(),
      ids: csv.pipe(z.array(z.string().regex(/^[a-f\d]{24}$/i, 'Invalid product id')).max(60)).optional(),
      minPrice: rupeesToPaise.optional(),
      maxPrice: rupeesToPaise.optional(),
      inStock: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
      wholesale: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
      sort: z.enum(SORT_KEYS).optional(), // default: relevance for searches, popularity otherwise
      page: z.coerce.number().int().min(1).max(500).default(1),
      limit: z.coerce.number().int().min(1).max(60).default(24),
    }),
  }),
  listProducts,
);
const slugParam = z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,100}$/, 'Invalid product') });
router.get('/products/:slug', optionalProtect, validate({ params: slugParam }), getProduct);
router.get(
  '/products/:slug/reviews',
  validate({
    params: slugParam,
    query: z.object({
      page: z.coerce.number().int().min(1).max(200).default(1),
      limit: z.coerce.number().int().min(1).max(20).default(5),
    }),
  }),
  listReviews,
);
router.get('/search/suggest', validate({ query: z.object({ q: z.string().max(60).default('') }) }), suggest);
router.get('/settings/public', publicSettings);
router.get('/store/status', storeStatus);
router.get(
  '/store/slots',
  validate({
    query: z.object({
      method: z.enum(['home_delivery', 'store_pickup']).optional().default('home_delivery'),
      pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode').optional(),
    }),
  }),
  storeSlots,
);
router.get(
  '/delivery/check',
  validate({ query: z.object({ pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode') }) }),
  checkDelivery,
);
// Map preview only ("you are 7.2 km away"); orders are checked again against the saved address pin.
router.get(
  '/delivery/check-location',
  validate({
    query: z
      .object({
        lat: z.coerce.number().finite().min(-90).max(90),
        lng: z.coerce.number().finite().min(-180).max(180),
      })
      .refine((c) => !(c.lat === 0 && c.lng === 0), { message: 'Invalid map location' }),
  }),
  checkLocation,
);

const lineQuoteLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 1000 : 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
});

router.post(
  '/cart/line-quote',
  lineQuoteLimiter,
  optionalProtect,
  validate({
    body: z.object({
      variantId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid variant id'),
      qty: z.any(),
      mode: z.enum(['retail', 'wholesale']).optional().default('retail'),
    }),
  }),
  lineQuote,
);

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/cart', cartRoutes);
router.use('/wholesale', wholesaleRoutes);
router.use('/wishlist', wishlistRoutes);
router.use('/orders', ordersRoutes);
router.use('/payments', paymentRoutes);
router.use('/driver', driverRoutes); // Telegram Mini App for delivery people (bearer driver token)
router.use('/delivery-boy', deliveryBoyRoutes); // Scoped web portal for role=delivery (or admin)
router.use('/telegram', telegramRoutes); // delivery bot webhook (secret header)
router.use('/admin', adminRoutes); // Phase 6: protect + adminOnly for every /admin path

export default router;
