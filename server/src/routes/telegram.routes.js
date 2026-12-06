import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { telegramWebhook } from '../controllers/telegramWebhook.controller.js';

const router = Router();

// Telegram sends from a few IPs; live location can mean a few updates a minute per driver.
const telegramLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 10000 : 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests' },
});

router.post('/webhook', telegramLimiter, telegramWebhook);

export default router;
