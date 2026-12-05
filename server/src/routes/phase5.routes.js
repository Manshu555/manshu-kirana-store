import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { env } from '../config/env.js';
import { adminOnly, checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ADMIN_REASONS, MOVEMENT_REASONS } from '../models/InventoryMovement.js';
import { adjustStock, listMovements, lowStock, productStock, verifyInventory } from '../controllers/inventory.controller.js';
import { issueTicket } from '../realtime/ticket.js';
import { createReview } from '../services/review.service.js';

/**
 * Phase 5 routes (inventory, realtime tickets, reviews), mounted under /api/v1 in app.js
 * *before* the Phase 1–4 router. Kept in their own file while Phase 4 is edited in
 * parallel (routes/index.js belongs to Phase 4 right now); at integration time these
 * mounts can move into routes/index.js unchanged. Mounting first matters for
 * GET /products/stock, which would otherwise be captured by GET /products/:slug.
 */

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const csvIds = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(objectId).min(1).max(60));

// ---- stock polling fallback (§13) ----
router.get('/products/stock', validate({ query: z.object({ ids: csvIds }) }), productStock);

// ---- realtime ticket (§13) ----
const ticketLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.isProd ? 20 : 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' },
});
router.post('/realtime/ticket', ticketLimiter, protect, checkOrigin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: issueTicket(req.user) });
});

// ---- reviews (§4 Review, §6) ----
const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.isProd ? 10 : 200,
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : `ip:${ipKeyGenerator(req.ip)}`),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many reviews. Please try again later.' },
});
router.post(
  '/products/:id/reviews',
  protect,
  checkOrigin,
  reviewLimiter,
  validate({
    params: z.object({ id: objectId }),
    body: z
      .object({
        rating: z.number().int().min(1).max(5),
        title: z.string().max(100).optional().default(''),
        comment: z.string().max(1000).optional().default(''),
      })
      .strict(),
  }),
  async (req, res) => {
    const review = await createReview(req.user, req.valid.params.id, req.valid.body);
    res.status(201).json({ success: true, data: review });
  },
);

// ---- admin inventory (§6 Admin – inventory) ----
const admin = Router();
admin.use(protect, adminOnly);

const stockValue = z.union([z.number().int().safe(), z.string().trim().min(1).max(30)]);
admin.post(
  '/adjust',
  checkOrigin,
  validate({
    body: z
      .object({
        variantId: objectId,
        delta: stockValue.optional(),
        setTo: stockValue.optional(),
        reason: z.enum(ADMIN_REASONS),
        note: z.string().trim().max(500).optional().default(''),
        idempotencyKey: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_:-]+$/).optional(),
      })
      .strict(),
  }),
  adjustStock,
);
admin.get(
  '/movements',
  validate({
    query: z.object({
      product: objectId.optional(),
      variantId: objectId.optional(),
      sku: z.string().trim().max(40).optional(),
      reason: z.enum(MOVEMENT_REASONS).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  }),
  listMovements,
);
admin.get(
  '/low-stock',
  validate({
    query: z.object({
      limit: z.coerce.number().int().min(1).max(LIMITS.LINES_MAX * 5).default(200),
      includeOutOfStock: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
    }),
  }),
  lowStock,
);
admin.get('/verify', validate({ query: z.object({ variantId: objectId.optional() }) }), verifyInventory);

router.use('/admin/inventory', admin);

export default router;
