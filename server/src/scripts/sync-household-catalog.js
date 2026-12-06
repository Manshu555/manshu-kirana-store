/**
 * CLI wrapper to apply household product updates (Vim Bar/Liquid, Harpic Blue+Red, Phenyl, Garbage Bags,
 * remove Tissue Paper) against MONGODB_URI.
 *
 * Usage:
 *   npm run sync-household -w server            # dry run
 *   npm run sync-household -w server -- --apply
 */
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { cloudinaryUrlUploader } from '../seed/attachImages.js';
import { syncHouseholdCatalog } from '../seed/syncHousehold.js';

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const noCloud = args.has('--no-cloudinary');

async function main() {
  if (!env.MONGODB_URI) {
    console.error('[sync-household] MONGODB_URI is empty.');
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
    const report = await syncHouseholdCatalog({
      apply,
      upload: useCloud ? cloudinaryUrlUploader(creds) : undefined,
      log: console.log,
    });
    console.log('[sync-household]', JSON.stringify(report));
    return report.failed.length ? 1 : 0;
  } finally {
    await disconnectDB();
  }
}

main().then((code) => process.exit(code), (err) => {
  console.error('[sync-household]', err.message);
  process.exit(1);
});
