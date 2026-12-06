import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { HOUSEHOLD_MIGRATION_KEY, syncHouseholdCatalog, syncHouseholdCatalogOnce } from '../src/seed/syncHousehold.js';

let app;
let householdCat;

beforeAll(async () => {
  app = await setupTestApp();
  householdCat = (await Category.findOne({ slug: 'household' })) || (await Category.create({ name: 'Household Sync Test', slug: 'household', isActive: true }));
  await Product.deleteMany({ category: householdCat._id });
  await Product.create([
    {
      name: 'Dishwash Bar',
      slug: 'dishwash-bar',
      brand: '',
      category: householdCat._id,
      images: [],
      variants: [{ kind: 'packaged', label: 'piece', unitValue: 1, unit: 'piece', sku: 'SYNC-0068', mrp: 1000, price: 1000, stock: 10 }],
    },
    {
      name: 'Dishwash Liquid',
      slug: 'dishwash-liquid',
      brand: '',
      category: householdCat._id,
      images: [{ url: 'https://old.test/uk.jpg', altEn: 'old' }],
      variants: [{ kind: 'packaged', label: '500 ml', unitValue: 500, unit: 'ml', sku: 'SYNC-0069', mrp: 10500, price: 10500, stock: 10 }],
    },
    {
      name: 'Toilet Cleaner',
      slug: 'toilet-cleaner',
      brand: '',
      category: householdCat._id,
      images: [{ url: 'https://old.test/pl.jpg', altEn: 'old' }],
      variants: [{ kind: 'packaged', label: '500 ml', unitValue: 500, unit: 'ml', sku: 'SYNC-0073', mrp: 9500, price: 9500, stock: 10 }],
    },
    {
      name: 'Phenyl',
      slug: 'phenyl',
      brand: '',
      category: householdCat._id,
      images: [],
      variants: [{ kind: 'packaged', label: '1 L', unitValue: 1, unit: 'l', sku: 'SYNC-0074', mrp: 6500, price: 6500, stock: 10 }],
    },
    {
      name: 'Garbage Bags',
      slug: 'garbage-bags',
      brand: '',
      category: householdCat._id,
      images: [],
      variants: [{ kind: 'packaged', label: 'pack', unitValue: 1, unit: 'pack', sku: 'SYNC-0075', mrp: 6000, price: 6000, stock: 10 }],
    },
    {
      name: 'Tissue Paper',
      slug: 'tissue-paper',
      brand: '',
      category: householdCat._id,
      images: [{ url: 'https://old.test/tissue.jpg', altEn: 'Tissue' }],
      variants: [{ kind: 'packaged', label: 'pack', unitValue: 1, unit: 'pack', sku: 'SYNC-0077', mrp: 5000, price: 5000, stock: 10 }],
    },
  ]);
});

afterAll(teardown);

describe('syncHouseholdCatalog', () => {
  it('updates Vim Bar/Liquid, Harpic Blue+Red, Phenyl/Garbage photos, removes Tissue Paper, and marks migration once', async () => {
    const upload = async ({ key }) => ({ url: `https://res.cloudinary.test/mks/products/${key}.jpg`, publicId: `mks/products/${key}` });
    const res = await syncHouseholdCatalog({ apply: true, upload });
    expect(res.failed).toEqual([]);
    expect(res.removedTissuePaper).toBe(true);
    expect(res.created).toContain('harpic-bathroom-cleaner-red');

    const vimBar = await Product.findOne({ slug: 'dishwash-bar' }).lean();
    expect(vimBar.name).toBe('Vim Dishwash Bar');
    expect(vimBar.brand).toBe('Vim');
    expect(vimBar.images[0].url).toContain('vim-dishwash-bar');

    const vimLiq = await Product.findOne({ slug: 'dishwash-liquid' }).lean();
    expect(vimLiq.name).toBe('Vim Dishwash Liquid');
    expect(vimLiq.images[0].url).toContain('vim-dishwash-liquid');

    const harpicBlue = await Product.findOne({ slug: 'toilet-cleaner' }).lean();
    expect(harpicBlue.name).toBe('Harpic Power Plus Toilet Cleaner (Blue)');
    expect(harpicBlue.images[0].url).toContain('harpic-blue');

    const harpicRed = await Product.findOne({ slug: 'harpic-bathroom-cleaner-red' }).lean();
    expect(harpicRed.name).toBe('Harpic Bathroom Cleaner (Red)');
    expect(harpicRed.images[0].url).toContain('harpic-red');

    const phenyl = await Product.findOne({ slug: 'phenyl' }).lean();
    expect(phenyl.images[0].url).toContain('phenyl');

    const gb = await Product.findOne({ slug: 'garbage-bags' }).lean();
    expect(gb.images[0].url).toContain('garbage-bags');

    const tissue = await Product.findOne({ slug: 'tissue-paper' }).lean();
    expect(tissue).toBeNull();

    // Idempotent StoreSettings migration guard
    await StoreSettings.updateOne({ _id: 'store' }, { $pull: { appliedMigrations: HOUSEHOLD_MIGRATION_KEY } });
    const first = await syncHouseholdCatalogOnce();
    expect(first.skipped).toBe(false);
    const second = await syncHouseholdCatalogOnce();
    expect(second.skipped).toBe(true);
  });
});
