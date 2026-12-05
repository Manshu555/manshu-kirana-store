import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Product } from '../models/Product.js';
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

/**
 * Uploads a remote image to Cloudinary by URL (Cloudinary fetches it; nothing is downloaded here).
 * The public id is fixed per image key, so re-running overwrites rather than duplicating assets.
 */
export function cloudinaryUrlUploader({ cloudName, apiKey, apiSecret, folder = 'mks/products' }) {
  return async ({ sourceUrl, key }) => {
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { folder, overwrite: 'true', public_id: key, timestamp };
    const form = new FormData();
    form.append('file', sourceUrl);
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
  const report = { candidates: empty.length, updated: 0, wouldUpdate: 0, noPhoto: [], failed: [] };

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
    }
  }
  return report;
}
