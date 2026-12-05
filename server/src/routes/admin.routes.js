import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { adminOnly, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { getAdminStats, STATS_RANGES } from '../services/adminStats.service.js';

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

export default router;
