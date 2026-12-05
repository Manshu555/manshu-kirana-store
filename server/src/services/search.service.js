/** Normalisation + common Indian grocery spelling variants. Extended in Phase 2. */
export const SYNONYMS = {
  aata: 'atta',
  ata: 'atta',
  dahi: 'curd',
  doodh: 'milk',
  dudh: 'milk',
  chawal: 'rice',
  chaawal: 'rice',
  cheeni: 'sugar',
  chini: 'sugar',
  namak: 'salt',
  tel: 'oil',
  aloo: 'potato',
  alu: 'potato',
  pyaz: 'onion',
  pyaaz: 'onion',
  tamatar: 'tomato',
  tomatoes: 'tomato',
  potatoes: 'potato',
  onions: 'onion',
  maggie: 'maggi',
  magi: 'maggi',
  biskut: 'biscuit',
  biscuits: 'biscuit',
  chai: 'tea',
  paneer: 'paneer',
  panir: 'paneer',
  haldi: 'turmeric',
  jeera: 'cumin',
  zeera: 'cumin',
  anda: 'egg',
  eggs: 'egg',
  sabun: 'soap',
};

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalizeQuery(q) {
  return String(q || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

/** Returns search terms: each word plus its synonym (if any). */
export function expandTerms(q) {
  const words = normalizeQuery(q).split(' ').filter(Boolean);
  const terms = new Set();
  for (const w of words) {
    terms.add(w);
    if (SYNONYMS[w]) terms.add(SYNONYMS[w]);
  }
  return [...terms];
}

/** Mongo filter: every word (or its synonym) must match name/brand/tags/keywords. */
export function buildSearchFilter(q) {
  const words = normalizeQuery(q).split(' ').filter(Boolean);
  if (!words.length) return {};
  return {
    $and: words.map((w) => {
      const variants = [w, SYNONYMS[w]].filter(Boolean).map((t) => new RegExp(`(^|[^a-z0-9])${escapeRegex(t)}`, 'i')); // match at word start
      return {
        $or: variants.flatMap((re) => [{ name: re }, { brand: re }, { tags: re }, { searchKeywords: re }]),
      };
    }),
  };
}
