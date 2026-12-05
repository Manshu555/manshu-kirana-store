import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { homeSections, listCategories } from '../controllers/catalog.controller.js';
import { getProduct, listProducts, listReviews, suggest, SORT_KEYS } from '../controllers/products.controller.js';
import { checkDelivery, publicSettings, storeStatus } from '../controllers/store.controller.js';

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
router.get('/products/sections/home', homeSections);

const csv = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean).slice(0, 20));
const rupeesToPaise = z.coerce.number().min(0).max(1e6).transform((r) => Math.round(r * 100));

router.get(
  '/products',
  validate({
    query: z.object({
      category: z.string().trim().toLowerCase().max(80).optional(),
      q: z.string().trim().max(60).optional(),
      brand: csv.optional(),
      ids: csv.pipe(z.array(z.string().regex(/^[a-f\d]{24}$/i, 'Invalid product id')).max(60)).optional(),
      minPrice: rupeesToPaise.optional(),
      maxPrice: rupeesToPaise.optional(),
      inStock: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
      sort: z.enum(SORT_KEYS).optional(), // default: relevance for searches, popularity otherwise
      page: z.coerce.number().int().min(1).max(500).default(1),
      limit: z.coerce.number().int().min(1).max(60).default(24),
    }),
  }),
  listProducts,
);
const slugParam = z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,100}$/, 'Invalid product') });
router.get('/products/:slug', validate({ params: slugParam }), getProduct);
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
  '/delivery/check',
  validate({ query: z.object({ pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode') }) }),
  checkDelivery,
);

export default router;
