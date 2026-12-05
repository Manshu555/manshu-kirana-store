import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { verifyTransactions } from '../src/config/db.js';

let app;
beforeAll(async () => {
  app = await setupTestApp();
});
afterAll(teardown);

describe('database', () => {
  it('runs on a replica set that supports transactions', async () => {
    const info = await verifyTransactions();
    expect(info.setName).toBeTruthy();
  });
});

describe('GET /api/v1/health', () => {
  it('reports ok with a connected database', async () => {
    const res = await request(app).get('/api/v1/health').expect(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'connected' });
  });
});

describe('GET /api/v1/categories', () => {
  it('returns the 10 seeded categories in order with product counts', async () => {
    const res = await request(app).get('/api/v1/categories').expect(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0]).toMatchObject({ name: 'Fruits & Vegetables', slug: 'fruits-vegetables' });
    expect(res.body.data.every((c) => c.productCount > 0)).toBe(true);
  });
});

describe('GET /api/v1/products/sections/home', () => {
  it('returns all six homepage sections with products', async () => {
    const res = await request(app).get('/api/v1/products/sections/home').expect(200);
    const keys = res.body.data.map((s) => s.key);
    expect(keys).toEqual(
      expect.arrayContaining(['best-sellers', 'special-offers', 'daily-essentials', 'popular', 'fresh-arrivals', 'recommended']),
    );
    for (const s of res.body.data) expect(s.products.length).toBeGreaterThan(0);
  });

  it('exposes money as integer paise and never leaks internal fields', async () => {
    const res = await request(app).get('/api/v1/products/sections/home').expect(200);
    const p = res.body.data[0].products[0];
    expect(Number.isInteger(p.variants[0].price)).toBe(true);
    expect(p).not.toHaveProperty('soldCount');
    expect(p).not.toHaveProperty('__v');
  });

  it('special offers are ordered by discount and have at least 10% off', async () => {
    const res = await request(app).get('/api/v1/products/sections/home').expect(200);
    const offers = res.body.data.find((s) => s.key === 'special-offers').products;
    const best = offers.map((p) => Math.max(...p.variants.filter((v) => v.stock > 0).map((v) => (v.mrp - v.price) / v.mrp)));
    expect(best.every((d) => d >= 0.1)).toBe(true);
    expect([...best].sort((a, b) => b - a)).toEqual(best);
  });

  it('only shows ratings backed by reviews', async () => {
    const res = await request(app).get('/api/v1/products/sections/home').expect(200);
    for (const s of res.body.data) for (const p of s.products) expect(p.rating).toBeNull();
  });
});

describe('GET /api/v1/products', () => {
  it('filters by category', async () => {
    const res = await request(app).get('/api/v1/products?category=dairy-bakery&limit=60').expect(200);
    expect(res.body.data.total).toBeGreaterThan(0);
    expect(res.body.data.items.every((p) => p.category.slug === 'dairy-bakery')).toBe(true);
  });

  it('404s for an unknown category', async () => {
    await request(app).get('/api/v1/products?category=nope').expect(404);
  });

  it('sorts by price ascending', async () => {
    const res = await request(app).get('/api/v1/products?sort=price_asc&limit=60').expect(200);
    const mins = res.body.data.items.map((p) => Math.min(...p.variants.map((v) => v.price)));
    expect([...mins].sort((a, b) => a - b)).toEqual(mins);
  });

  it('paginates', async () => {
    const a = await request(app).get('/api/v1/products?limit=10&page=1').expect(200);
    const b = await request(app).get('/api/v1/products?limit=10&page=2').expect(200);
    expect(a.body.data.totalPages).toBeGreaterThan(1);
    const idsA = new Set(a.body.data.items.map((p) => p.id));
    expect(b.body.data.items.some((p) => idsA.has(p.id))).toBe(false);
  });

  it('rejects invalid sort values', async () => {
    await request(app).get('/api/v1/products?sort=hack').expect(400);
  });

  it('marks out-of-stock and low-stock variants', async () => {
    const res = await request(app).get('/api/v1/products?category=baby-care&limit=60').expect(200);
    const oil = res.body.data.items.find((p) => p.name === "Johnson's Baby Oil");
    expect(oil.variants[0].stockStatus).toBe('out_of_stock');
    expect(oil.inStock).toBe(false);
    const dabur = res.body.data.items.find((p) => p.name.startsWith('Dabur'));
    expect(dabur.variants[0].stockStatus).toBe('low_stock');
  });
});

describe('search', () => {
  it('handles Hindi/spelling variants (aata → atta) without substring false-positives', async () => {
    const res = await request(app).get('/api/v1/search/suggest?q=aata').expect(200);
    const names = res.body.data.products.map((p) => p.name);
    expect(names.some((n) => /atta/i.test(n))).toBe(true);
    expect(names.some((n) => /navrattan/i.test(n))).toBe(false);
  });

  it('finds by brand', async () => {
    const res = await request(app).get('/api/v1/products?q=amul&limit=60').expect(200);
    expect(res.body.data.items.length).toBeGreaterThan(2);
    expect(res.body.data.items.every((p) => p.brand === 'Amul' || /amul/i.test(p.name))).toBe(true);
  });

  it('returns an empty result (not an error) for no matches', async () => {
    const res = await request(app).get('/api/v1/products?q=zzzzqqq').expect(200);
    expect(res.body.data.total).toBe(0);
  });

  it('treats regex characters as plain text', async () => {
    await request(app).get('/api/v1/search/suggest?q=.*(').expect(200);
  });
});

describe('delivery & store', () => {
  it('confirms a configured pincode', async () => {
    const res = await request(app).get('/api/v1/delivery/check?pincode=110001').expect(200);
    expect(res.body.data.deliverable).toBe(true);
  });

  it('does not promise delivery outside configured areas', async () => {
    const res = await request(app).get('/api/v1/delivery/check?pincode=560001').expect(200);
    expect(res.body.data.deliverable).toBe(false);
  });

  it('validates the pincode format', async () => {
    await request(app).get('/api/v1/delivery/check?pincode=12ab').expect(400);
  });

  it('public settings expose no secrets and include store status', async () => {
    const res = await request(app).get('/api/v1/settings/public').expect(200);
    expect(res.body.data.status).toHaveProperty('acceptingOrders');
    expect(JSON.stringify(res.body)).not.toMatch(/secret|password|token/i);
  });

  it('unknown routes return JSON 404', async () => {
    const res = await request(app).get('/api/v1/does-not-exist').expect(404);
    expect(res.body.success).toBe(false);
  });
});
