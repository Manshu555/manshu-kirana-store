/**
 * Idempotent Rev 3 / Phase 2B migration (ARCHITECTURE.md §21.5).
 * Dry-run by default; pass `--apply` to write changes.
 * - Sets `kind: "packaged"` on variants lacking `kind`.
 * - Rebuilds `searchTermsHi` and `searchAliases` on every product.
 */
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { Product } from '../models/Product.js';
import { buildProductSearchIndex } from '../services/hindiDictionary.js';

export async function migrateProducts({ apply = false, quiet = false } = {}) {
  const log = (...a) => !quiet && console.log(...a);
  const products = await Product.find({});
  let updated = 0;

  for (const p of products) {
    let dirty = false;
    for (const v of p.variants) {
      if (!v.kind) {
        v.kind = 'packaged';
        dirty = true;
      }
    }
    const { searchTermsHi, searchAliases } = buildProductSearchIndex(p);
    const sameHi =
      Array.isArray(p.searchTermsHi) &&
      p.searchTermsHi.length === searchTermsHi.length &&
      p.searchTermsHi.every((x, i) => x === searchTermsHi[i]);
    const sameAliases =
      Array.isArray(p.searchAliases) &&
      p.searchAliases.length === searchAliases.length &&
      p.searchAliases.every((x, i) => x === searchAliases[i]);

    if (!sameHi || !sameAliases) {
      p.searchTermsHi = searchTermsHi;
      p.searchAliases = searchAliases;
      dirty = true;
    }
    if (dirty) {
      updated += 1;
      if (apply) await p.save();
    }
  }

  log(`${apply ? 'Applied' : 'Dry-run'}: ${updated}/${products.length} product(s) would be / were updated.`);
  return { total: products.length, updated, applied: apply };
}

const isCli = import.meta.url === new URL(`file:///${process.argv[1]?.replace(/\\/g, '/')}`).href;
if (isCli) {
  const apply = process.argv.includes('--apply');
  if (!env.MONGODB_URI) {
    console.error('MONGODB_URI is required to run migrate-rev3 against a persistent database.');
    process.exit(1);
  }
  await connectDB();
  try {
    await migrateProducts({ apply });
  } finally {
    await disconnectDB();
    await mongoose.disconnect().catch(() => {});
  }
}
