import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import {
  correctHindiWord,
  escapeRegex,
  expandSearchWord,
  hasDevanagari,
  hiWordRegex,
  invalidateHindiVocabulary,
  normalizeQuery,
  queryWords,
  tokenPrefixRegex,
  wordRegex,
} from './hindiSearch.js';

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

export { escapeRegex, normalizeQuery, queryWords, wordRegex, hiWordRegex, tokenPrefixRegex };

function matchCategories(categories, { enTerms, hiTerms }) {
  const enRes = enTerms.map(wordRegex);
  const hiRes = hiTerms.map(hiWordRegex);
  return categories
    .filter((c) => enRes.some((re) => re.test(c.name || '')) || hiRes.some((re) => re.test(c.nameHi || '')))
    .map((c) => c._id);
}

/**
 * Builds the Mongo match for a search: every word (or its alias/synonym in Hindi or English)
 * must match the product's English/Hindi fields, indexed terms/aliases, or its category.
 */
export async function buildSearchMatch(q) {
  const words = queryWords(q);
  if (!words.length) return {};
  const expanded = words.map((w) => ({ w, ...expandSearchWord(w, SYNONYMS) }));
  const allEn = [...new Set(expanded.flatMap((e) => e.enTerms))];
  const allHi = [...new Set(expanded.flatMap((e) => e.hiTerms))];

  const catOr = [
    ...allEn.map((t) => ({ name: wordRegex(t) })),
    ...allHi.map((t) => ({ nameHi: hiWordRegex(t) })),
  ];
  const categories = catOr.length
    ? await Category.find({ isActive: true, $or: catOr }).select('_id name nameHi').lean()
    : [];

  return {
    $and: expanded.map(({ enTerms, hiTerms }) => {
      const catIds = matchCategories(categories, { enTerms, hiTerms });
      const or = [
        ...enTerms.flatMap((t) => {
          const re = wordRegex(t);
          const pre = tokenPrefixRegex(t, true);
          return [{ name: re }, { brand: re }, { tags: re }, { searchKeywords: re }, { searchAliases: pre }];
        }),
        ...hiTerms.flatMap((t) => {
          const re = hiWordRegex(t);
          const pre = tokenPrefixRegex(t, false);
          return [{ searchTermsHi: pre }, { nameHi: re }, { searchKeywordsHi: re }];
        }),
        ...(catIds.length ? [{ category: { $in: catIds } }] : []),
      ];
      return { $or: or };
    }),
  };
}

/** Aggregation expression scoring how well a product matches (higher = better). */
export function relevanceExpr(q) {
  const words = queryWords(q);
  const phrase = normalizeQuery(q);
  const parts = [];
  if (phrase) {
    if (hasDevanagari(phrase)) {
      parts.push({ $cond: [{ $regexMatch: { input: { $ifNull: ['$nameHi', ''] }, regex: hiWordRegex(phrase) } }, 25, 0] });
    } else {
      parts.push({ $cond: [{ $regexMatch: { input: '$name', regex: wordRegex(phrase) } }, 20, 0] });
    }
  }
  for (const w of words) {
    const { enTerms, hiTerms } = expandSearchWord(w, SYNONYMS);
    if (hasDevanagari(w)) {
      // Exact Hindi name/token beats synonym
      parts.push({ $cond: [{ $regexMatch: { input: { $ifNull: ['$nameHi', ''] }, regex: hiWordRegex(w) } }, 10, 0] });
      parts.push({ $cond: [{ $in: [w, { $ifNull: ['$searchTermsHi', []] }] }, 8, 0] });
    } else {
      parts.push({ $cond: [{ $regexMatch: { input: '$name', regex: wordRegex(w) } }, 8, 0] });
      parts.push({ $cond: [{ $in: [w, { $ifNull: ['$searchAliases', []] }] }, 5, 0] });
    }
    for (const t of enTerms) {
      const re = wordRegex(t);
      parts.push({ $cond: [{ $regexMatch: { input: '$name', regex: re } }, 6, 0] });
      parts.push({ $cond: [{ $regexMatch: { input: '$brand', regex: re } }, 4, 0] });
    }
    for (const t of hiTerms) {
      if (t !== w) {
        parts.push({ $cond: [{ $regexMatch: { input: { $ifNull: ['$nameHi', ''] }, regex: hiWordRegex(t) } }, 6, 0] });
      }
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
  invalidateHindiVocabulary();
}

async function vocabulary() {
  if (Date.now() - vocab.at < VOCAB_TTL_MS && vocab.words.size) return vocab.words;
  const [products, categories] = await Promise.all([
    Product.find({ isActive: true }).select('name brand tags searchKeywords searchAliases').lean(),
    Category.find({ isActive: true }).select('name').lean(),
  ]);
  const words = new Map();
  const add = (text) => {
    for (const w of normalizeQuery(text).split(/[\s&-]+/)) {
      if (w.length >= 3 && /^[a-z0-9]+$/.test(w) && !/^\d+$/.test(w)) words.set(w, (words.get(w) || 0) + 1);
    }
  };
  for (const p of products) {
    add(p.name);
    add(p.brand);
    (p.tags || []).forEach(add);
    (p.searchKeywords || []).forEach(add);
    (p.searchAliases || []).forEach(add);
  }
  categories.forEach((c) => add(c.name));
  Object.values(SYNONYMS).forEach(add);
  vocab = { at: Date.now(), words };
  return words;
}

/**
 * Suggests a corrected query for misspellings ("aashirvad" → "aashirvaad", "बेसल" → "बेसन").
 * Returns null when nothing better is found.
 */
export async function correctQuery(q, { allowHindiFuzzy = true } = {}) {
  const words = queryWords(q);
  if (!words.length) return null;
  const known = await vocabulary();
  let changed = false;
  const corrected = [];

  for (const w of words) {
    if (hasDevanagari(w)) {
      if (!allowHindiFuzzy) {
        corrected.push(w);
        continue;
      }
      const hiFix = await correctHindiWord(w);
      if (hiFix && hiFix !== w) {
        changed = true;
        corrected.push(hiFix);
      } else {
        corrected.push(w);
      }
      continue;
    }

    if (known.has(w) || SYNONYMS[w] || w.length < 3) {
      corrected.push(w);
      continue;
    }
    const max = w.length <= 4 ? 1 : 2;
    let best = null;
    for (const [candidate, freq] of known) {
      const d = editDistance(w, candidate, max);
      if (d <= max && (!best || d < best.d || (d === best.d && freq > best.freq))) best = { word: candidate, d, freq };
    }
    if (!best && w.length >= 4) {
      for (const [candidate, freq] of known) {
        if (candidate.startsWith(w) && (!best || freq > best.freq)) best = { word: candidate, d: 0, freq };
      }
    }
    if (best && best.word !== w) {
      changed = true;
      corrected.push(best.word);
    } else {
      corrected.push(w);
    }
  }
  return changed ? corrected.join(' ') : null;
}
