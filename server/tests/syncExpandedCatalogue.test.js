import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { EXPANDED_MIGRATION_KEY, syncExpandedCatalogue, syncExpandedCatalogueOnce } from '../src/seed/syncExpandedCatalogue.js';

let app;

beforeAll(async () => {
  app = await setupTestApp();
});

afterAll(teardown);

describe('syncExpandedCatalogue', () => {
  it('adds oral care, soaps, face washes, Campa, water pouches, and wholesale crate/bori variants without breaking retail prices', async () => {
    const colgateBefore = await Product.findOne({ slug: 'colgate-strong-teeth-toothpaste' }).lean();
    const existingPrice = colgateBefore.variants.find((v) => v.label === '200 g').price;

    const upload = async ({ key }) => ({ url: `https://res.cloudinary.test/mks/products/${key}.jpg`, publicId: key });
    const res = await syncExpandedCatalogue({ apply: true, upload });
    expect(res.failed).toEqual([]);
    expect(res.created.length).toBeGreaterThanOrEqual(25);

    // Check toothpastes, toothpowder, toothbrushes
    const colgateAfter = await Product.findOne({ slug: 'colgate-strong-teeth-toothpaste' }).lean();
    expect(colgateAfter.variants.find((v) => v.label === '200 g').price).toBe(existingPrice);
    expect(colgateAfter.variants.some((v) => v.label === '50 g')).toBe(true);
    expect(colgateAfter.variants.some((v) => v.label === '100 g')).toBe(true);

    expect(await Product.exists({ slug: 'colgate-maxfresh-red' })).toBeTruthy();
    expect(await Product.exists({ slug: 'colgate-visible-white-purple' })).toBeTruthy();
    expect(await Product.exists({ slug: 'colgate-sensitive' })).toBeTruthy();
    expect(await Product.exists({ slug: 'colgate-cibaca' })).toBeTruthy();
    expect(await Product.exists({ slug: 'dabur-red-toothpaste' })).toBeTruthy();
    expect(await Product.exists({ slug: 'dabur-babool' })).toBeTruthy();
    expect(await Product.exists({ slug: 'closeup-red' })).toBeTruthy();
    expect(await Product.exists({ slug: 'closeup-ever-fresh' })).toBeTruthy();
    expect(await Product.exists({ slug: 'patanjali-dant-kanti' })).toBeTruthy();
    expect(await Product.exists({ slug: 'sensodyne-repair-protect' })).toBeTruthy();
    expect(await Product.exists({ slug: 'sensodyne-fresh-mint' })).toBeTruthy();
    expect(await Product.exists({ slug: 'vicco-vajradanti' })).toBeTruthy();
    expect(await Product.exists({ slug: 'dabur-lal-dant-manjan' })).toBeTruthy();

    const zigzag = await Product.findOne({ slug: 'colgate-zig-zag-toothbrush' }).lean();
    expect(zigzag.variants.map((v) => v.label)).toEqual(expect.arrayContaining(['Single (1 pc)', 'Pack of 2', 'Pack of 4']));
    expect(await Product.exists({ slug: 'oral-b-pro-health-toothbrush' })).toBeTruthy();
    expect(await Product.exists({ slug: 'sensodyne-toothbrush' })).toBeTruthy();

    // Check soaps (9) and face washes (6)
    expect(await Product.exists({ slug: { $in: ['lux-rose-glow-soap', 'lux-soft-glow-soap'] } })).toBeTruthy();
    for (const slug of [
      'lifebuoy-total-10-soap',
      'dettol-original-soap',
      'santoor-sandal-turmeric-soap',
      'dove-cream-beauty-bathing-bar',
      'pears-pure-gentle-soap',
      'godrej-no-1-sandal-turmeric-soap',
      'cinthol-original-soap',
      'fiama-gel-bar',
      'himalaya-purifying-neem-face-wash',
      'garnier-men-acno-fight-face-wash',
      'ponds-pure-detox-charcoal-face-wash',
      'clean-clear-foaming-face-wash',
      'nivea-men-deep-impact-face-wash',
      'mamaearth-ubtan-face-wash',
    ]) {
      expect(await Product.exists({ slug })).toBeTruthy();
    }

    // Check cold drinks (Campa + Coke crates) & water pouches + bulk atta/rice/sugar bori
    const campaCola = await Product.findOne({ slug: 'campa-cola-soft-drink' }).lean();
    expect(campaCola.variants.some((v) => v.wholesaleEnabled && v.packagingType === 'crate' && v.unitsPerPack === 9)).toBe(true);
    expect(campaCola.variants.some((v) => v.wholesaleEnabled && v.packagingType === 'carton' && v.unitsPerPack === 30)).toBe(true);

    const waterPouches = await Product.findOne({ slug: 'packaged-drinking-water-pouches' }).lean();
    expect(waterPouches.variants.some((v) => v.wholesaleEnabled && v.packagingType === 'bag' && v.unitsPerPack === 100)).toBe(true);

    const coke = await Product.findOne({ slug: 'coca-cola-soft-drink' }).lean();
    expect(coke.variants.some((v) => v.wholesaleEnabled && v.packagingType === 'crate' && v.unitsPerPack === 24)).toBe(true);

    const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
    expect(atta.variants.some((v) => v.wholesaleEnabled && v.packagingType === 'bag')).toBe(true);

    // Idempotent StoreSettings migration check
    await StoreSettings.updateOne({ _id: 'store' }, { $pull: { appliedMigrations: EXPANDED_MIGRATION_KEY } });
    const first = await syncExpandedCatalogueOnce();
    expect(first.skipped).toBe(false);
    const second = await syncExpandedCatalogueOnce();
    expect(second.skipped).toBe(true);
  });
});
