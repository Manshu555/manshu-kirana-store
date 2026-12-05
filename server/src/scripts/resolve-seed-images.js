/**
 * Development helper: finds freely licensed photos for the seed catalogue and
 * writes src/seed/data/images.json  ({ [productSlug]: url, "category:<slug>": url }).
 *
 * Sources: Open Food Facts (CC BY-SA, packaged food) and Wikimedia Commons
 * (free licences, fresh produce & generic items). These are placeholders for
 * development — the shop should replace them with its own photos via Admin.
 *
 *   node src/scripts/resolve-seed-images.js
 */
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { products } from '../seed/data/products.js';
import { categories } from '../seed/data/categories.js';
import { slugify } from '../utils/slugify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'seed', 'data', 'images.json');
const UA = { 'User-Agent': 'GrocerySeedImageResolver/1.0 (development script)' };
// Slugs whose automatic matches were wrong on manual review — left to the illustrated fallback
const SKIP = new Set([
  'fresh-potato',
  'kabuli-chana',
  'johnson-s-baby-soap',
  'johnson-s-baby-oil',
  'garbage-bags-medium',
  'carrot-gajar',
  'ginger',
  'fortune-kachi-ghani-mustard-oil',
  'kwality-wall-s-cornetto-double-chocolate',
  'himalaya-purifying-neem-face-wash',
]);
const RESOLVE_CATEGORIES = false; // category tiles use illustrated icons for a consistent look
const existing = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};

const CATEGORY_QUERIES = {
  'fruits-vegetables': 'vegetables market stall india',
  'dairy-bakery': 'milk bread eggs',
  'atta-rice-dal': 'lentils dal bowls',
  'oil-masala': 'indian spices bowls',
  'snacks-namkeen': 'indian namkeen snacks',
  beverages: 'masala chai cup',
  'personal-care': 'soap bars',
  household: 'cleaning products bottles',
  'frozen-food': 'frozen green peas',
  'baby-care': 'baby diapers',
};

const PRODUCE_QUERIES = {
  'fresh-onion': 'red onions',
  'fresh-potato': 'potatoes',
  'tomato-hybrid': 'tomatoes red',
  'banana-robusta': 'bananas bunch',
  'shimla-apple': 'red apples',
  'green-chilli': 'green chillies',
  'coriander-leaves': 'coriander leaves bunch',
  ginger: 'ginger root',
  lemon: 'lemons',
  cauliflower: 'cauliflower',
  'nagpur-orange': 'oranges fruit',
  'carrot-gajar': 'carrots',
  'farm-fresh-white-eggs': 'white eggs',
  'chana-dal': 'chana dal',
  'rajma-chitra': 'kidney beans',
  'kabuli-chana': 'chickpeas',
  'sona-masoori-rice': 'white rice grains',
  'poha-medium': 'poha flattened rice',
  'garbage-bags-medium': 'garbage bags roll',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url, attempt = 0) {
  await sleep(1200);
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000) });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await sleep(5000 * 2 ** attempt);
    return getJSON(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function commons(query) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: '6',
    prop: 'imageinfo',
    iiprop: 'url|mime',
    iiurlwidth: '480',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await getJSON(u);
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index);
  const hit = pages.find((p) => /image\/(jpeg|png|webp)/.test(p.imageinfo?.[0]?.mime || ''));
  return hit?.imageinfo?.[0]?.thumburl || null;
}

async function openFacts(host, terms) {
  const u = new URL(`https://${host}/cgi/search.pl`);
  Object.entries({
    search_terms: terms,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: '8',
    fields: 'product_name,brands,image_front_url,countries_tags',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await getJSON(u);
  const list = (j.products || []).filter((p) => p.image_front_url);
  const indian = list.find((p) => (p.countries_tags || []).includes('en:india'));
  return (indian || list[0])?.image_front_url || null;
}

const FOOD_CATS = new Set(['dairy-bakery', 'atta-rice-dal', 'oil-masala', 'snacks-namkeen', 'beverages', 'frozen-food']);
const host = (cat) =>
  FOOD_CATS.has(cat) ? 'world.openfoodfacts.org' : cat === 'personal-care' ? 'world.openbeautyfacts.org' : 'world.openproductsfacts.org';

async function resolveProduct(p) {
  const slug = slugify(p.name);
  if (existing[slug]) return [slug, existing[slug], 'cached'];
  if (SKIP.has(slug)) return [slug, null, 'skipped'];
  try {
    if (PRODUCE_QUERIES[slug]) return [slug, await commons(PRODUCE_QUERIES[slug]), 'commons'];
    const brandless = p.name.toLowerCase().startsWith(p.brand.toLowerCase().split(' ')[0])
      ? p.name
      : `${p.brand} ${p.name}`;
    let url = null;
    try {
      url = await openFacts(host(p.category), brandless);
    } catch {
      /* fall through to Commons */
    }
    if (url) return [slug, url, 'openfacts'];
    return [slug, await commons(brandless), 'commons'];
  } catch (e) {
    return [slug, null, `error: ${e.message}`];
  }
}

const result = { ...existing };
const queue = [...products];
const stats = {};
async function worker() {
  while (queue.length) {
    const p = queue.shift();
    const [slug, url, src] = await resolveProduct(p);
    stats[src.split(':')[0]] = (stats[src.split(':')[0]] || 0) + 1;
    if (url) result[slug] = url.split('?')[0];
    else console.log(`  no image: ${p.name} (${src})`);
  }
}
await worker();

for (const c of RESOLVE_CATEGORIES ? categories : []) {
  const key = `category:${c.slug}`;
  if (result[key]) continue;
  try {
    const url = await commons(CATEGORY_QUERIES[c.slug] || c.name);
    if (url) result[key] = url;
  } catch (e) {
    console.log(`  no category image: ${c.slug} (${e.message})`);
  }
}

writeFileSync(out, JSON.stringify(result, null, 2));
console.log('sources:', stats, `→ ${Object.keys(result).length} images written to ${out}`);
