import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z.string().trim().optional().default(''),
    MONGODB_DB_NAME: z.string().trim().optional().default('manshu_kirana'),
    CLIENT_ORIGIN: z.string().trim().default('http://localhost:5173'),
    AUTO_SEED: bool,
    DEV_LOG_RESET_LINKS: bool,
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

export const env = Object.freeze({
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isDev: parsed.data.NODE_ENV === 'development',
  isTest: parsed.data.NODE_ENV === 'test',
  clientOrigins: parsed.data.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
});
