import { z } from 'zod';
import { User } from '../models/User.js';

/**
 * Creates or updates the store's admin account (ARCHITECTURE.md §15 — no default admin, no hard-coded
 * credentials). Used by `npm run create-admin -w server` and, for the in-memory dev database only, by the
 * server at boot (DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD). The password is never logged or returned.
 */

export const adminInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('ADMIN_EMAIL must be a valid email address').max(120),
  password: z
    .string()
    .min(12, 'ADMIN_PASSWORD must be at least 12 characters')
    .max(100, 'ADMIN_PASSWORD must be at most 100 characters')
    .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'ADMIN_PASSWORD must contain letters and numbers'),
  name: z.string().trim().min(2).max(60).default('Store Admin'),
});

export class AdminAccountError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AdminAccountError';
    this.code = code;
  }
}

/**
 * @param {{ email: string, password: string, name?: string }} input
 * @param {{ promote?: boolean, resetPassword?: boolean }} options
 *   promote        – an existing *customer* account with this email becomes an admin
 *   resetPassword  – an existing admin's password is replaced (signs out all its sessions)
 * @returns {{ action: 'created'|'promoted'|'password_reset'|'unchanged', userId: string, email: string }}
 */
export async function ensureAdminAccount(input, { promote = false, resetPassword = false } = {}) {
  const parsed = adminInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminAccountError(parsed.error.issues.map((i) => i.message).join('; '), 'INVALID_INPUT');
  }
  const { email, password, name } = parsed.data;
  const existing = await User.findOne({ email }).select('+password');

  if (!existing) {
    const user = await User.create({ name, email, password, role: 'admin' });
    return { action: 'created', userId: String(user._id), email };
  }

  if (existing.role !== 'admin') {
    if (!promote) {
      throw new AdminAccountError(
        `A customer account already uses ${email}. Re-run with --promote to make it an admin.`,
        'CUSTOMER_EXISTS',
      );
    }
    existing.role = 'admin';
    existing.isActive = true;
    if (resetPassword) existing.password = password;
    existing.refreshTokenVersion += 1; // old customer sessions must sign in again
    await existing.save();
    return { action: 'promoted', userId: String(existing._id), email };
  }

  if (resetPassword) {
    existing.password = password;
    existing.isActive = true;
    existing.failedLoginCount = 0;
    existing.lockUntil = null;
    existing.refreshTokenVersion += 1;
    await existing.save();
    return { action: 'password_reset', userId: String(existing._id), email };
  }
  return { action: 'unchanged', userId: String(existing._id), email };
}
