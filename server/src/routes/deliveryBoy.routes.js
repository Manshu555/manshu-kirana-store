import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { checkOrigin, deliveryOrAdminOnly, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  deliverOrderByBoy,
  listDeliveryBoyOrders,
  startOrderDeliveryByBoy,
} from '../services/deliveryBoy.service.js';

const router = Router();

const orderRefParam = z.object({
  id: z.string().trim().min(3).max(40),
});

const deliverBodySchema = z
  .object({
    paymentMode: z.enum(['cash', 'upi_qr']).nullable().optional(),
    collectionNote: z.string().trim().max(120).optional().default(''),
    otp: z.string().trim().max(8).nullable().optional().default(''),
  })
  .strict();

const writeLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.isProd ? 60 : 10_000,
  keyGenerator: (req) => `deliv:${req.user?._id ?? 'none'}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many updates. Please wait a moment.' },
});

router.use(protect, deliveryOrAdminOnly, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/orders', async (_req, res) => {
  const data = await listDeliveryBoyOrders();
  res.json({ success: true, data });
});

router.post(
  '/orders/:id/out-for-delivery',
  checkOrigin,
  writeLimiter,
  validate({ params: orderRefParam }),
  async (req, res) => {
    const order = await startOrderDeliveryByBoy(req.valid.params.id, req.user);
    res.json({ success: true, data: { order } });
  },
);

router.post(
  '/orders/:id/deliver',
  checkOrigin,
  writeLimiter,
  validate({ params: orderRefParam, body: deliverBodySchema }),
  async (req, res) => {
    const order = await deliverOrderByBoy(req.valid.params.id, req.valid.body, req.user);
    res.json({ success: true, data: { order } });
  },
);

export default router;
