import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { checkOrigin } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createSession,
  deliverBodySchema,
  failBodySchema,
  getCashSummary,
  getRoute,
  locationBodySchema,
  postDeliver,
  postFail,
  postLocation,
  postRealtimeTicket,
  postStart,
  refreshSession,
  routeQuerySchema,
  sessionBodySchema,
  stopParamSchema,
} from '../controllers/driver.controller.js';
import { driverAuth } from '../services/driverSession.service.js';

/** Telegram Mini App API for delivery people. Bearer driver token (no cookies). */
const router = Router();
const limiter = (limit) =>
  rateLimit({
    windowMs: 60 * 1000,
    limit: env.isTest ? 10000 : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
  });

router.post('/session', limiter(20), checkOrigin, validate({ body: sessionBodySchema }), createSession);
router.use(limiter(120), driverAuth);
router.post('/session/refresh', checkOrigin, refreshSession);
router.post('/realtime-ticket', checkOrigin, postRealtimeTicket);
router.get('/route', validate({ query: routeQuerySchema }), getRoute);
router.get('/cash-summary', getCashSummary);
router.post('/route/start', checkOrigin, postStart);
router.post('/stops/:stopId/deliver', checkOrigin, validate({ params: stopParamSchema, body: deliverBodySchema }), postDeliver);
router.post('/stops/:stopId/fail', checkOrigin, validate({ params: stopParamSchema, body: failBodySchema }), postFail);
router.post('/location', checkOrigin, validate({ body: locationBodySchema }), postLocation);

export default router;
