/**
 * Creates the store's admin account in the configured database.
 *
 * Credentials come from environment variables only (never from command-line arguments, which end up in
 * shell history and process listings):
 *   ADMIN_EMAIL     required
 *   ADMIN_PASSWORD  required, at least 12 characters with letters and numbers
 *   ADMIN_NAME      optional (default "Store Admin")
 *
 * Usage (from the repo root):
 *   npm run create-admin -w server                    # create a new admin
 *   npm run create-admin -w server -- --promote       # make an existing customer account an admin
 *   npm run create-admin -w server -- --reset-password  # replace an existing admin's password
 *
 * Refuses to run against the throwaway in-memory database (MONGODB_URI empty): the account would vanish
 * when the script exits. For local development use DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD instead.
 */
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { AdminAccountError, ensureAdminAccount } from '../services/adminAccount.service.js';

const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((a) => !['--promote', '--reset-password'].includes(a));

async function main() {
  if (unknown.length) {
    console.error(`[create-admin] Unknown option(s): ${unknown.join(', ')}. Allowed: --promote, --reset-password`);
    return 1;
  }
  if (!env.MONGODB_URI) {
    console.error('[create-admin] MONGODB_URI is empty, so this would write to a temporary in-memory database.');
    console.error('[create-admin] Set MONGODB_URI, or use DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD for local development.');
    return 1;
  }
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.error('[create-admin] Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment (not as arguments).');
    return 1;
  }

  await connectDB();
  try {
    const result = await ensureAdminAccount(
      { email, password, name: process.env.ADMIN_NAME || undefined },
      { promote: args.has('--promote'), resetPassword: args.has('--reset-password') },
    );
    const messages = {
      created: 'Admin account created',
      promoted: 'Existing account promoted to admin',
      password_reset: 'Admin password replaced; existing sessions were signed out',
      unchanged: 'Admin account already exists; nothing changed (use --reset-password to replace the password)',
    };
    // The password is never printed.
    console.log(`[create-admin] ${messages[result.action]}: ${result.email}`);
    return 0;
  } catch (err) {
    if (err instanceof AdminAccountError) {
      console.error(`[create-admin] ${err.message}`);
      return 1;
    }
    throw err;
  } finally {
    await disconnectDB();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('[create-admin] Failed:', err.message);
    process.exit(1);
  });
