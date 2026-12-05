import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { cleanText } from '../src/utils/textSanitize.js';
import { Product } from '../src/models/Product.js';

let app;
beforeAll(async () => {
  app = await setupTestApp();
});
afterAll(teardown);

describe('error codes (additive)', () => {
  it('404 product keeps message and adds a stable code', async () => {
    const res = await request(app).get('/api/v1/products/no-such-product').expect(404);
    expect(res.body).toMatchObject({ success: false, message: 'Product not found', code: 'PRODUCT_NOT_FOUND' });
  });
  it('validation errors carry VALIDATION_FAILED and per-field codes', async () => {
    const res = await request(app).get('/api/v1/delivery/check?pincode=12').expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.details[0]).toMatchObject({ field: 'pincode', code: 'INVALID_FORMAT' });
    expect(res.body.message).toBeTruthy();
  });
  it('unknown routes return ROUTE_NOT_FOUND', async () => {
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });
  it('delivery check returns a code for the translated message', async () => {
    const ok = await request(app).get('/api/v1/delivery/check?pincode=110001').expect(200);
    expect(ok.body.data.code).toBe('DELIVERABLE');
    const pickup = await request(app).get('/api/v1/delivery/check?pincode=560001').expect(200);
    expect(pickup.body.data.code).toBe('PICKUP_ONLY');
  });
});

describe('Hindi content', () => {
  it('categories include Hindi names, short labels and tile photos', async () => {
    const { data } = (await request(app).get('/api/v1/categories').expect(200)).body;
    const dal = data.find((c) => c.slug === 'atta-rice-dal');
    expect(dal).toMatchObject({ nameHi: 'आटा, चावल और दाल', shortLabelHi: 'आटा-दाल', showOnHome: true });
    expect(dal.tile.url).toMatch(/^https:/);
    expect(dal.tile.altHi).toBe('आटा, चावल और दाल');
    // A category without a seed photo falls back to its icon on the client
    expect(data.find((c) => c.slug === 'baby-care').tile).toBeNull();
  });
  it('product cards and detail carry both languages (no refetch on switch)', async () => {
    const list = (await request(app).get('/api/v1/products?q=toor').expect(200)).body.data;
    expect(list.items[0]).toMatchObject({ name: 'Tata Sampann Toor Dal', slug: expect.stringMatching(/^[a-z0-9-]+$/), nameHi: 'टाटा संपन्न तूर दाल' });
    expect(list.items[0].category.nameHi).toBe('आटा, चावल और दाल');
    const detail = (await request(app).get('/api/v1/products/tata-sampann-toor-dal').expect(200)).body.data.product;
    expect(detail.descriptionHi).toContain('तूर दाल');
    expect(detail.imageAlts[0]).toEqual({ en: 'Tata Sampann Toor Dal', hi: 'टाटा संपन्न तूर दाल' });
  });
  it('public settings include Hindi banner text, language defaults and window times', async () => {
    const { data } = (await request(app).get('/api/v1/settings/public').expect(200)).body;
    expect(data).toMatchObject({ storeNameHi: 'मनशु किराना स्टोर', defaultLanguage: 'en', showFirstVisitLanguagePrompt: true });
    expect(data.banners[0].titleHi).toBeTruthy();
    expect(data.deliveryWindows[0]).toMatchObject({ start: '07:00', end: '10:00' });
    expect(data.status).toHaveProperty('nextOpeningParts');
  });
  it('stores Hindi exactly (NFC) and strips zero-width noise but keeps ZWJ/ZWNJ', async () => {
    const decomposed = 'क़'; // क + nukta → NFC क़
    expect(cleanText(decomposed)).toBe('क़'.normalize('NFC'));
    expect(cleanText('क्‍ष')).toBe('क्‍ष'); // ZWJ kept
    expect(cleanText('चा​वल﻿')).toBe('चावल'); // ZWSP and BOM removed
    const p = await Product.findOne({ slug: 'chana-dal' });
    p.nameHi = '  चना​  दाल ';
    await p.save();
    const detail = (await request(app).get('/api/v1/products/chana-dal').expect(200)).body.data.product;
    expect(detail.nameHi).toBe('चना दाल');
  });
});
