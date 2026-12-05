/**
 * One-off catalogue update requested by the shop owner (December 2026).
 *
 * Dry run by default: prints every change and writes nothing. Pass --apply to write.
 * Every write goes through the same admin services the Admin panel uses, so validation, SKU checks and the
 * inventory ledger (InventoryMovement) apply exactly as they would for a manual edit:
 *
 *  1. Hide (not delete) products the shop no longer sells: apple, coriander leaves, peanuts, popcorn, ketchup.
 *  2. Loose weight counters: vegetables 1–10 kg (ginger, garlic 250 g–2 kg); unbranded atta/rice/dal
 *     500 g–10 kg, all in steps of the minimum. The price per kg comes from the current pack price. The old
 *     pack option is hidden (kept for order history) and its stock moves to the loose option through the ledger.
 *  3. Renames: Amul Taaza Toned Milk (+ a 250 ml ₹17 option), Nilon's pickle, Lijjat Papad, Ching's chowmein.
 *  4. New Lay's flavours (₹20 / 50 g like the existing Lay's), added with stock 0.
 *  5. Photos for the products listed in PHOTOS (copied to Cloudinary when configured).
 *
 * Products are found by slug. A product that is missing, or already in the target state, is skipped, so the
 * script is safe to re-run.
 *
 * Usage (from the repo root):
 *   npm run catalogue-update -w server                       # dry run
 *   npm run catalogue-update -w server -- --apply            # write (uploads photos to Cloudinary)
 *   npm run catalogue-update -w server -- --apply --no-cloudinary
 */
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';
import { upsertAdminProductBodySchema } from '../validators/adminProducts.validators.js';
import {
  createAdminProduct,
  getAdminProduct,
  patchVariantStock,
  toggleProductStatus,
  updateAdminProduct,
} from '../services/adminProducts.service.js';
import { cloudinaryUrlUploader } from '../seed/attachImages.js';

const OFF = 'https://images.openfoodfacts.org/images/products';
const WM = 'https://thumb.wikimedia.org/wikipedia/commons/thumb';

export const HIDE = ['apple', 'coriander-leaves', 'peanuts', 'popcorn', 'tomato-ketchup'];

const VEG = { minQty: 1000, stepQty: 500, maxQty: 10000, presetQtys: [1000, 2000, 5000, 10000] };
const SMALL_VEG = { minQty: 250, stepQty: 250, maxQty: 2000, presetQtys: [250, 500, 1000, 2000] };
const GRAIN = { minQty: 500, stepQty: 500, maxQty: 10000, presetQtys: [500, 1000, 2000, 5000, 10000] };

/** slug -> loose counter. Aashirvaad and Fortune atta stay sealed 5 kg packs. */
export const LOOSE = {
  potato: VEG,
  onion: VEG,
  ginger: SMALL_VEG,
  garlic: SMALL_VEG,
  ...Object.fromEntries(
    [
      'whole-wheat-atta', 'maida', 'besan', 'sooji-rava', 'poha', 'dalia', 'basmati-rice', 'regular-rice',
      'sona-masoori-rice', 'toor-dal', 'moong-dal', 'masoor-dal', 'chana-dal', 'urad-dal', 'kabuli-chana',
      'kala-chana', 'rajma', 'white-vatana',
    ].map((s) => [s, GRAIN]),
  ),
};

/** slug -> new name/brand (slug kept so links and carts keep working). */
export const RENAME = {
  'toned-milk': { name: 'Amul Taaza Toned Milk', nameHi: 'अमूल ताज़ा टोंड दूध', brand: 'Amul' },
  pickle: { name: "Nilon's Mixed Pickle", nameHi: 'निलॉन्स मिक्स अचार', brand: "Nilon's" },
  papad: { name: 'Lijjat Papad', nameHi: 'लिज्जत पापड़', brand: 'Lijjat' },
  'instant-noodles': { name: "Ching's Hakka Noodles (Chowmein)", nameHi: 'चिंग्स हक्का नूडल्स (चाउमीन)', brand: "Ching's Secret" },
};

/** New packaged options added to an existing product (stock 0: the shop adds stock in Admin). */
export const ADD_OPTIONS = {
  'toned-milk': [{ label: '250 ml', unitValue: 250, unit: 'ml', price: 1700, mrp: 1700, skuSuffix: '250ML' }],
};

/** New products, created with stock 0. Prices match the existing ₹20 Lay's packs. */
export const NEW_PRODUCTS = [
  ['lays-hot-n-sweet-chilli', "Lay's West Indies Hot 'n' Sweet Chilli", "लेज़ हॉट 'एन' स्वीट चिली", 'MKS-LAYS-HSC-50'],
  ['lays-chile-limon', "Lay's Chile Limón", 'लेज़ चिले लिमोन', 'MKS-LAYS-CHL-50'],
  ['lays-spanish-tomato-tango', "Lay's Spanish Tomato Tango", 'लेज़ स्पैनिश टोमैटो टैंगो', 'MKS-LAYS-STT-50'],
].map(([slug, name, nameHi, sku]) => ({
  slug,
  name,
  nameHi,
  brand: "Lay's",
  categorySlug: 'snacks-namkeen',
  tags: ['chips', 'lays'],
  variants: [{ label: '50 g', unitValue: 50, unit: 'g', price: 2000, mrp: 2000, sku }],
}));

/** slug -> photo (Open Food Facts: ODbL/CC BY-SA; Wikimedia Commons: licence in the file page). */
export const PHOTOS = {
  ginger: `${WM}/3/3d/Ginger_rhizome.jpg/500px-Ginger_rhizome.jpg`,
  besan: `${WM}/5/5e/Gram_flour_AvL.jpg/500px-Gram_flour_AvL.jpg`,
  dalia: `${WM}/4/4f/Bulgur_close-up.jpg/500px-Bulgur_close-up.jpg`,
  'kala-chana': `${WM}/e/ed/Black_chickpeas_in_Village_Market.jpg/500px-Black_chickpeas_in_Village_Market.jpg`,
  'white-vatana': `${OFF}/890/290/122/5761/front_en.4.400.jpg`,
  'tata-salt': `${OFF}/890/404/390/1015/front_en.34.400.jpg`,
  hing: `${OFF}/890/119/222/6556/front_en.3.400.jpg`,
  'toned-milk': `${OFF}/890/126/215/0217/front_en.35.400.jpg`,
  pickle: `${OFF}/890/156/017/0641/front_en.3.400.jpg`,
  papad: `${WM}/3/3c/Lijjat_Papad_package_01.jpg/500px-Lijjat_Papad_package_01.jpg`,
  'instant-noodles': `${OFF}/890/159/585/1218/front_en.31.400.jpg`,
  'lays-hot-n-sweet-chilli': `${OFF}/890/149/150/3051/front_en.27.400.jpg`,
  'lays-chile-limon': `${OFF}/890/149/198/1552/front_en.26.400.jpg`,
  'lays-spanish-tomato-tango': `${OFF}/890/149/150/3044/front_en.3.400.jpg`,
};

/** Pack size in grams for kg/g packs; null for anything else. */
const gramsOf = (v) => (v.unit === 'kg' ? Math.round(v.unitValue * 1000) : v.unit === 'g' ? Math.round(v.unitValue) : null);

/** Admin DTO -> the body the Admin form sends (validated with the same schema as the API). */
function toBody(dto, patch = {}) {
  const variants = (patch.variants || dto.variants).map((v) => {
    const out = {
      kind: v.kind,
      label: v.label,
      unitValue: v.unitValue,
      unit: v.unit,
      sku: v.sku,
      mrp: v.mrp,
      price: v.price,
      stock: v.stock,
      lowStockThreshold: v.lowStockThreshold ?? null,
      isActive: v.isActive,
      wholesaleEnabled: v.wholesaleEnabled,
      sellingUnit: v.sellingUnit,
      packagingType: v.packagingType,
      unitsPerPack: v.unitsPerPack,
      minimumOrderQuantity: v.minimumOrderQuantity,
      quantityIncrement: v.quantityIncrement,
      wholesalePrice: v.wholesalePrice,
      bulkPricingTiers: v.bulkPricingTiers,
      stockSourceVariantId: v.stockSourceVariantId,
      returnablePackagingEnabled: v.returnablePackagingEnabled,
      crateDeposit: v.crateDeposit,
    };
    if (v.id) out.id = v.id;
    if (v.kind === 'loose') out.loose = v.loose;
    return out;
  });
  return upsertAdminProductBodySchema.parse({
    name: patch.name ?? dto.name,
    nameHi: patch.nameHi ?? dto.nameHi,
    slug: dto.slug,
    brand: patch.brand ?? dto.brand,
    category: dto.category.id,
    description: dto.description,
    descriptionHi: dto.descriptionHi,
    images: patch.images ?? dto.images,
    tags: dto.tags,
    searchKeywords: dto.searchKeywords,
    searchKeywordsHi: dto.searchKeywordsHi,
    variants,
    isFeatured: dto.isFeatured,
    isBestSeller: dto.isBestSeller,
    isDailyEssential: dto.isDailyEssential,
    isActive: dto.isActive,
  });
}

const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`;

/**
 * @param {object} opts
 * @param {boolean} [opts.apply=false]
 * @param {Function} [opts.upload]  ({sourceUrl, key}) => {url, publicId}; omitted = link the source URL
 * @param {Function} [opts.log]
 */
export async function runCatalogueUpdate({ apply = false, upload, log = console.log } = {}) {
  const report = { changed: 0, skipped: [], failed: [] };
  const admin = await User.findOne({ role: 'admin' }).select('_id').lean();
  if (!admin) throw new Error('No admin account found (needed to record stock changes in the ledger).');
  const bySlug = async (slug) => {
    const p = await Product.findOne({ slug }).select('_id').lean();
    return p ? getAdminProduct(p._id) : null;
  };
  const step = async (label, fn) => {
    log(`${apply ? '•' : '◦'} ${label}`);
    if (!apply) return;
    try {
      await fn();
      report.changed += 1;
    } catch (e) {
      report.failed.push({ label, error: e.message });
      log(`  ✗ ${e.message}`);
    }
  };

  log('\n— Hide —');
  for (const slug of HIDE) {
    const p = await bySlug(slug);
    if (!p) report.skipped.push(`${slug}: not found`);
    else if (!p.isActive) report.skipped.push(`${slug}: already hidden`);
    else await step(`hide ${p.name}`, () => toggleProductStatus(p.id, false));
  }

  log('\n— Loose weight counters —');
  for (const [slug, cfg] of Object.entries(LOOSE)) {
    const p = await bySlug(slug);
    if (!p) {
      report.skipped.push(`${slug}: not found`);
      continue;
    }
    if (p.variants.some((v) => v.kind === 'loose')) {
      report.skipped.push(`${slug}: already has a loose option`);
      continue;
    }
    const packs = p.variants.filter((v) => v.kind === 'packaged' && v.isActive && gramsOf(v));
    if (packs.length !== 1 || p.variants.some((v) => v.stockSourceVariantId)) {
      report.skipped.push(`${slug}: expected exactly one kg/g pack option, found ${packs.length}`);
      continue;
    }
    const pack = packs[0];
    const grams = gramsOf(pack);
    const perKg = Math.round((pack.price * 1000) / grams);
    const mrpPerKg = Math.round((pack.mrp * 1000) / grams);
    if ((pack.price * 1000) % grams || (pack.mrp * 1000) % grams) {
      report.skipped.push(`${slug}: ${rupees(pack.price)} per ${pack.label} does not give a whole-paise rate per kg`);
      continue;
    }
    const looseStock = pack.stock * grams;
    const loose = {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: perKg, perQty: 1000 },
      mrpRate: mrpPerKg > perKg ? { pricePaise: mrpPerKg, perQty: 1000 } : null,
      ...cfg,
      allowCustomQty: true,
    };
    await step(
      `${p.name}: ${rupees(perKg)}/kg, ${cfg.minQty / 1000}–${cfg.maxQty / 1000} kg in ${cfg.stepQty} g steps; ` +
        `hide "${pack.label}" pack; move stock ${pack.stock} × ${pack.label} → ${looseStock / 1000} kg loose`,
      async () => {
        const body = toBody(p, {
          variants: [
            ...p.variants.map((v) => (v.id === pack.id ? { ...v, isActive: false } : v)),
            {
              kind: 'loose',
              label: '1 kg',
              unitValue: 1,
              unit: 'kg',
              sku: `${pack.sku}-L`,
              mrp: 0,
              price: 0,
              stock: looseStock,
              lowStockThreshold: null,
              isActive: true,
              wholesaleEnabled: false,
              sellingUnit: '',
              packagingType: 'unit',
              unitsPerPack: 1,
              minimumOrderQuantity: 1,
              quantityIncrement: 1,
              wholesalePrice: null,
              bulkPricingTiers: [],
              stockSourceVariantId: null,
              returnablePackagingEnabled: false,
              crateDeposit: 0,
              loose,
            },
          ],
        });
        await updateAdminProduct(p.id, body, admin);
        if (pack.stock > 0) {
          await patchVariantStock(
            p.id,
            pack.id,
            { setTo: 0, reason: 'admin_adjustment', note: `Moved to the loose ${slug} option (sold by weight)` },
            admin,
          );
        }
      },
    );
  }

  log('\n— Renames and new options —');
  for (const slug of new Set([...Object.keys(RENAME), ...Object.keys(ADD_OPTIONS)])) {
    const p = await bySlug(slug);
    if (!p) {
      report.skipped.push(`${slug}: not found`);
      continue;
    }
    const rename = RENAME[slug] && p.name !== RENAME[slug].name ? RENAME[slug] : null;
    const adds = (ADD_OPTIONS[slug] || []).filter((o) => !p.variants.some((v) => v.label === o.label));
    if (!rename && !adds.length) {
      report.skipped.push(`${slug}: already up to date`);
      continue;
    }
    const base = p.variants[0];
    const parts = [];
    if (rename) parts.push(`"${p.name}" → "${rename.name}" (keeps ${p.variants.map((v) => `${v.label} ${rupees(v.price)}`).join(', ')})`);
    for (const o of adds) parts.push(`add ${o.label} ${rupees(o.price)} (stock 0)`);
    await step(parts.join('; '), () =>
      updateAdminProduct(
        p.id,
        toBody(p, {
          ...(rename || {}),
          variants: [
            ...p.variants,
            ...adds.map((o) => ({
              ...base,
              id: undefined,
              label: o.label,
              unitValue: o.unitValue,
              unit: o.unit,
              sku: `${base.sku}-${o.skuSuffix}`,
              mrp: o.mrp,
              price: o.price,
              stock: 0,
              isActive: true,
              stockSourceVariantId: null,
            })),
          ],
        }),
        admin,
      ),
    );
  }

  log('\n— New products —');
  for (const np of NEW_PRODUCTS) {
    if (await Product.exists({ slug: np.slug })) {
      report.skipped.push(`${np.slug}: already exists`);
      continue;
    }
    const category = await Category.findOne({ slug: np.categorySlug }).select('_id').lean();
    if (!category) {
      report.skipped.push(`${np.slug}: category ${np.categorySlug} not found`);
      continue;
    }
    await step(`add ${np.name} ${np.variants.map((v) => `${v.label} ${rupees(v.price)}`).join(', ')} (stock 0)`, () =>
      createAdminProduct(
        upsertAdminProductBodySchema.parse({
          name: np.name,
          nameHi: np.nameHi,
          slug: np.slug,
          brand: np.brand,
          category: String(category._id),
          tags: np.tags,
          variants: np.variants.map(({ label, unitValue, unit, price, mrp, sku }) => ({ label, unitValue, unit, price, mrp, sku, stock: 0 })),
        }),
        admin,
      ),
    );
  }

  log('\n— Photos —');
  for (const [slug, sourceUrl] of Object.entries(PHOTOS)) {
    const doc = await Product.findOne({ slug }).select('_id name nameHi images').lean();
    if (!doc && !apply && NEW_PRODUCTS.some((n) => n.slug === slug)) {
      log(`◦ photo for ${slug} (new product)`);
      continue;
    }
    if (!doc) {
      report.skipped.push(`photo ${slug}: product not found`);
      continue;
    }
    if (doc.images?.[0]?.url === sourceUrl || doc.images?.[0]?.publicId === `mks/products/${slug}`) {
      report.skipped.push(`photo ${slug}: already set`);
      continue;
    }
    const replacing = doc.images?.length ? ' (replaces the current photo)' : '';
    await step(`photo for ${slug}${replacing}`, async () => {
      const img = upload ? await upload({ sourceUrl, key: slug }) : { url: sourceUrl, publicId: '' };
      const fresh = await Product.findById(doc._id).select('name nameHi').lean();
      await Product.updateOne(
        { _id: doc._id },
        { $set: { images: [{ url: img.url, publicId: img.publicId, altEn: fresh.name.slice(0, 120), altHi: (fresh.nameHi || '').slice(0, 120) }] } },
      );
    });
  }

  return report;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const unknown = [...args].filter((a) => !['--apply', '--no-cloudinary'].includes(a));
  if (unknown.length) {
    console.error(`[catalogue] Unknown option(s): ${unknown.join(', ')}. Allowed: --apply, --no-cloudinary`);
    return 1;
  }
  if (!env.MONGODB_URI) {
    console.error('[catalogue] MONGODB_URI is empty, so this would run against a temporary in-memory database.');
    return 1;
  }
  const apply = args.has('--apply');
  const creds = { cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET };
  const useCloudinary = !args.has('--no-cloudinary') && creds.cloudName && creds.apiKey && creds.apiSecret;
  if (apply && !useCloudinary && !args.has('--no-cloudinary')) {
    console.error('[catalogue] Cloudinary is not configured. Set CLOUDINARY_* or pass --no-cloudinary to link source URLs.');
    return 1;
  }
  await connectDB();
  try {
    console.log(`[catalogue] ${apply ? 'APPLY' : 'DRY RUN — nothing is written'}`);
    const report = await runCatalogueUpdate({ apply, upload: useCloudinary ? cloudinaryUrlUploader(creds) : undefined });
    console.log(`\n[catalogue] ${apply ? `changes written: ${report.changed}` : 'dry run complete'}`);
    if (report.skipped.length) console.log(`[catalogue] skipped (${report.skipped.length}):\n  ${report.skipped.join('\n  ')}`);
    if (report.failed.length) console.log('[catalogue] failed:', report.failed);
    return report.failed.length ? 1 : 0;
  } finally {
    await disconnectDB();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main()
    .then((code) => process.exit(code))
    .catch((e) => {
      console.error('[catalogue] failed:', e.message);
      process.exit(1);
    });
}
