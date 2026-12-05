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
