import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { buildProductSearchIndex } from '../services/hindiDictionary.js';
import { slugify } from '../utils/slugify.js';
import { cloudinaryUrlUploader, loadImageMap } from './attachImages.js';
import { EXPANDED_CATALOGUE_PRODUCTS, WHOLESALE_ADDONS_BY_SLUG } from './data/expandedCatalogue.js';

export const EXPANDED_MIGRATION_KEY = 'expanded-catalogue-2026-12';

function makeVariantSku(brand, name, v, usedSkus) {
  const baseSlug = slugify(`${brand || 'MKS'} ${name}`)
    .split('-')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 6);
  const suffix = (v.skuSuffix || slugify(v.label || 'PACK')).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 10);
  let sku = `MKS-${baseSlug || 'PRD'}-${suffix || '1'}`;
  let n = 2;
  while (usedSkus.has(sku)) sku = `MKS-${baseSlug || 'PRD'}-${suffix}-${n++}`;
  usedSkus.add(sku);
  return sku;
}

function normalizeLabel(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildVariantSubdoc(v, sku) {
  return {
    kind: 'packaged',
    label: v.label,
    unitValue: v.unitValue,
    unit: v.unit,
    sku,
    mrp: v.mrp,
    price: v.price,
    stock: v.stock ?? 15,
    isActive: true,
    wholesaleEnabled: Boolean(v.wholesaleEnabled),
    sellingUnit: v.sellingUnit || '',
    packagingType: v.packagingType || 'unit',
    unitsPerPack: v.unitsPerPack || 1,
    minimumOrderQuantity: v.minimumOrderQuantity || 1,
    quantityIncrement: v.quantityIncrement || 1,
    wholesalePrice: v.wholesalePrice ?? null,
    bulkPricingTiers: v.bulkPricingTiers || [],
    returnablePackagingEnabled: Boolean(v.returnablePackagingEnabled),
    crateDeposit: 0,
  };
}

/**
 * Idempotently merges the expanded retail (toothpaste, toothpowder, toothbrushes, soaps, face washes,
 * cold drinks, water pouches) and wholesale (drink crates/cases, water pouch bags, grain/sugar bori)
 * items into MongoDB without altering existing retail prices or overwriting existing admin photos.
 */
export async function syncExpandedCatalogue({ apply = false, upload, imageMap = loadImageMap(), log = () => {} } = {}) {
  const categories = await Category.find({ isActive: true }).select('_id slug').lean();
  const catBySlug = new Map(categories.map((c) => [c.slug, c._id]));

  const existingSkusDocs = await Product.find({}, { 'variants.sku': 1 }).lean();
  const usedSkus = new Set();
  for (const p of existingSkusDocs) {
    for (const v of p.variants || []) {
      if (v.sku) usedSkus.add(v.sku);
    }
  }

  const report = { created: [], updated: [], wholesaleAttached: [], failed: [] };

  for (const spec of EXPANDED_CATALOGUE_PRODUCTS) {
    const categoryId = catBySlug.get(spec.categorySlug);
    if (!categoryId) continue;

    const lookupSlugs = [spec.slug, ...(spec.altSlugs || [])];
    try {
      const existing = await Product.findOne({ slug: { $in: lookupSlugs } });
      if (!existing) {
        if (!apply) {
          report.created.push(spec.slug);
          continue;
        }
        let images = [];
        const srcUrl = imageMap[spec.slug];
        if (srcUrl) {
          const uploaded = upload ? await upload({ sourceUrl: srcUrl, key: spec.slug }) : { url: srcUrl, publicId: '' };
          images = [{ url: uploaded.url, publicId: uploaded.publicId || '', altEn: spec.name, altHi: spec.nameHi || '' }];
        }
        const variants = spec.variants.map((v) => buildVariantSubdoc(v, makeVariantSku(spec.brand, spec.name, v, usedSkus)));
        const doc = new Product({
          name: spec.name,
          nameHi: spec.nameHi || '',
          slug: spec.slug,
          brand: spec.brand,
          category: categoryId,
          description: `${spec.name} from ${spec.brand}. Available at Manshu Kirana Store.`,
          descriptionHi: `${spec.nameHi || spec.name} — मनशु किराना स्टोर पर उपलब्ध।`,
          images,
          tags: spec.tags || [],
          searchKeywords: [...new Set([...(spec.tags || []), slugify(spec.brand).replace(/-/g, ' ')])],
          variants,
          isBestSeller: (spec.flags || '').includes('b'),
          isDailyEssential: (spec.flags || '').includes('d'),
          isFeatured: (spec.flags || '').includes('f'),
          isActive: true,
        });
        doc.searchTextHi = buildProductSearchIndex(doc);
        await doc.save();
        report.created.push(spec.slug);
        log(`  ✓ created ${spec.slug} (${variants.length} variants)`);
      } else {
        // Existing product: append only missing variant labels and set brand/image if missing
        const haveLabels = new Set((existing.variants || []).map((v) => normalizeLabel(v.label)));
        const missing = spec.variants.filter((v) => !haveLabels.has(normalizeLabel(v.label)));
        const needsBrand = !existing.brand && spec.brand;
        const needsImg = (!existing.images || existing.images.length === 0) && Boolean(imageMap[spec.slug]);
        if (!missing.length && !needsBrand && !needsImg) continue;

        if (!apply) {
          report.updated.push(existing.slug);
          continue;
        }
        if (needsBrand) existing.brand = spec.brand;
        for (const v of missing) {
          existing.variants.push(buildVariantSubdoc(v, makeVariantSku(spec.brand || existing.brand, existing.name, v, usedSkus)));
        }
        if (needsImg) {
          const uploaded = upload
            ? await upload({ sourceUrl: imageMap[spec.slug], key: spec.slug })
            : { url: imageMap[spec.slug], publicId: '' };
          existing.images = [
            { url: uploaded.url, publicId: uploaded.publicId || '', altEn: existing.name, altHi: existing.nameHi || '' },
          ];
        }
        existing.tags = [...new Set([...(existing.tags || []), ...(spec.tags || [])])];
        existing.searchTextHi = buildProductSearchIndex(existing);
        await existing.save();
        report.updated.push(existing.slug);
        log(`  ✓ updated ${existing.slug} (+${missing.length} variants)`);
      }
    } catch (e) {
      report.failed.push({ slug: spec.slug, error: e.message });
    }
  }

  // Attach wholesale crates/cases/bori onto matching existing retail products cleanly
  for (const [targetSlug, addons] of Object.entries(WHOLESALE_ADDONS_BY_SLUG)) {
    try {
      const prod = await Product.findOne({ slug: targetSlug });
      if (!prod) continue;
      const haveLabels = new Set((prod.variants || []).map((v) => normalizeLabel(v.label)));
      const missing = addons.filter((v) => !haveLabels.has(normalizeLabel(v.label)));
      if (!missing.length) continue;

      if (!apply) {
        report.wholesaleAttached.push(targetSlug);
        continue;
      }
      for (const v of missing) {
        prod.variants.push(buildVariantSubdoc(v, makeVariantSku(prod.brand || 'MKS', prod.name, v, usedSkus)));
      }
      await prod.save();
      report.wholesaleAttached.push(targetSlug);
      log(`  ✓ wholesale variants added to ${targetSlug} (+${missing.length})`);
    } catch (e) {
      report.failed.push({ slug: targetSlug, error: e.message });
    }
  }

  return report;
}

/** Runs once on non-test persistent DB boot when not yet recorded in StoreSettings.appliedMigrations. */
export async function syncExpandedCatalogueOnce({ cloudinaryCreds = {}, log = console.log } = {}) {
  const settings = await StoreSettings.get();
  if ((settings.appliedMigrations || []).includes(EXPANDED_MIGRATION_KEY)) {
    return { skipped: true };
  }
  const hasCloud = cloudinaryCreds.cloudName && cloudinaryCreds.apiKey && cloudinaryCreds.apiSecret;
  const upload = hasCloud ? cloudinaryUrlUploader(cloudinaryCreds) : undefined;
  const report = await syncExpandedCatalogue({ apply: true, upload, log });
  if (report.failed.length === 0) {
    await StoreSettings.updateOne({ _id: 'store' }, { $addToSet: { appliedMigrations: EXPANDED_MIGRATION_KEY } });
  }
  return { skipped: false, report };
}
