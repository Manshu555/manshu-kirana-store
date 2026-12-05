import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import {
  EN_TO_EN_ALIASES,
  EN_TO_HI_TERMS,
  HI_TERM_SYNONYMS,
  HI_TO_EN_ALIASES,
  extractDevanagariTokens,
  normalizeDevanagariToken,
} from './hindiDictionary.js';

const graphemeSegmenter = new Intl.Segmenter('hi', { granularity: 'grapheme' });

export function splitGraphemes(str) {
  return Array.from(graphemeSegmenter.segment(String(str ?? '')), (s) => s.segment);
}

/** Edit distance over Devanagari grapheme clusters (or characters), with early exit. */
export function graphemeEditDistance(a, b, max = 1) {
  const ga = splitGraphemes(a);
  const gb = splitGraphemes(b);
  if (Math.abs(ga.length - gb.length) > max) return max + 1;
  let prev = Array.from({ length: gb.length + 1 }, (_, i) => i);
  for (let i = 1; i <= ga.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= gb.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ga[i - 1] === gb[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[gb.length];
}

export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const hasDevanagari = (s) => /\p{Script=Devanagari}/u.test(String(s ?? ''));

/**
 * Normalises a search query safely (ARCHITECTURE.md §15.6, §22.4):
 * - NFC normalisation only (preserves distinct vowels/matras ि/ी, ु/ू, ं/ँ and nukta)
 * - Strips zero-width/control noise for matching
 * - Lowercases Latin letters while preserving Devanagari untouched
 * - Strips apostrophes (so "haldirams" matches "Haldiram's")
 * - Bounded to 60 characters
 */
export function normalizeQuery(q) {
  const cleaned = normalizeDevanagariToken(q)
    .replace(/[’']/g, '')
    .replace(/[^\p{Script=Devanagari}A-Za-z0-9\s&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  // Lowercase ASCII letters only; leave Devanagari untouched
  return cleaned.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

const STOP_WORDS = new Set(['and', 'the', 'of', 'for', 'with', 'in', 'a', 'an', '&', '-', 'का', 'की', 'के', 'और', 'में']);

export function queryWords(q) {
  const all = normalizeQuery(q).split(' ').filter(Boolean);
  const nonStop = all.filter((w) => !STOP_WORDS.has(w));
  return nonStop.length ? nonStop : all.filter((w) => w !== '&' && w !== '-');
}

/** Word-start regex for Latin fields (Phase 2 behaviour preserved). */
export function wordRegex(term) {
  const pattern = escapeRegex(term).split('').join("'?");
  return new RegExp(`(^|[^a-z0-9])${pattern}`, 'i');
}

/** Word-start regex for Devanagari strings (safe with combining matras). */
export function hiWordRegex(term) {
  return new RegExp(`(?:^|[\\s\\-–—,/().])${escapeRegex(term)}`, 'u');
}

/** Prefix regex for indexed token arrays (`searchTermsHi`, `searchAliases`). */
export function tokenPrefixRegex(term, caseInsensitive = false) {
  return new RegExp(`^${escapeRegex(term)}`, caseInsensitive ? 'iu' : 'u');
}

export function expandSearchWord(word, legacySynonyms = {}) {
  if (hasDevanagari(word)) {
    const hiTerms = new Set([word]);
    const syns = HI_TERM_SYNONYMS.get(word);
    if (syns) for (const s of syns) hiTerms.add(s);
    const enTerms = new Set();
    const en = HI_TO_EN_ALIASES.get(word);
    if (en) for (const e of en) enTerms.add(e);
    return { script: 'hi', hiTerms: [...hiTerms], enTerms: [...enTerms] };
  }
  const enTerms = new Set([word]);
  if (legacySynonyms[word]) enTerms.add(legacySynonyms[word]);
  const aliases = EN_TO_EN_ALIASES.get(word);
  if (aliases) for (const a of aliases) enTerms.add(a);
  const hiTerms = new Set();
  const hi = EN_TO_HI_TERMS.get(word);
  if (hi) for (const h of hi) hiTerms.add(h);
  return { script: 'en', hiTerms: [...hiTerms], enTerms: [...enTerms] };
}

let hiVocab = { at: 0, words: new Map() };
const VOCAB_TTL_MS = 60_000;

export function invalidateHindiVocabulary() {
  hiVocab.at = 0;
}

async function hindiVocabulary() {
  if (Date.now() - hiVocab.at < VOCAB_TTL_MS && hiVocab.words.size) return hiVocab.words;
  const [products, categories] = await Promise.all([
    Product.find({ isActive: true }).select('nameHi searchTermsHi').lean(),
    Category.find({ isActive: true }).select('nameHi').lean(),
  ]);
  const words = new Map();
  const addToken = (tok, weight = 1) => {
    if (!tok || splitGraphemes(tok).length < 3) return;
    words.set(tok, (words.get(tok) || 0) + weight);
  };
  for (const p of products) {
    // Prefer canonical tokens from nameHi over derived synonyms
    for (const tok of extractDevanagariTokens(p.nameHi)) addToken(tok, 3);
    for (const tok of p.searchTermsHi || []) addToken(tok, 1);
  }
  for (const c of categories) {
    for (const tok of extractDevanagariTokens(c.nameHi)) addToken(tok, 2);
  }
  hiVocab = { at: Date.now(), words };
  return words;
}

/**
 * Optional grapheme-level edit distance 1 correction for Devanagari queries >= 3 graphemes.
 * Returns null if no 1-grapheme match is found.
 */
export async function correctHindiWord(word) {
  if (!hasDevanagari(word) || splitGraphemes(word).length < 3) return null;
  const known = await hindiVocabulary();
  if (known.has(word)) return word;
  let best = null;
  for (const [candidate, freq] of known) {
    const d = graphemeEditDistance(word, candidate, 1);
    if (d === 1 && (!best || freq > best.freq)) {
      best = { word: candidate, freq };
    }
  }
  return best ? best.word : null;
}
