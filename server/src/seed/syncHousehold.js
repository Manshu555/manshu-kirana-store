import { Category } from '../models/Category.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { buildProductSearchIndex } from '../services/hindiDictionary.js';
import { cloudinaryUrlUploader } from './attachImages.js';

export const HOUSEHOLD_MIGRATION_KEY = 'household-pics-vim-harpic-2026-12';

const ITEMS = [
  {
    key: 'vim-dishwash-bar',
    slugs: ['dishwash-bar', 'vim-dishwash-bar'],
    name: 'Vim Dishwash Bar',
    nameHi: 'विम बर्तन साबुन',
    brand: 'Vim',
    sourceUrl: '/images/products/vim-dishwash-bar.jpg',
    tags: ['bartan', 'dishwash', 'vim', 'bar'],
  },
  {
    key: 'vim-dishwash-liquid',
    slugs: ['dishwash-liquid', 'vim-lemon-dishwash-gel', 'vim-dishwash-liquid'],
    name: 'Vim Dishwash Liquid',
    nameHi: 'विम डिशवॉश लिक्विड',
    brand: 'Vim',
    sourceUrl: '/images/products/vim-dishwash-liquid.jpg',
    tags: ['dishwash liquid', 'vim liquid', 'bartan'],
  },
  {
    key: 'harpic-blue',
    slugs: ['toilet-cleaner', 'harpic-power-plus-toilet-cleaner', 'harpic-power-plus-toilet-cleaner-blue'],
    name: 'Harpic Power Plus Toilet Cleaner (Blue)',
    nameHi: 'हार्पिक पावर प्लस टॉयलेट क्लीनर (नीला)',
    brand: 'Harpic',
    sourceUrl: '/images/products/harpic-blue.jpg',
    tags: ['toilet cleaner', 'harpic', 'blue'],
  },
  {
    key: 'phenyl',
    slugs: ['phenyl', 'phenyl-floor-cleaner'],
    name: null, // keep existing product name if already set
    nameHi: null,
    brand: null,
    sourceUrl: '/images/products/phenyl.jpg',
    tags: ['phenyl', 'floor cleaner'],
  },
  {
    key: 'garbage-bags',
    slugs: ['garbage-bags', 'garbage-bags-medium'],
    name: null,
    nameHi: null,
    brand: null,
    sourceUrl: '/images/products/garbage-bags.jpg',
    tags: ['garbage bag', 'dustbin bags', 'kachra'],
  },
];

const HARPIC_RED_SPEC = {
  key: 'harpic-red',
  slugs: ['harpic-bathroom-cleaner-red', 'toilet-cleaner-red'],
  createSlug: 'harpic-bathroom-cleaner-red',
  name: 'Harpic Bathroom Cleaner (Red)',
  nameHi: 'हार्पिक बाथरूम क्लीनर (लाल)',
  brand: 'Harpic',
  sku: 'MKS-HRP-RED-500',
  sourceUrl: '/images/products/harpic-red.jpg',
  tags: ['toilet cleaner', 'bathroom cleaner', 'harpic', 'red'],
};

async function resolveImage(spec, upload) {
  return upload ? upload({ sourceUrl: spec.sourceUrl, key: spec.key }) : { url: spec.sourceUrl, publicId: '' };
}

/**
 * Applies the household catalog updates requested by the store owner:
 * - Dishwash Bar -> Vim Dishwash Bar + Vim photo
 * - Dishwash Liquid -> Vim Dishwash Liquid + Vim liquid photo
 * - Toilet Cleaner -> Harpic Blue + new Harpic Red product/photo
 * - Phenyl & Garbage Bags -> add product photos
 * - Tissue Paper -> delete if unreferenced by orders, otherwise hide (`isActive: false`)
 */
export async function syncHouseholdCatalog({ apply = false, upload, log = () => {} } = {}) {
  const report = {
    updated: [],
    created: [],
    removedTissuePaper: false,
    deactivatedTissuePaper: false,
    failed: [],
  };

  for (const spec of ITEMS) {
    const doc = await Product.findOne({ slug: { $in: spec.slugs } });
    if (!doc) continue;
    try {
      const img = apply ? await resolveImage(spec, upload) : { url: spec.sourceUrl, publicId: '' };
      if (!apply) {
        report.updated.push(doc.slug);
        continue;
      }
      if (spec.name) doc.name = spec.name;
      if (spec.nameHi) doc.nameHi = spec.nameHi;
      if (spec.brand) doc.brand = spec.brand;
      doc.tags = [...new Set([...(doc.tags || []), ...spec.tags])];
      doc.images = [
        {
          url: img.url,
          publicId: img.publicId || '',
          altEn: (doc.name || '').slice(0, 120),
          altHi: (doc.nameHi || '').slice(0, 120),
        },
      ];
      doc.searchTextHi = buildProductSearchIndex(doc);
      await doc.save();
      report.updated.push(doc.slug);
      log(`  ✓ updated ${doc.slug}`);
    } catch (e) {
      report.failed.push({ key: spec.key, error: e.message });
    }
  }

  // Ensure Harpic Bathroom Cleaner (Red) exists alongside Harpic Blue
  const existingRed = await Product.findOne({ slug: { $in: HARPIC_RED_SPEC.slugs } });
  const householdCat = await Category.findOne({ slug: 'household' }).select('_id').lean();
  const blueRef = await Product.findOne({ slug: { $in: ITEMS[2].slugs } }).lean();
  const catId = householdCat?._id || blueRef?.category || null;

  if (catId) {
    try {
      const redImg = apply ? await resolveImage(HARPIC_RED_SPEC, upload) : { url: HARPIC_RED_SPEC.sourceUrl, publicId: '' };
      if (existingRed) {
        if (apply) {
          existingRed.name = HARPIC_RED_SPEC.name;
          existingRed.nameHi = HARPIC_RED_SPEC.nameHi;
          existingRed.brand = HARPIC_RED_SPEC.brand;
          existingRed.isActive = true;
          existingRed.images = [
            {
              url: redImg.url,
              publicId: redImg.publicId || '',
              altEn: HARPIC_RED_SPEC.name,
              altHi: HARPIC_RED_SPEC.nameHi,
            },
          ];
          existingRed.searchTextHi = buildProductSearchIndex(existingRed);
          await existingRed.save();
        }
        report.updated.push(existingRed.slug);
      } else {
        if (apply) {
          const baseV = blueRef?.variants?.[0];
          const mrp = baseV?.mrp || 9500;
          const price = baseV?.price || mrp;
          let sku = HARPIC_RED_SPEC.sku;
          if (await Product.exists({ 'variants.sku': sku })) {
            sku = `${HARPIC_RED_SPEC.sku}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
          }
          const created = new Product({
            name: HARPIC_RED_SPEC.name,
            nameHi: HARPIC_RED_SPEC.nameHi,
            slug: HARPIC_RED_SPEC.createSlug,
            brand: HARPIC_RED_SPEC.brand,
            category: catId,
            description: 'Harpic Bathroom Cleaner (Red) 500 ml bottle for tiles, sinks and bathroom surfaces.',
            descriptionHi: 'टाइल्स, सिंक और बाथरूम की सफ़ाई के लिए हार्पिक बाथरूम क्लीनर (लाल) 500 मिली बोतल।',
            images: [
              {
                url: redImg.url,
                publicId: redImg.publicId || '',
                altEn: HARPIC_RED_SPEC.name,
                altHi: HARPIC_RED_SPEC.nameHi,
              },
            ],
            tags: HARPIC_RED_SPEC.tags,
            variants: [
              {
                kind: 'packaged',
                label: '500 ml',
                unitValue: 500,
                unit: 'ml',
                sku,
                mrp,
                price,
                stock: baseV?.stock ?? 10,
                isActive: true,
              },
            ],
            isActive: true,
          });
          created.searchTextHi = buildProductSearchIndex(created);
          await created.save();
          log(`  ✓ created ${created.slug}`);
        }
        report.created.push(HARPIC_RED_SPEC.createSlug);
      }
    } catch (e) {
      report.failed.push({ key: HARPIC_RED_SPEC.key, error: e.message });
    }
  }

  // Remove or deactivate Tissue Paper
  const tissueDocs = await Product.find({ slug: { $in: ['tissue-paper'] } }).select('_id slug');
  for (const td of tissueDocs) {
    if (!apply) {
      report.removedTissuePaper = true;
      continue;
    }
    const ordered = await Order.exists({ 'items.product': td._id });
    if (ordered) {
      await Product.updateOne({ _id: td._id }, { $set: { isActive: false } });
      report.deactivatedTissuePaper = true;
    } else {
      await Product.deleteOne({ _id: td._id });
      report.removedTissuePaper = true;
    }
  }

  return report;
}

/** Runs once on production/persistent DB boot if not yet marked applied in StoreSettings. */
export async function syncHouseholdCatalogOnce({ cloudinaryCreds = {}, log = console.log } = {}) {
  const settings = await StoreSettings.get();
  if ((settings.appliedMigrations || []).includes(HOUSEHOLD_MIGRATION_KEY)) {
    return { skipped: true };
  }
  const hasCloud = cloudinaryCreds.cloudName && cloudinaryCreds.apiKey && cloudinaryCreds.apiSecret;
  const upload = hasCloud ? cloudinaryUrlUploader(cloudinaryCreds) : undefined;
  const report = await syncHouseholdCatalog({ apply: true, upload, log });
  if (report.failed.length === 0) {
    await StoreSettings.updateOne(
      { _id: 'store' },
      { $addToSet: { appliedMigrations: HOUSEHOLD_MIGRATION_KEY } },
    );
  }
  return { skipped: false, report };
}
