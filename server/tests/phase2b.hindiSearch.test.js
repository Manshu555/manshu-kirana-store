import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';

let app;

beforeAll(async () => {
  app = await setupTestApp();
  const cat = await Category.findOne({ slug: 'atta-rice-dal' }).lean();
  // Create a special test product with "दील" (long vowel ी) to verify NO destructive vowel folding with "दिल"
  await Product.create({
    name: 'Deel Test Grain',
    nameHi: 'दील',
    slug: 'deel-test-grain',
    brand: 'TestBrand',
    category: cat._id,
    variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: 'DEEL-TEST-1', mrp: 5000, price: 5000, stock: 10 }],
  });
});

afterAll(teardown);

const search = (q) => request(app).get(`/api/v1/products?q=${encodeURIComponent(q)}&limit=40`).expect(200).then((r) => r.body.data);
const suggest = (q) => request(app).get(`/api/v1/search/suggest?q=${encodeURIComponent(q)}`).expect(200).then((r) => r.body.data);

describe('Hindi & bilingual search (Phase 2B)', () => {
  it('finds products using English queries', async () => {
    for (const [q, pattern] of [
      ['rice', /rice/i],
      ['sugar', /sugar/i],
      ['wheat flour', /atta/i],
      ['dal', /dal/i],
      ['besan', /besan/i],
    ]) {
      const d = await search(q);
      expect(d.total, `English query "${q}"`).toBeGreaterThan(0);
      expect(d.items.some((p) => pattern.test(p.name))).toBe(true);
    }
  });

  it('finds products using exact Devanagari queries', async () => {
    for (const [q, expectedHi] of [
      ['चावल', /चावल/],
      ['चीनी', /चीनी/],
      ['आटा', /आटा/],
      ['तूर दाल', /तूर दाल/],
      ['मूंग दाल', /मूंग दाल/],
      ['चना दाल', /चना दाल/],
      ['बेसन', /बेसन/],
    ]) {
      const d = await search(q);
      expect(d.total, `Hindi query "${q}"`).toBeGreaterThan(0);
      expect(d.items.some((p) => expectedHi.test(p.nameHi))).toBe(true);
    }
  });

  it('supports Devanagari prefix suggestions ("बेस" -> बेसन)', async () => {
    const d = await suggest('बेस');
    expect(d.products.some((p) => /बेसन/.test(p.nameHi))).toBe(true);
  });

  it('supports common Romanised transliterations and mixed-script queries', async () => {
    for (const [q, pattern] of [
      ['chawal', /rice/i],
      ['chaval', /rice/i],
      ['cheeni', /sugar/i],
      ['chini', /sugar/i],
      ['aata', /atta/i],
      ['daal', /dal/i],
      ['toor', /toor/i],
      ['tuar', /toor/i],
      ['arhar', /toor/i],
      ['moong', /moong/i],
      ['mung', /moong/i],
      ['channa', /chana/i],
      ['toor दाल', /toor dal/i],
    ]) {
      const d = await search(q);
      expect(d.total, `Transliteration query "${q}"`).toBeGreaterThan(0);
      expect(d.items.some((p) => pattern.test(p.name))).toBe(true);
    }
  });

  it('supports curated Hindi synonyms and spelling variations', async () => {
    const shakkar = await search('शक्कर');
    expect(shakkar.items.some((p) => /Sugar/i.test(p.name))).toBe(true);

    const arhar = await search('अरहर');
    expect(arhar.items.some((p) => /Toor Dal/i.test(p.name))).toBe(true);

    const tuar = await search('तुअर');
    expect(tuar.items.some((p) => /Toor Dal/i.test(p.name))).toBe(true);

    const gehunAtta = await search('गेहूँ का आटा');
    expect(gehunAtta.items.some((p) => /Atta/i.test(p.name))).toBe(true);

    const chawalChand = await search('चाँवल');
    expect(chawalChand.items.some((p) => /Rice/i.test(p.name))).toBe(true);
  });

  it('preserves meaningful Hindi vowel/matra distinctions (no destructive folding)', async () => {
    // "दिल" must NOT match "दील"-only product
    const dil = await search('दिल');
    expect(dil.items.some((p) => p.slug === 'deel-test-grain')).toBe(false);

    // "दील" DOES match "दील"
    const deel = await search('दील');
    expect(deel.items.some((p) => p.slug === 'deel-test-grain')).toBe(true);
  });

  it('supports optional grapheme-level fuzzy fallback for Devanagari typos >= 3 graphemes', async () => {
    const d = await search('बेसल');
    expect(d.search.correctedQuery).toBe('बेसन');
    expect(d.items.some((p) => /बेसन/.test(p.nameHi))).toBe(true);
  });

  it('handles empty, whitespace, regex metacharacters and max-length queries safely', async () => {
    const empty = await suggest('   ');
    expect(empty.products).toEqual([]);

    const regexy = await search('.*+?^${}()|[]\\');
    expect(regexy.total).toBe(0);

    await request(app)
      .get(`/api/v1/products?q=${encodeURIComponent('a'.repeat(61))}`)
      .expect(400);
  });
});
