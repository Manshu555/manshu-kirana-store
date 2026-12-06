import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { CUSTOMER_CANCEL_REASONS } from '../models/Order.js';
import { cancelOrder, getOrder, getOrders, postOrder } from '../controllers/order.controller.js';
import { initPayment } from '../controllers/payment.controller.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const orderIdParam = z.string().trim().min(4).max(60).regex(/^[A-Za-z0-9_-]+$/, 'Invalid order id');

const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProd ? 60 : 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many order attempts. Please wait and try again.' },
});

router.post(
  '/',
  protect,
  checkOrigin,
  createLimiter,
  validate({
    body: z
      .object({
        deliveryMethod: z.enum(['home_delivery', 'store_pickup']),
        addressId: objectId.optional().nullable(),
        orderType: z.enum(['retail', 'wholesale']).optional().default('retail'),
        slot: z
          .object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid slot date'),
            windowId: z.string().trim().min(1).max(40),
          })
          .optional()
          .nullable(),
        paymentMethod: z.enum(['cod', 'razorpay', 'upi']),
        idempotencyKey: z.string().trim().min(6).max(120).regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key'),
        customerLanguage: z.enum(['en', 'hi']).optional(),
        notes: z.string().trim().max(400).optional().default(''),
      })
      .superRefine((b, ctx) => {
        if (b.orderType !== 'wholesale' && (!b.slot?.date || !b.slot?.windowId)) {
          ctx.addIssue({ code: 'custom', path: ['slot'], message: 'Delivery or pickup slot is required' });
        }
      }),
  }),
  postOrder,
);

router.get(
  '/',
  protect,
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).max(500).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    }),
  }),
  getOrders,
);

router.get(
  '/:orderId',
  protect,
  validate({ params: z.object({ orderId: orderIdParam }) }),
  getOrder,
);

router.post(
  '/:orderId/cancel',
  protect,
  checkOrigin,
  validate({
    params: z.object({ orderId: orderIdParam }),
    body: z.object({
      reasonCode: z.enum(CUSTOMER_CANCEL_REASONS),
      reasonNote: z.string().trim().max(400).optional().default(''),
    }),
  }),
  cancelOrder,
);

router.post(
  '/:orderId/retry-payment',
  protect,
  checkOrigin,
  validate({ params: z.object({ orderId: orderIdParam }) }),
  initPayment,
);

export default router;
