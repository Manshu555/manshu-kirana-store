/**
 * CLI wrapper to upsert the Expanded Product Catalogue (oral care, soaps, face washes,
 * cold drinks + Campa + water pouches, and wholesale crates/cases/bori) cleanly.
 *
 * Usage:
 *   npm run sync-expanded -w server            # dry run
 *   npm run sync-expanded -w server -- --apply
 */
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { cloudinaryUrlUploader } from '../seed/attachImages.js';
import { syncExpandedCatalogue } from '../seed/syncExpandedCatalogue.js';

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const noCloud = args.has('--no-cloudinary');

async function main() {
  if (!env.MONGODB_URI) {
    console.error('[sync-expanded] MONGODB_URI is empty.');
    return 1;
  }
  const creds = {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
  };
  const useCloud = !noCloud && creds.cloudName && creds.apiKey && creds.apiSecret;
  await connectDB();
  try {
    const report = await syncExpandedCatalogue({
      apply,
      upload: useCloud ? cloudinaryUrlUploader(creds) : undefined,
      log: console.log,
    });
    console.log('[sync-expanded]', JSON.stringify(report));
    return report.failed.length ? 1 : 0;
  } finally {
    await disconnectDB();
  }
}

main().then((code) => process.exit(code), (err) => {
  console.error('[sync-expanded]', err.message);
  process.exit(1);
});
