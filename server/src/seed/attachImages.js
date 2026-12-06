import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { TILE_PRODUCTS } from './seed.js';
import { products as seedProducts } from './data/products.js';
import { slugify } from '../utils/slugify.js';
import { signCloudinaryParams } from '../services/cloudinary.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_FILE = path.join(here, 'data', 'images.json');

/** { productSlug: imageKey } for seed products whose photo is shared under another key (e.g. loose dal). */
function imageKeyBySlug() {
  const map = new Map();
  for (const p of seedProducts) map.set(slugify(p.name), p.imageKey || slugify(p.name));
  return map;
}

export function loadImageMap(file = IMAGES_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SOURCE_UA = 'ManshuKiranaStore-ImageImport/1.0 (one-off catalogue photo import)';

/**
 * Fetches a source photo with a descriptive User-Agent, pacing requests and backing off on 429/5xx.
 * (Wikimedia rate-limits Cloudinary's own fetcher, so the bytes are fetched here and uploaded directly.)
 */
async function fetchSourceImage(url, { attempts = 5, pauseMs = 1500 } = {}) {
  if (url.startsWith('/')) {
    const localPath = path.resolve(here, '../../../client/public', url.slice(1));
    const buf = readFileSync(localPath);
    const mime = localPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return new Blob([buf], { type: mime });
  }
  for (let i = 0; i < attempts; i += 1) {
    await sleep(i === 0 ? pauseMs : pauseMs * 4 * 2 ** i);
    const res = await fetch(url, { headers: { 'User-Agent': SOURCE_UA }, signal: AbortSignal.timeout(30_000) });
    const type = res.headers.get('content-type') || '';
    if (res.ok && type.startsWith('image/')) return new Blob([await res.arrayBuffer()], { type });
    if (res.status !== 429 && res.status < 500) throw new Error(`source image ${res.status} ${type}`);
  }
  throw new Error('source image still rate-limited after retries');
}

/**
 * Uploads a source photo to Cloudinary. The public id is fixed per image key, so re-running overwrites rather
 * than duplicating assets.
 */
export function cloudinaryUrlUploader({ cloudName, apiKey, apiSecret, folder = 'mks/products' }) {
  return async ({ sourceUrl, key }) => {
    const image = await fetchSourceImage(sourceUrl);
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { folder, overwrite: 'true', public_id: key, timestamp };
    const form = new FormData();
    form.append('file', image, `${key}.jpg`);
    form.append('api_key', apiKey);
    for (const [k, v] of Object.entries(params)) form.append(k, String(v));
    form.append('signature', signCloudinaryParams(params, apiSecret));
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.secure_url) throw new Error(data?.error?.message || `Cloudinary upload failed (${res.status})`);
    return { url: data.secure_url, publicId: data.public_id || '' };
  };
}

/**
 * Fills `images` for products that have none. Touches only the `images` field, and only on products whose
 * images array is still empty at write time, so it never overwrites a photo the shop added through Admin.
 *
 * @param {object} opts
 * @param {boolean} opts.apply      false = dry run (default): report only, write nothing
 * @param {Function} [opts.upload]  ({sourceUrl, key}) => {url, publicId}; omitted = link the source URL directly
 * @param {object} [opts.imageMap]  { imageKey: sourceUrl } (defaults to seed/data/images.json)
 */
export async function attachMissingImages({ apply = false, upload, imageMap = loadImageMap(), log = () => {} } = {}) {
  const keyBySlug = imageKeyBySlug();
  const empty = await Product.find(
    { $or: [{ images: { $exists: false } }, { images: { $size: 0 } }] },
    { _id: 1, slug: 1, name: 1, nameHi: 1 },
  ).lean();

  const uploaded = new Map(); // imageKey -> {url, publicId}
  const report = {
    candidates: empty.length,
    updated: 0,
    wouldUpdate: 0,
    noPhoto: [],
    failed: [],
    categoriesCandidates: 0,
    categoriesUpdated: 0,
    categoriesWouldUpdate: 0,
  };

  for (const p of empty) {
    const key = keyBySlug.get(p.slug) || p.slug;
    const sourceUrl = imageMap[key];
    if (!sourceUrl) {
      report.noPhoto.push(p.slug);
      continue;
    }
    if (!apply) {
      report.wouldUpdate += 1;
      continue;
    }
    try {
      let img = uploaded.get(key);
      if (!img) {
        img = upload ? await upload({ sourceUrl, key }) : { url: sourceUrl, publicId: '' };
        uploaded.set(key, img);
      }
      const res = await Product.updateOne(
        { _id: p._id, $or: [{ images: { $exists: false } }, { images: { $size: 0 } }] },
        { $set: { images: [{ url: img.url, publicId: img.publicId, altEn: p.name.slice(0, 120), altHi: (p.nameHi || '').slice(0, 120) }] } },
      );
      if (res.modifiedCount === 1) {
        report.updated += 1;
        log(`  ✓ ${p.slug}`);
      }
    } catch (e) {
      report.failed.push({ slug: p.slug, error: e.message });
      log(`  ✗ ${p.slug}: ${e.message}`);
      // A credentials/permission problem will fail every upload: stop instead of repeating it 70 times.
      if (/missing permissions|invalid cloud_name|invalid api_key|invalid signature/i.test(e.message)) {
        report.stopped = e.message;
        break;
      }
    }
  }

  // Also fill empty Category.tileImage from category map, TILE_PRODUCTS, or first category product photo
  const emptyCats = await Category.find(
    { $or: [{ 'tileImage.url': { $exists: false } }, { 'tileImage.url': '' }, { tileImage: null }] },
    { _id: 1, slug: 1, name: 1, nameHi: 1 },
  ).lean();
  report.categoriesCandidates = emptyCats.length;

  for (const c of emptyCats) {
    const tileProductSlug = (TILE_PRODUCTS[c.slug] || []).find((s) => imageMap[s]);
    const key = imageMap[`category:${c.slug}`] ? `category:${c.slug}` : tileProductSlug || null;
    let sourceUrl = key ? imageMap[key] : null;
    let existingProductImg = null;
    if (!sourceUrl) {
      const prod = await Product.findOne({ category: c._id, isActive: true, 'images.0.url': { $exists: true, $ne: '' } })
        .select('images')
        .lean();
      if (prod?.images?.[0]?.url) existingProductImg = { url: prod.images[0].url, publicId: prod.images[0].publicId || '' };
    }
    if (!sourceUrl && !existingProductImg) continue;
    if (!apply) {
      report.categoriesWouldUpdate += 1;
      continue;
    }
    try {
      let img = existingProductImg || uploaded.get(key);
      if (!img) {
        img = upload ? await upload({ sourceUrl, key }) : { url: sourceUrl, publicId: '' };
        uploaded.set(key, img);
      }
      const res = await Category.updateOne(
        { _id: c._id, $or: [{ 'tileImage.url': { $exists: false } }, { 'tileImage.url': '' }, { tileImage: null }] },
        {
          $set: {
            image: img.url,
            tileImage: {
              url: img.url,
              publicId: img.publicId || '',
              altEn: c.name.slice(0, 120),
              altHi: (c.nameHi || '').slice(0, 120),
            },
          },
        },
      );
      if (res.modifiedCount === 1) {
        report.categoriesUpdated += 1;
        log(`  ✓ category:${c.slug}`);
      }
    } catch (e) {
      report.failed.push({ slug: `category:${c.slug}`, error: e.message });
    }
  }
  return report;
}
