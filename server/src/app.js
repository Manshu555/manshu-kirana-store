import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';
import apiRoutes from './routes/index.js';
import phase5Routes from './routes/phase5.routes.js';
import { razorpayWebhook } from './controllers/payment.controller.js';
import { errorHandler, notFound } from './middleware/error.js';
import { proxyTrust, sanitizeMongoKeys } from './middleware/proxyTrust.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(proxyTrust);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com', 'https://images.unsplash.com', 'https:'],
          connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', 'ws:', 'wss:'],
          frameSrc: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
        },
      },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        // Same-origin / server-to-server requests have no Origin header
        if (!origin || env.clientOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    }),
  );
  app.use(compression());

  // Razorpay webhook requires untouched raw request bytes before express.json() parses JSON (§15.4).
  app.post(
    '/api/v1/payments/webhook',
    express.raw({ type: 'application/json', limit: '1mb' }),
    razorpayWebhook,
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(sanitizeMongoKeys);
  app.use(cookieParser());
  if (!env.isTest) app.use(morgan(env.isProd ? 'combined' : 'dev'));

  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: env.isProd ? 600 : 10000, // production cap; dev and test runs are local and bursty
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' },
    }),
  );

  // Phase 5 first: GET /products/stock must win over GET /products/:slug (see routes/phase5.routes.js)
  app.use('/api/v1', phase5Routes);
  app.use('/api/v1', apiRoutes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
