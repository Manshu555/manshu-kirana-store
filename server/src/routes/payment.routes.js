import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  initPayment,
  paymentConfig,
  paymentOrderStatus,
  submitUpiUtrHandler,
  upiPaymentDetails,
  verifyPayment,
} from '../controllers/payment.controller.js';

const router = Router();
const orderIdRef = z.string().trim().min(4).max(60).regex(/^[A-Za-z0-9_-]+$/, 'Invalid order id');

const payLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProd ? 60 : 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many payment attempts. Please try again shortly.' },
});

router.get('/config', paymentConfig);

router.post(
  '/init',
  protect,
  checkOrigin,
  payLimiter,
  validate({
    body: z.object({ orderId: orderIdRef }),
  }),
  initPayment,
);

router.post(
  '/verify',
  protect,
  checkOrigin,
  payLimiter,
  validate({
    body: z.object({
      orderId: orderIdRef,
      razorpayOrderId: z.string().trim().min(4).max(80),
      razorpayPaymentId: z.string().trim().min(4).max(80),
      razorpaySignature: z.string().trim().min(8).max(256),
    }),
  }),
  verifyPayment,
);

// Direct UPI (customer pays the shop's UPI ID, then reports the UTR for the shop to check)
router.get('/upi/:orderId', protect, validate({ params: z.object({ orderId: orderIdRef }) }), upiPaymentDetails);
router.post(
  '/upi/:orderId/utr',
  protect,
  checkOrigin,
  payLimiter,
  validate({
    params: z.object({ orderId: orderIdRef }),
    body: z.object({ utr: z.string().trim().min(10).max(20) }).strict(),
  }),
  submitUpiUtrHandler,
);

router.get(
  '/orders/:orderId',
  protect,
  validate({ params: z.object({ orderId: orderIdRef }) }),
  paymentOrderStatus,
);

export default router;
