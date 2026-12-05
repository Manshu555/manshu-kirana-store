import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { editDistance } from '../src/services/search.service.js';

let app;
beforeAll(async () => {
  app = await setupTestApp();
});
afterAll(teardown);

const list = (qs) => request(app).get(`/api/v1/products?${qs}`).expect(200).then((r) => r.body.data);

describe('product detail', () => {
  it('returns full detail with variants, unit prices and related products', async () => {
    const res = await request(app).get('/api/v1/products/aashirvaad-shudh-chakki-atta').expect(200);
    const { product, related } = res.body.data;
    expect(product.name).toBe('Aashirvaad Shudh Chakki Atta');
    expect(product.variants.map((v) => v.label)).toEqual(['1 kg', '5 kg', '10 kg']);
    expect(product.variants[1].unitPrice).toEqual({ per: 'kg', value: 5780 }); // ₹289 / 5 kg
    expect(product.description).toBeTruthy();
    expect(product.category.slug).toBe('atta-rice-dal');
    expect(related.length).toBeGreaterThan(0);
    expect(related.some((p) => p.id === product.id)).toBe(false);
    expect(related.every((p) => p.category.slug === 'atta-rice-dal')).toBe(true);
  });

  it('404s for unknown or malformed slugs', async () => {
    await request(app).get('/api/v1/products/does-not-exist').expect(404);
    await request(app).get('/api/v1/products/bad$slug').expect(400);
  });

  it('reviews endpoint returns an honest empty summary when there are no reviews', async () => {
    const res = await request(app).get('/api/v1/products/amul-butter-pasteurised/reviews').expect(200);
    expect(res.body.data).toMatchObject({ total: 0, items: [], summary: { count: 0, average: null } });
  });
});

describe('filters & facets', () => {
  it('filters by multiple brands', async () => {
    const d = await list('brand=Amul,Britannia&limit=60');
    expect(d.total).toBeGreaterThan(0);
    expect(d.items.every((p) => ['Amul', 'Britannia'].includes(p.brand))).toBe(true);
  });

  it('brand facet ignores the brand filter so shoppers can add more brands', async () => {
    const d = await list('category=dairy-bakery&brand=Amul');
    expect(d.facets.brands.map((b) => b.name)).toEqual(expect.arrayContaining(['Amul', 'Britannia']));
    expect(d.items.every((p) => p.brand === 'Amul')).toBe(true);
  });

  it('filters by price range given in rupees (uses lowest pack price)', async () => {
    const d = await list('minPrice=50&maxPrice=100&limit=60');
    expect(d.total).toBeGreaterThan(0);
    for (const p of d.items) {
      const min = Math.min(...p.variants.map((v) => v.price));
      expect(min).toBeGreaterThanOrEqual(5000);
      expect(min).toBeLessThanOrEqual(10000);
    }
  });

  it('in-stock filter hides sold-out products', async () => {
    const all = await list('category=baby-care&limit=60');
    const stocked = await list('category=baby-care&inStock=true&limit=60');
    expect(stocked.total).toBe(all.total - 1); // Johnson's Baby Oil is out of stock
    expect(stocked.items.every((p) => p.inStock)).toBe(true);
    expect(all.facets.inStockCount).toBe(stocked.total);
  });

  it('returns a price range and category facet', async () => {
    const d = await list('q=amul');
    expect(d.facets.priceRange.min).toBeLessThanOrEqual(d.facets.priceRange.max);
    expect(d.facets.categories.length).toBeGreaterThan(1);
  });

  it('category + search can be combined', async () => {
    const d = await list('q=amul&category=frozen-food');
    expect(d.items.map((p) => p.name)).toEqual(['Amul Vanilla Magic Ice Cream']);
  });
});

describe('search quality', () => {
  it('ranks the closest match first', async () => {
    const d = await list('q=amul butter');
    expect(d.sort).toBe('relevance');
    expect(d.items[0].name).toBe('Amul Butter Pasteurised');
  });

  it('searches by category name', async () => {
    const d = await list('q=beverages&limit=60');
    expect(d.total).toBeGreaterThan(5);
    expect(d.items.every((p) => p.category.slug === 'beverages')).toBe(true);
  });

  it('understands Hindi names', async () => {
    const d = await list('q=pyaz');
    expect(d.items[0].name).toBe('Fresh Onion');
  });

  it('ignores apostrophes in brand names', async () => {
    const d = await list('q=haldirams');
    expect(d.items.every((p) => p.brand === "Haldiram's")).toBe(true);
    expect(d.total).toBeGreaterThan(2);
  });

  it('corrects typos when nothing matches and reports the correction', async () => {
    const d = await list('q=aashirvad');
    expect(d.search.correctedQuery).toBe('aashirvaad');
    expect(d.items[0].brand).toBe('Aashirvaad');
  });

  it('corrects typos in suggestions', async () => {
    const res = await request(app).get('/api/v1/search/suggest?q=nescaf').expect(200);
    expect(res.body.data.products[0]?.name).toMatch(/Nescafe/);
  });

  it('gives an empty result, not a wrong guess, for nonsense', async () => {
    const d = await list('q=xqzvbn');
    expect(d.total).toBe(0);
    expect(d.search.correctedQuery).toBeNull();
  });

  it('edit distance helper', () => {
    expect(editDistance('aata', 'atta')).toBe(1);
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('a', 'abcdef', 2)).toBe(3);
  });
});
