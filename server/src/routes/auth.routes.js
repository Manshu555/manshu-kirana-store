import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';
import { checkOrigin, protect } from '../middleware/auth.js';
import { forgot, login, logout, me, refresh, register, reset, session } from '../controllers/auth.controller.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProd ? 10 : 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many attempts. Please wait 15 minutes and try again.' },
});

const preferencesSchema = z
  .object({
    language: z.enum(['en', 'hi']).optional(),
    largeText: z.boolean().optional(),
    audioHints: z.boolean().optional(),
    visualMode: z.boolean().optional(),
  })
  .optional();

const phoneField = z
  .union([z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'), z.literal('')])
  .optional()
  .transform((v) => v || undefined);

router.post(
  '/register',
  authLimiter,
  checkOrigin,
  validate({
    body: z.object({
      name: z.string().trim().min(2).max(60),
      email: z.string().trim().email().max(120),
      phone: phoneField,
      password: z.string().min(8).max(100),
      preferences: preferencesSchema,
    }),
  }),
  register,
);

router.post(
  '/login',
  authLimiter,
  checkOrigin,
  validate({
    body: z.object({
      email: z.string().trim().email().max(120),
      password: z.string().min(1).max(100),
    }),
  }),
  login,
);

router.post(
  '/logout',
  checkOrigin,
  validate({
    body: z.object({ allDevices: z.boolean().optional() }).optional(),
  }),
  logout,
);

router.post('/refresh', checkOrigin, refresh);

router.post(
  '/forgot-password',
  authLimiter,
  checkOrigin,
  validate({
    body: z.object({ email: z.string().trim().email().max(120) }),
  }),
  forgot,
);

router.post(
  '/reset-password/:token',
  authLimiter,
  checkOrigin,
  validate({
    params: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid reset token') }),
    body: z.object({ password: z.string().min(8).max(100) }),
  }),
  reset,
);

router.get('/session', session);
router.get('/me', protect, me);

export default router;
