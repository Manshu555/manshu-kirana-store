/**
 * Curated Hindi (Devanagari) synonyms and Romanised transliteration aliases for Indian grocery search
 * (ARCHITECTURE.md §22.4). Canonical spelling is always preserved in `nameHi` and `searchTermsHi`;
 * no destructive vowel or matra folding is ever applied.
 */

// Control / zero-width noise stripped ONLY from matching tokens (never from stored display fields).
const SEARCH_STRIP = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

export function normalizeDevanagariToken(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(SEARCH_STRIP, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Specific synonym & transliteration groups.
 * Generic category words ("दाल"/"dal", "तेल"/"oil", "आटा"/"atta") live in their own groups
 * so specific items (e.g. Chana Dal vs Toor Dal) do not cross-pollinate.
 */
export const GROCERY_SYNONYM_GROUPS = [
  { hi: ['तूर', 'अरहर', 'तुअर'], en: ['toor', 'tuar', 'tur', 'arhar'] },
  { hi: ['मूंग', 'मूँग'], en: ['moong', 'mung'] },
  { hi: ['चना'], en: ['chana', 'channa'] },
  { hi: ['काबुली', 'छोले'], en: ['kabuli', 'chole', 'chhole', 'chickpeas'] },
  { hi: ['राजमा'], en: ['rajma', 'rajmah'] },
  { hi: ['दाल'], en: ['dal', 'daal', 'pulses'] },
  { hi: ['चावल', 'चाँवल'], en: ['chawal', 'chaawal', 'chaval', 'rice'] },
  { hi: ['बासमती'], en: ['basmati'] },
  { hi: ['आटा', 'गेहूँ', 'गेहूं'], en: ['atta', 'aata', 'ata', 'aatta', 'gehun', 'gehu', 'wheat'], phrasesHi: ['गेहूँ का आटा', 'गेहूं का आटा'], phrasesEn: ['wheat flour'] },
  { hi: ['बेसन'], en: ['besan'], phrasesEn: ['gram flour'] },
  { hi: ['सूजी', 'रवा'], en: ['sooji', 'suji', 'rava', 'semolina'] },
  { hi: ['पोहा', 'चिवड़ा'], en: ['poha', 'chivda'], phrasesEn: ['flattened rice'] },
  { hi: ['चीनी', 'शक्कर', 'शकर'], en: ['cheeni', 'chini', 'shakkar', 'shakar', 'sugar'] },
  { hi: ['नमक'], en: ['namak', 'salt'] },
  { hi: ['तेल'], en: ['tel', 'oil'] },
  { hi: ['सरसों'], en: ['sarson', 'mustard'] },
  { hi: ['सूरजमुखी'], en: ['sunflower'] },
  { hi: ['घी'], en: ['ghee'] },
  { hi: ['हल्दी'], en: ['haldi', 'turmeric'] },
  { hi: ['धनिया'], en: ['dhania', 'dhaniya', 'coriander', 'kothmir'] },
  { hi: ['जीरा'], en: ['jeera', 'zeera', 'cumin'] },
  { hi: ['मिर्च', 'मिर्ची'], en: ['mirch', 'mirchi', 'chilli', 'chili'] },
  { hi: ['गरम'], en: ['garam'] },
  { hi: ['मसाला', 'मसाले'], en: ['masala', 'spice', 'spices'] },
  { hi: ['दूध'], en: ['doodh', 'dudh', 'milk'] },
  { hi: ['दही'], en: ['dahi', 'curd', 'yogurt', 'yoghurt'] },
  { hi: ['पनीर'], en: ['paneer', 'panir'], phrasesEn: ['cottage cheese'] },
  { hi: ['मक्खन'], en: ['makhan', 'makkhan', 'butter'] },
  { hi: ['ब्रेड'], en: ['bread'] },
  { hi: ['अंडा', 'अंडे', 'अण्डा'], en: ['anda', 'ande', 'egg', 'eggs'] },
  { hi: ['प्याज़', 'प्याज', 'कांदा'], en: ['pyaz', 'pyaaz', 'kanda', 'onion', 'onions'] },
  { hi: ['आलू'], en: ['aloo', 'alu', 'batata', 'potato', 'potatoes'] },
  { hi: ['टमाटर'], en: ['tamatar', 'tomato', 'tomatoes'] },
  { hi: ['केला'], en: ['kela', 'banana', 'bananas'] },
  { hi: ['सेब'], en: ['seb', 'apple', 'apples'] },
  { hi: ['संतरा'], en: ['santra', 'orange', 'oranges'] },
  { hi: ['नींबू', 'नीबू'], en: ['nimbu', 'neembu', 'lemon', 'lemons', 'lime'] },
  { hi: ['अदरक'], en: ['adrak', 'ginger'] },
  { hi: ['गाजर'], en: ['gajar', 'carrot', 'carrots'] },
  { hi: ['गोभी'], en: ['gobhi', 'gobi', 'cauliflower'] },
  { hi: ['मटर'], en: ['matar', 'peas'] },
  { hi: ['चाय'], en: ['chai', 'tea'] },
  { hi: ['कॉफ़ी', 'कॉफी'], en: ['coffee', 'koffee'] },
  { hi: ['पानी'], en: ['pani', 'paani', 'water'] },
  { hi: ['साबुन'], en: ['sabun', 'saabun', 'soap'] },
  { hi: ['बिस्किट'], en: ['biscuit', 'biscuits', 'biskut', 'cookies', 'cookie'] },
  { hi: ['नमकीन'], en: ['namkeen', 'namkin', 'nankeen'] },
  { hi: ['मैगी'], en: ['maggi', 'maggie', 'magi'] },
  { hi: ['नूडल्स'], en: ['noodles'] },
];

export const HI_TERM_SYNONYMS = new Map();
export const HI_TO_EN_ALIASES = new Map();
export const EN_TO_HI_TERMS = new Map();
export const EN_TO_EN_ALIASES = new Map();

function addToMap(map, key, values) {
  if (!key) return;
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  for (const v of values) if (v) set.add(v);
}

for (const group of GROCERY_SYNONYM_GROUPS) {
  const hiSingles = group.hi.map(normalizeDevanagariToken).filter(Boolean);
  const enSingles = group.en.map((e) => e.toLowerCase().trim()).filter(Boolean);
  const hiPhrases = (group.phrasesHi || []).map(normalizeDevanagariToken).filter(Boolean);
  const enPhrases = (group.phrasesEn || []).map((e) => e.toLowerCase().trim()).filter(Boolean);

  for (const h of [...hiSingles, ...hiPhrases]) {
    addToMap(HI_TERM_SYNONYMS, h, hiSingles);
    addToMap(HI_TO_EN_ALIASES, h, enSingles);
  }
  for (const e of [...enSingles, ...enPhrases]) {
    addToMap(EN_TO_HI_TERMS, e, hiSingles);
    addToMap(EN_TO_EN_ALIASES, e, enSingles);
  }
}

const DEVANAGARI_TOKEN_RE = /[\p{Script=Devanagari}\u200C\u200D]+/gu;
const LATIN_TOKEN_RE = /[a-z0-9]+/gi;

export function extractDevanagariTokens(text) {
  const norm = normalizeDevanagariToken(text);
  if (!norm) return [];
  return [...new Set((norm.match(DEVANAGARI_TOKEN_RE) || []).map((t) => t.normalize('NFC')).filter(Boolean))];
}

export function extractLatinTokens(text) {
  const norm = String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’']/g, '');
  return [...new Set((norm.match(LATIN_TOKEN_RE) || []).filter((t) => t.length >= 2))];
}

/**
 * Builds derived `searchTermsHi` (canonical NFC Devanagari tokens + curated Hindi synonyms)
 * and `searchAliases` (lowercase Romanised aliases) for a Product document.
 * Preserves canonical spelling (no vowel folding).
 */
export function buildProductSearchIndex(doc) {
  const hiTerms = new Set();
  const enAliases = new Set();

  const addHi = (str) => {
    for (const tok of extractDevanagariTokens(str)) {
      hiTerms.add(tok);
      const syns = HI_TERM_SYNONYMS.get(tok);
      if (syns) for (const s of syns) hiTerms.add(s);
      const en = HI_TO_EN_ALIASES.get(tok);
      if (en) for (const e of en) enAliases.add(e);
    }
    const phrase = normalizeDevanagariToken(str);
    for (const [k, syns] of HI_TERM_SYNONYMS) {
      if (k.includes(' ') && phrase.includes(k)) {
        for (const s of syns) hiTerms.add(s);
        const en = HI_TO_EN_ALIASES.get(k);
        if (en) for (const e of en) enAliases.add(e);
      }
    }
  };

  const addEn = (str) => {
    const lower = String(str ?? '').toLowerCase().trim();
    for (const tok of extractLatinTokens(lower)) {
      enAliases.add(tok);
      const aliases = EN_TO_EN_ALIASES.get(tok);
      if (aliases) for (const a of aliases) enAliases.add(a);
      const hi = EN_TO_HI_TERMS.get(tok);
      if (hi) for (const h of hi) hiTerms.add(h);
    }
    for (const [k, aliases] of EN_TO_EN_ALIASES) {
      if (k.includes(' ') && lower.includes(k)) {
        for (const a of aliases) enAliases.add(a);
        const hi = EN_TO_HI_TERMS.get(k);
        if (hi) for (const h of hi) hiTerms.add(h);
      }
    }
  };

  addHi(doc.nameHi);
  for (const kw of doc.searchKeywordsHi || []) addHi(kw);
  addEn(doc.name);
  addEn(doc.brand);
  for (const t of doc.tags || []) addEn(t);
  for (const kw of doc.searchKeywords || []) addEn(kw);

  return {
    searchTermsHi: [...hiTerms],
    searchAliases: [...enAliases],
  };
}
