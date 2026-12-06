import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

/**
 * i18next setup (ARCHITECTURE.md §22.1): English is bundled with the app,
 * Hindi namespaces are a lazy chunk. Choice is kept in localStorage ("mks_lang").
 */
export const SUPPORTED = ['en', 'hi'];
export const STORAGE_KEY = 'mks_lang';
export const NAMESPACES = ['common', 'nav', 'location', 'catalog', 'product', 'cart', 'checkout', 'orders', 'payment', 'a11y', 'errors', 'units', 'content', 'account', 'admin', 'wholesale', 'driver'];

const en = import.meta.glob('./locales/en/*.json', { eager: true, import: 'default' });
const hiLoaders = import.meta.glob('./locales/hi/*.json', { import: 'default' });

const nsOf = (path) => path.split('/').pop().replace('.json', '');
const enResources = Object.fromEntries(Object.entries(en).map(([p, data]) => [nsOf(p), data]));

export function storedLanguage() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return SUPPORTED.includes(v) ? v : null;
  } catch {
    return null;
  }
}

/** localStorage → browser languages (any hi* → Hindi) → null (store default decides). */
export function detectLanguage() {
  const stored = storedLanguage();
  if (stored) return stored;
  const langs = typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : [];
  return langs.some((l) => /^hi\b/i.test(l || '')) ? 'hi' : null;
}

const loaded = new Set(['en']);
async function ensureLanguage(lng) {
  if (loaded.has(lng)) return;
  const entries = Object.entries(hiLoaders).filter(([p]) => p.includes(`/locales/${lng}/`));
  const bundles = await Promise.all(entries.map(async ([p, load]) => [nsOf(p), await load()]));
  for (const [ns, data] of bundles) i18n.addResourceBundle(lng, ns, data, true, true);
  loaded.add(lng);
}

function applyDocumentLanguage(lng) {
  document.documentElement.lang = lng;
}

/** Switches language (loading Hindi on demand); `persist` stores the explicit choice. */
export async function setLanguage(lng, { persist = true } = {}) {
  if (!SUPPORTED.includes(lng)) return;
  await ensureLanguage(lng);
  await i18n.changeLanguage(lng);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, lng);
    } catch {
      /* private mode: choice lasts for this visit */
    }
  }
}

i18n.on('languageChanged', applyDocumentLanguage);

export async function initI18n() {
  const initial = detectLanguage() || 'en';
  await i18n.use(initReactI18next).init({
    resources: { en: enResources },
    partialBundledLanguages: true,
    lng: 'en',
    fallbackLng: 'en',
    supportedLngs: SUPPORTED,
    ns: NAMESPACES,
    defaultNS: 'common',
    interpolation: { escapeValue: false }, // React escapes
    returnNull: false,
    react: { useSuspense: false },
    // Dev only: surface keys used in code that the resource files lack.
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: (lngs, ns, key) => console.warn(`[i18n] missing ${ns}:${key} (${lngs.join(",")})`),
  });
  if (initial !== 'en') await setLanguage(initial, { persist: false });
  applyDocumentLanguage(i18n.language);
  return i18n;
}

export default i18n;
