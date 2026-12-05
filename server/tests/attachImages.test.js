import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { attachMissingImages, loadImageMap } from '../src/seed/attachImages.js';

const snapshot = (p) => JSON.stringify({ price: p.variants.map((v) => [v.sku, v.price, v.mrp, v.stock]), category: String(p.category), name: p.name, slug: p.slug });

beforeAll(async () => {
  await setupTestApp();
  // Simulate the live database: every product has lost its photos, except one the shop set in Admin.
  await Product.updateMany({}, { $set: { images: [] } });
  await Product.updateOne({ slug: 'tomato-hybrid' }, { $set: { images: [{ url: 'https://example.test/own.jpg', altEn: 'own' }] } });
});
afterAll(teardown);

describe('attachMissingImages', () => {
  it('dry run writes nothing', async () => {
    const r = await attachMissingImages({ apply: false });
    expect(r.wouldUpdate).toBeGreaterThan(0);
    expect(await Product.countDocuments({ 'images.0': { $exists: true } })).toBe(1);
  });

  it('fills only empty images, never other fields or Admin photos, and is idempotent', async () => {
    const before = new Map((await Product.find().lean()).map((p) => [p.slug, snapshot(p)]));
    const uploads = [];
    const upload = async ({ sourceUrl, key }) => {
      uploads.push(key);
      return { url: `https://res.cloudinary.test/${key}.jpg`, publicId: `mks/products/${key}`, sourceUrl };
    };
    const r = await attachMissingImages({ apply: true, upload });
    expect(r.failed).toEqual([]);
    expect(r.updated).toBe(r.candidates - r.noPhoto.length);
    expect(new Set(uploads).size).toBe(uploads.length); // shared image keys uploaded once

    const own = await Product.findOne({ slug: 'tomato-hybrid' }).lean();
    expect(own.images[0].url).toBe('https://example.test/own.jpg');

    const map = loadImageMap();
    for (const p of await Product.find().lean()) {
      expect(snapshot(p)).toBe(before.get(p.slug));
      if (p.slug !== 'tomato-hybrid' && !r.noPhoto.includes(p.slug)) {
        expect(p.images).toHaveLength(1);
        expect(p.images[0].url).toMatch(/^https:\/\/res\.cloudinary\.test\//);
        expect(p.images[0].altEn).toBe(p.name);
      }
    }
    expect(Object.keys(map).length).toBeGreaterThan(0);

    const again = await attachMissingImages({ apply: true, upload });
    expect(again.updated).toBe(0);
    expect(again.categoriesUpdated).toBe(0);
  });

  it('fills empty category tileImage without overwriting Admin category tileImage', async () => {
    await Category.updateMany({}, { $set: { tileImage: { url: '', publicId: '' }, image: '' } });
    await Category.updateOne(
      { slug: 'dairy-bakery' },
      { $set: { tileImage: { url: 'https://example.test/custom-dairy.jpg', altEn: 'Custom' } } },
    );
    const upload = async ({ sourceUrl, key }) => ({ url: `https://res.cloudinary.test/${key}.jpg`, publicId: key, sourceUrl });
    const res = await attachMissingImages({ apply: true, upload });
    expect(res.categoriesUpdated).toBeGreaterThan(0);

    const dairy = await Category.findOne({ slug: 'dairy-bakery' }).lean();
    expect(dairy.tileImage.url).toBe('https://example.test/custom-dairy.jpg');

    const bev = await Category.findOne({ slug: 'beverages' }).lean();
    expect(bev.tileImage.url).toMatch(/^https:\/\/res\.cloudinary\.test\//);
  });
});
