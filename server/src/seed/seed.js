import { pathToFileURL } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import {
  DEFAULT_DAILY_CUTOFF_TIME,
  DEFAULT_DAILY_DELIVERY_WINDOW,
  DEFAULT_DELIVERY_RADIUS_KM,
} from '../models/geoSchema.js';
import { slugify } from '../utils/slugify.js';
import { pricePerDisplayUnit } from '@mks/shared/pricing';
import { buildProductSearchIndex } from '../services/hindiDictionary.js';
import { categories } from './data/categories.js';
import { products } from './data/products.js';
import { bannerHindi, categoryHindi, productHindi } from './data/hindi.js';

// Representative product photo per category tile (picture-first navigation, §23.4)
export const TILE_PRODUCTS = {
  'fresh-vegetables': ['tomato-hybrid', 'fresh-onion', 'coriander-leaves'],
  'fruits-vegetables': ['tomato-hybrid', 'fresh-onion', 'coriander-leaves'],
  'dairy-bakery': ['amul-taaza-toned-milk', 'amul-butter-pasteurised'],
  'atta-rice-dal': ['aashirvaad-shudh-chakki-atta', 'tata-sampann-toor-dal'],
  'oil-masala': ['fortune-sunlite-refined-sunflower-oil', 'everest-turmeric-powder'],
  'snacks-namkeen': ['haldiram-s-aloo-bhujia', 'parle-g-gold-biscuits'],
  beverages: ['tata-tea-gold', 'coca-cola-soft-drink', 'red-label-tea'],
  'personal-care': ['dettol-original-soap', 'colgate-strong-teeth-toothpaste'],
  household: ['surf-excel-easy-wash-detergent-powder', 'vim-dishwash-bar'],
  'frozen-food': ['safal-frozen-green-peas', 'mccain-french-fries'],
  'baby-care': ['himalaya-gentle-baby-wipes', 'pampers-all-round-protection-pants-m'],
};

const here = path.dirname(fileURLToPath(import.meta.url));
const imagesFile = path.join(here, 'data', 'images.json');

const rupees = (r) => Math.round(r * 100);

function makeSku(brand, name, label, used) {
  const initials = (s) =>
    slugify(s)
      .split('-')
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  const size = label.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8);
  let base = `${initials(brand).slice(0, 3) || 'MKS'}-${initials(name).slice(0, 5)}-${size}`;
  let sku = base;
  let n = 2;
  while (used.has(sku)) sku = `${base}-${n++}`;
  used.add(sku);
  return sku;
}

/** Deterministic pseudo-random so seeds are reproducible. */
function seeded(i) {
  const x = Math.sin(i * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export const defaultSettings = {
  _id: 'store',
  storeName: 'Manshu Kirana Store',
  tagline: 'Fresh groceries from your neighbourhood store',
  contactPhone: '+91 99078 57157',
  whatsappNumber: '919907857157',
  email: 'hello@manshukirana.example',
  address: 'Shop No. 05, Bus Stand, Jarhagaon, Pendridih',
  city: 'Mungeli District, Chhattisgarh 495330',
  mode: 'auto',
  businessHours: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => ({
    day,
    open: '07:00',
    close: day === 'sun' ? '14:00' : '22:00',
    closed: false,
  })),
  deliveryWindows: [
    { id: 'morning', label: '7:00 AM – 10:00 AM', start: '07:00', end: '10:00', days: [], cutoffMinutes: 60, capacity: 25 },
    { id: 'midday', label: '11:00 AM – 2:00 PM', start: '11:00', end: '14:00', days: [], cutoffMinutes: 60, capacity: 25 },
    { id: 'evening', label: '5:00 PM – 8:30 PM', start: '17:00', end: '20:30', days: [], cutoffMinutes: 60, capacity: 30 },
  ],
  pickupWindows: [
    { id: 'pickup-day', label: '8:00 AM – 9:00 PM', start: '08:00', end: '21:00', days: [], cutoffMinutes: 30, capacity: 0 },
  ],
  // Daily batch delivery defaults (storeCoordinates intentionally left null until admin sets real pin)
  storeCoordinates: null,
  deliveryRadiusKm: DEFAULT_DELIVERY_RADIUS_KM,
  dailyCutoffTime: DEFAULT_DAILY_CUTOFF_TIME,
  dailyDeliveryWindow: { ...DEFAULT_DAILY_DELIVERY_WINDOW },
  deliveryFee: rupees(30),
  freeDeliveryAbove: rupees(499),
  minOrderAmount: rupees(199),
  deliveryPincodes: [
    { pincode: '495330', area: 'Jarhagaon, Pendridih (Mungeli)' },
    { pincode: '110001', area: 'Sample Area 1 (replace with your pincodes)' },
    { pincode: '110002', area: 'Sample Area 2' },
    { pincode: '110003', area: 'Sample Area 3' },
  ],
  pickupEnabled: true,
  pickupAddress: 'Shop No. 05, Bus Stand, Jarhagaon, Pendridih, Mungeli District, Chhattisgarh 495330',
  pickupInstructions: 'Show your order ID at the counter. Orders are held until closing time on the pickup day.',
  banners: [
    {
      id: 'fresh-daily',
      eyebrow: 'Picked this morning',
      title: 'Fresh vegetables & greens, straight to your door',
      subtitle: 'Hand-sorted by us every day, with daily deals on seasonal vegetables.',
      ctaLabel: 'Shop fresh',
      ctaLink: '/category/fresh-vegetables',
      theme: 'green',
    },
    {
      id: 'free-delivery',
      eyebrow: 'Free delivery',
      title: 'Free home delivery on orders above ₹499',
      subtitle: 'Choose a delivery slot that suits you — morning, afternoon or evening.',
      ctaLabel: 'Start shopping',
      ctaLink: '/products',
      theme: 'saffron',
    },
    {
      id: 'monthly-ration',
      eyebrow: 'Monthly ration',
      title: 'Stock up on atta, rice, dal & oil',
      subtitle: 'Bigger packs, better prices on kitchen staples.',
      ctaLabel: 'Shop staples',
      ctaLink: '/category/atta-rice-dal',
      theme: 'leaf',
    },
  ],
};

export async function runSeed({ quiet = false, reset = true } = {}) {
  const log = (...a) => !quiet && console.log(...a);
  const images = existsSync(imagesFile) ? JSON.parse(readFileSync(imagesFile, 'utf8')) : {};

  if (reset) {
    await Promise.all([Category.deleteMany({}), Product.deleteMany({}), StoreSettings.deleteMany({})]);
  }
  await Promise.all([Category.syncIndexes(), Product.syncIndexes()]);

  await StoreSettings.create({
    ...defaultSettings,
    banners: defaultSettings.banners.map((b) => ({ ...b, ...(bannerHindi[b.id] || {}) })),
    pickupInstructionsHi: 'काउंटर पर अपना ऑर्डर नंबर दिखाएँ। ऑर्डर उसी दिन दुकान बंद होने तक रखा जाता है।',
  });

  const catDocs = await Category.insertMany(
    categories.map((c, i) => {
      const hi = categoryHindi[c.slug] || {};
      const tileSlug = (TILE_PRODUCTS[c.slug] || []).find((slug) => images[slug]);
      return {
        ...c,
        ...hi,
        sortOrder: i + 1,
        homeOrder: i + 1,
        image: images[`category:${c.slug}`] || '',
        tileImage: tileSlug ? { url: images[tileSlug], altEn: c.name, altHi: hi.nameHi || '' } : undefined,
      };
    }),
  );
  const catBySlug = new Map(catDocs.map((c) => [c.slug, c._id]));
  log(`Inserted ${catDocs.length} categories`);

  const usedSkus = new Set();
  const now = Date.now();
  const docs = products.map((p, i) => {
    const slug = slugify(p.name);
    const category = catBySlug.get(p.category);
    if (!category) throw new Error(`Unknown category ${p.category} for ${p.name}`);
    const best = p.flags.includes('b');
    const imgSlug = p.imageKey || slug;
    const baseDoc = {
      name: p.name,
      nameHi: productHindi[p.name] || '',
      slug,
      brand: p.brand,
      category,
      description:
        p.description ||
        `${p.name} from ${p.brand}. Sourced fresh and stored carefully at Manshu Kirana Store, packed on the day of delivery.`,
      descriptionHi: productHindi[p.name]
        ? `${productHindi[p.name]}। मनशु किराना स्टोर पर ध्यान से रखा गया, डिलीवरी वाले दिन पैक किया जाता है।`
        : '',
      images: images[imgSlug] ? [{ url: images[imgSlug], altEn: p.name, altHi: productHindi[p.name] || '' }] : [],
      tags: p.tags,
      searchKeywords: [...new Set([...p.tags, slugify(p.brand).replace(/-/g, ' ')])],
      searchKeywordsHi: p.searchKeywordsHi || [],
      variants: p.variants.map((v) => {
        if (!Array.isArray(v) && v?.kind === 'loose') {
          const price = pricePerDisplayUnit(v.loose, 'rate');
          const mrp = pricePerDisplayUnit(v.loose, 'mrp') ?? price;
          return {
            kind: 'loose',
            label: v.label || `1 ${v.loose.displayUnit}`,
            unitValue: 1,
            unit: v.loose.displayUnit,
            sku: makeSku(p.brand, p.name, v.skuSuffix || 'LOOSE', usedSkus),
            mrp,
            price,
            stock: v.stock,
            loose: v.loose,
          };
        }
        const [label, unitValue, unit, mrp, price, stock] = v;
        return {
          kind: 'packaged',
          label,
          unitValue,
          unit,
          sku: makeSku(p.brand, p.name, label, usedSkus),
          mrp: rupees(mrp),
          price: rupees(price),
          stock,
        };
      }),
      isBestSeller: best,
      isDailyEssential: p.flags.includes('d'),
      isFeatured: p.flags.includes('f'),
      soldCount: Math.round((best ? 300 : 40) + seeded(i) * (best ? 500 : 200)),
      createdAt: new Date(now - (products.length - i) * 3600 * 1000 * 6),
    };
    return { ...baseDoc, ...buildProductSearchIndex(baseDoc) };
  });
  const inserted = await Product.insertMany(docs);
  log(`Inserted ${inserted.length} products (${docs.reduce((n, d) => n + d.variants.length, 0)} variants)`);

  return { categories: catDocs.length, products: inserted.length };
}

// CLI: `npm run seed` (requires MONGODB_URI; wipes catalogue + settings)
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { env } = await import('../config/env.js');
  const { connectDB, disconnectDB } = await import('../config/db.js');
  if (!env.MONGODB_URI) {
    console.error('MONGODB_URI is empty. In development the server seeds its in-memory database automatically on start.');
    process.exit(1);
  }
  if (env.isProd && !process.argv.includes('--yes')) {
    console.error('Refusing to wipe a production database without --yes');
    process.exit(1);
  }
  await connectDB();
  try {
    await runSeed();
  } finally {
    await disconnectDB();
    await mongoose.disconnect().catch(() => {});
  }
}
