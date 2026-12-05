/**
 * Adds photos to products that have none, in the configured database (MONGODB_URI).
 *
 * Only the `images` field of products with an EMPTY images array is written. Prices, SKUs, stock,
 * categories and any photo already added through Admin are never touched. Safe to re-run.
 *
 * Photos come from src/seed/data/images.json (freely licensed: Wikimedia Commons / Open Food Facts,
 * produced by resolve-seed-images.js). When CLOUDINARY_* is set, each photo is copied into Cloudinary
 * (folder mks/products) and the Cloudinary URL is stored; otherwise the source URL is linked directly.
 *
 * Usage (from the repo root):
 *   npm run attach-images -w server                     # dry run: shows what would change
 *   npm run attach-images -w server -- --apply          # write
 *   npm run attach-images -w server -- --apply --no-cloudinary
 */
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { attachMissingImages, cloudinaryUrlUploader } from '../seed/attachImages.js';

const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((a) => !['--apply', '--no-cloudinary'].includes(a));

async function main() {
  if (unknown.length) {
    console.error(`[attach-images] Unknown option(s): ${unknown.join(', ')}. Allowed: --apply, --no-cloudinary`);
    return 1;
  }
  if (!env.MONGODB_URI) {
    console.error('[attach-images] MONGODB_URI is empty, so this would write to a temporary in-memory database.');
    return 1;
  }
  const apply = args.has('--apply');
  const creds = {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
  };
  const useCloudinary = !args.has('--no-cloudinary') && creds.cloudName && creds.apiKey && creds.apiSecret;
  if (apply && !useCloudinary && !args.has('--no-cloudinary')) {
    console.error('[attach-images] Cloudinary is not configured. Set CLOUDINARY_* or pass --no-cloudinary to link source URLs.');
    return 1;
  }

  await connectDB();
  try {
    console.log(`[attach-images] ${apply ? 'APPLY' : 'DRY RUN'} — ${useCloudinary ? 'uploading to Cloudinary' : 'linking source URLs'}`);
    const report = await attachMissingImages({
      apply,
      upload: useCloudinary ? cloudinaryUrlUploader(creds) : undefined,
      log: (m) => console.log(m),
    });
    console.log(`[attach-images] products without photos: ${report.candidates}`);
    console.log(`[attach-images] ${apply ? `products updated: ${report.updated}` : `products would update: ${report.wouldUpdate}`}`);
    console.log(`[attach-images] categories without photos: ${report.categoriesCandidates}`);
    console.log(`[attach-images] ${apply ? `categories updated: ${report.categoriesUpdated}` : `categories would update: ${report.categoriesWouldUpdate}`}`);
    if (report.noPhoto.length) console.log(`[attach-images] no photo available (${report.noPhoto.length}): ${report.noPhoto.join(', ')}`);
    if (report.failed.length) console.log(`[attach-images] failed (${report.failed.length}):`, report.failed);
    return report.failed.length ? 1 : 0;
  } finally {
    await disconnectDB();
  }
}

main().then((code) => process.exit(code), (e) => {
  console.error('[attach-images]', e.message);
  process.exit(1);
});
