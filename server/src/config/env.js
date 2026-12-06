import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const DEV_ACCESS_SECRET = 'dev-only-access-secret-change-in-production-32chars';
const DEV_REFRESH_SECRET = 'dev-only-refresh-secret-change-in-production-32chars';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z.string().trim().optional().default(''),
    MONGODB_DB_NAME: z.string().trim().optional().default('manshu_kirana'),
    CLIENT_ORIGIN: z.string().trim().default('http://localhost:5173'),
    AUTO_SEED: bool,
    DEV_LOG_RESET_LINKS: bool,
    JWT_ACCESS_SECRET: z.string().trim().optional().default(''),
    JWT_REFRESH_SECRET: z.string().trim().optional().default(''),
    RAZORPAY_KEY_ID: z.string().trim().optional().default(''),
    RAZORPAY_KEY_SECRET: z.string().trim().optional().default(''),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional().default(''),
    // Phase 5 — realtime tickets and the payment-expiry sweep timer (§5.3, §13, §17.2)
    REALTIME_TICKET_SECRET: z.string().trim().optional().default(''),
    EXPIRY_SWEEP_ENABLED: z
      .string()
      .optional()
      .transform((v) => (v === undefined ? true : v === 'true' || v === '1')),
    EXPIRY_SWEEP_INTERVAL_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(300_000),
    // Phase 6 — Cloudinary signed uploads (optional; free tier 25 credits/month)
    CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
    CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
    CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),
    // Phase 7 — optional WhatsApp Cloud API (off by default; paid per message)
    WHATSAPP_ENABLED: bool,
    WHATSAPP_TOKEN: z.string().trim().optional().default(''),
    WHATSAPP_PHONE_NUMBER_ID: z.string().trim().optional().default(''),
    // Shop alerts — free Telegram message to the shop owner for every new order (off when unset)
    TELEGRAM_BOT_TOKEN: z.string().trim().optional().default(''),
    TELEGRAM_CHAT_ID: z.string().trim().optional().default(''),
    // Delivery bot (same bot): webhook secret header, bot @username for driver link codes, Mini App URL (Phase 4)
    TELEGRAM_WEBHOOK_SECRET: z.string().trim().optional().default(''),
    TELEGRAM_BOT_USERNAME: z.string().trim().regex(/^$|^[A-Za-z][A-Za-z0-9_]{3,31}$/, 'bot username without @').optional().default(''),
    DRIVER_SESSION_SECRET: z.string().trim().optional().default(''),
    DRIVER_APP_URL: z.string().trim().regex(/^$|^https:\/\//, 'must be an https URL').optional().default(''),
    // Delivery route optimisation: road distances from OSRM (free public demo by default; 'none' = keep admin order)
    ROUTING_PROVIDER: z.enum(['osrm', 'none']).default('osrm'),
    OSRM_BASE_URL: z.string().trim().regex(/^$|^https?:\/\/\S+$/, 'must be an http(s) URL').optional().default(''),
    ROUTING_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
    // Phase 8 — Cloudflare Pages proxy shared secret
    PROXY_SHARED_SECRET: z.string().trim().optional().default(''),
    // Phase 6 — admin account for the in-memory development database only (ignored with MONGODB_URI set).
    // Real databases use `npm run create-admin -w server`.
    DEV_ADMIN_EMAIL: z.string().trim().optional().default(''),
    DEV_ADMIN_PASSWORD: z.string().optional().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.MONGODB_URI) {
        ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'is required in production' });
      }
      if (env.DEV_LOG_RESET_LINKS) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEV_LOG_RESET_LINKS'],
          message: 'must not be enabled in production',
        });
      }
      if (!env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'must be at least 32 characters in production' });
      }
      if (!env.JWT_REFRESH_SECRET || env.JWT_REFRESH_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['JWT_REFRESH_SECRET'], message: 'must be at least 32 characters in production' });
      }
      if (env.REALTIME_TICKET_SECRET && env.REALTIME_TICKET_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', path: ['REALTIME_TICKET_SECRET'], message: 'must be at least 32 characters when set' });
      }
      if (env.DRIVER_SESSION_SECRET && (env.DRIVER_SESSION_SECRET.length < 32 || env.DRIVER_SESSION_SECRET === env.JWT_ACCESS_SECRET)) {
        ctx.addIssue({ code: 'custom', path: ['DRIVER_SESSION_SECRET'], message: 'must be at least 32 characters and differ from JWT_ACCESS_SECRET' });
      }
      if (env.TELEGRAM_WEBHOOK_SECRET && !/^[A-Za-z0-9_-]{32,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET)) {
        ctx.addIssue({ code: 'custom', path: ['TELEGRAM_WEBHOOK_SECRET'], message: 'must be 32-256 characters of A-Z, a-z, 0-9, _ or -' });
      }
      if (env.DEV_ADMIN_EMAIL || env.DEV_ADMIN_PASSWORD) {
        ctx.addIssue({ code: 'custom', path: ['DEV_ADMIN_EMAIL'], message: 'must not be set in production (use npm run create-admin)' });
      }
      if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
        ctx.addIssue({ code: 'custom', path: ['JWT_REFRESH_SECRET'], message: 'must differ from JWT_ACCESS_SECRET' });
      }
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('\n[env] Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const data = parsed.data;

export const env = Object.freeze({
  ...data,
  JWT_ACCESS_SECRET: data.JWT_ACCESS_SECRET || DEV_ACCESS_SECRET,
  JWT_REFRESH_SECRET: data.JWT_REFRESH_SECRET || DEV_REFRESH_SECRET,
  RAZORPAY_KEY_ID: data.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: data.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: data.RAZORPAY_WEBHOOK_SECRET || '',
  isProd: data.NODE_ENV === 'production',
  isDev: data.NODE_ENV === 'development',
  isTest: data.NODE_ENV === 'test',
  clientOrigins: data.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
});
