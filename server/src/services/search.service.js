import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';

/**
 * Common Indian grocery spellings → catalogue terms.
 * Keys and values are lower-case single words.
 */
export const SYNONYMS = {
  aata: 'atta',
  ata: 'atta',
  aatta: 'atta',
  gehun: 'atta',
  dahi: 'curd',
  doodh: 'milk',
  dudh: 'milk',
  chawal: 'rice',
  chaawal: 'rice',
  chaval: 'rice',
  cheeni: 'sugar',
  chini: 'sugar',
  shakkar: 'sugar',
  namak: 'salt',
  tel: 'oil',
  aloo: 'potato',
  alu: 'potato',
  batata: 'potato',
  pyaz: 'onion',
  pyaaz: 'onion',
  kanda: 'onion',
  tamatar: 'tomato',
  tomatoes: 'tomato',
  potatoes: 'potato',
  onions: 'onion',
  maggie: 'maggi',
  magi: 'maggi',
  biskut: 'biscuit',
  biscuits: 'biscuit',
  cookies: 'cookie',
  chai: 'tea',
  panir: 'paneer',
  haldi: 'turmeric',
  jeera: 'cumin',
  zeera: 'cumin',
  anda: 'egg',
  ande: 'egg',
  eggs: 'egg',
  sabun: 'soap',
  makhan: 'butter',
  ghee: 'ghee',
  kela: 'banana',
  bananas: 'banana',
  seb: 'apple',
  apples: 'apple',
  santra: 'orange',
  oranges: 'orange',
  nimbu: 'lemon',
  lemons: 'lemon',
  mirchi: 'chilli',
  mirch: 'chilli',
  chili: 'chilli',
  dhania: 'coriander',
  adrak: 'ginger',
  gajar: 'carrot',
  carrots: 'carrot',
  gobhi: 'cauliflower',
  gobi: 'cauliflower',
  matar: 'peas',
  pani: 'water',
  coke: 'coca',
  colddrink: 'soft',
  namkin: 'namkeen',
  nankeen: 'namkeen',
  sooji: 'sooji',
  suji: 'sooji',
  rava: 'sooji',
  diaper: 'pants',
  diapers: 'pants',
  nappy: 'pants',
  toothpaste: 'toothpaste',
  detergent: 'detergent',
};

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalizeQuery(q) {
  return String(q || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'&-]/g, ' ')
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

const STOP_WORDS = new Set(['and', 'the', 'of', 'for', 'with', 'in', 'a', 'an', '&', '-']);

export function queryWords(q) {
  return normalizeQuery(q)
    .split(' ')
    .filter((w) => w && !STOP_WORDS.has(w));
}

/** Word-start regex (so "atta" does not match "Navrattan"). Apostrophes in names are optional. */
export function wordRegex(term) {
  const pattern = escapeRegex(term).split('').join("'?");
  return new RegExp(`(^|[^a-z0-9])${pattern}`, 'i');
}

function termsFor(word) {
  return [...new Set([word, SYNONYMS[word]].filter(Boolean))];
}

/**
 * Builds the Mongo match for a search: every word (or its synonym) must
 * match the product name, brand, tags, keywords or the category name.
 */
export async function buildSearchMatch(q) {
  const words = queryWords(q);
  if (!words.length) return {};
  const allTerms = words.flatMap(termsFor);
  const categories = await Category.find({
    isActive: true,
    $or: allTerms.map((t) => ({ name: wordRegex(t) })),
  })
    .select('_id name')
    .lean();

  return {
    $and: words.map((w) => {
      const res = termsFor(w).map(wordRegex);
      const catIds = categories.filter((c) => res.some((re) => re.test(c.name))).map((c) => c._id);
      return {
        $or: [
          ...res.flatMap((re) => [{ name: re }, { brand: re }, { tags: re }, { searchKeywords: re }]),
          ...(catIds.length ? [{ category: { $in: catIds } }] : []),
        ],
      };
    }),
  };
}

/** Aggregation expression scoring how well a product matches (higher = better). */
export function relevanceExpr(q) {
  const words = queryWords(q);
  const phrase = normalizeQuery(q);
  const parts = [];
  if (phrase) {
    parts.push({ $cond: [{ $regexMatch: { input: '$name', regex: wordRegex(phrase) } }, 20, 0] });
  }
  for (const w of words) {
    for (const t of termsFor(w)) {
      const re = wordRegex(t);
      parts.push({ $cond: [{ $regexMatch: { input: '$name', regex: re } }, 6, 0] });
      parts.push({ $cond: [{ $regexMatch: { input: '$brand', regex: re } }, 4, 0] });
    }
  }
  return parts.length ? { $add: parts } : 0;
}

// ── Typo tolerance ──────────────────────────────────────────────────────

/** Levenshtein distance with an early exit once it exceeds `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

let vocab = { at: 0, words: new Map() }; // word -> frequency
const VOCAB_TTL_MS = 60_000;

export function invalidateVocabulary() {
  vocab.at = 0;
}

async function vocabulary() {
  if (Date.now() - vocab.at < VOCAB_TTL_MS && vocab.words.size) return vocab.words;
  const [products, categories] = await Promise.all([
    Product.find({ isActive: true }).select('name brand tags searchKeywords').lean(),
    Category.find({ isActive: true }).select('name').lean(),
  ]);
  const words = new Map();
  const add = (text) => {
    for (const w of normalizeQuery(text).split(/[\s&-]+/)) {
      if (w.length >= 3 && !/^\d+$/.test(w)) words.set(w, (words.get(w) || 0) + 1);
    }
  };
  for (const p of products) {
    add(p.name);
    add(p.brand);
    (p.tags || []).forEach(add);
    (p.searchKeywords || []).forEach(add);
  }
  categories.forEach((c) => add(c.name));
  Object.values(SYNONYMS).forEach(add);
  vocab = { at: Date.now(), words };
  return words;
}

/**
 * Suggests a corrected query for misspellings ("aashirvad" → "aashirvaad").
 * Returns null when nothing better is found.
 */
export async function correctQuery(q) {
  const words = queryWords(q);
  if (!words.length) return null;
  const known = await vocabulary();
  let changed = false;
  const corrected = words.map((w) => {
    if (known.has(w) || SYNONYMS[w] || w.length < 3) return w;
    const max = w.length <= 4 ? 1 : 2;
    let best = null;
    for (const [candidate, freq] of known) {
      const d = editDistance(w, candidate, max);
      if (d <= max && (!best || d < best.d || (d === best.d && freq > best.freq))) best = { word: candidate, d, freq };
    }
    // Also accept prefix completion for partial words ("tooth" → "toothpaste")
    if (!best && w.length >= 4) {
      for (const [candidate, freq] of known) {
        if (candidate.startsWith(w) && (!best || freq > best.freq)) best = { word: candidate, d: 0, freq };
      }
    }
    if (best && best.word !== w) {
      changed = true;
      return best.word;
    }
    return w;
  });
  return changed ? corrected.join(' ') : null;
}
