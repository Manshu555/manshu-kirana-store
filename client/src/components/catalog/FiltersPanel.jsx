import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocalized } from '../../i18n/localized.js';
import { cn, formatPrice } from '../../utils/format.js';

const PRICE_PRESETS = [
  [null, 50],
  [50, 100],
  [100, 250],
  [250, 500],
  [500, null],
];
const presetLabel = (t, [min, max]) =>
  min == null ? t('filters.under', { max }) : max == null ? t('filters.above', { min }) : t('filters.between', { min, max });

function Group({ title, children, action }) {
  return (
    <section className="border-b border-ink-100 py-4 first:pt-0 last:border-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-base font-bold text-ink-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function CheckRow({ checked, onChange, label, count }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-[15px] hover:bg-ink-100/50">
      <input type="checkbox" checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        className={cn(
          'grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 transition peer-focus-visible:ring-3 peer-focus-visible:ring-brand-700',
          checked ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-400 bg-white',
        )}
        aria-hidden="true"
      >
        {checked && <Check className="h-4 w-4" strokeWidth={3.5} />}
      </span>
      <span className="min-w-0 flex-1 text-ink-700">{label}</span>
      {count != null && <span className="text-sm text-ink-500 tabular">{count}</span>}
    </label>
  );
}

/**
 * Filter controls. `value` = { brands: [], minPrice, maxPrice, inStock, category } (prices in rupees).
 */
export function FiltersPanel({ facets, value, onChange, categoryMode, categoryHref }) {
  const { t } = useTranslation('catalog');
  const l = useLocalized();
  const [brandQuery, setBrandQuery] = useState('');
  const [showAllBrands, setShowAllBrands] = useState(false);
  const [min, setMin] = useState(value.minPrice ?? '');
  const [max, setMax] = useState(value.maxPrice ?? '');

  useEffect(() => {
    setMin(value.minPrice ?? '');
    setMax(value.maxPrice ?? '');
  }, [value.minPrice, value.maxPrice]);

  if (!facets) return null;

  const brands = facets.brands.filter((b) => b.name.toLowerCase().includes(brandQuery.trim().toLowerCase()));
  // Keep selected brands visible even if they have no results under other filters
  for (const name of value.brands) if (!brands.some((b) => b.name === name)) brands.unshift({ name, count: 0 });
  const visibleBrands = showAllBrands || brandQuery ? brands : brands.slice(0, 8);

  const toggleBrand = (name) =>
    onChange({ brands: value.brands.includes(name) ? value.brands.filter((b) => b !== name) : [...value.brands, name] });

  const activePreset = PRICE_PRESETS.findIndex(([a, b]) => (a ?? null) === (value.minPrice ?? null) && (b ?? null) === (value.maxPrice ?? null));

  const applyCustom = (e) => {
    e.preventDefault();
    const lo = min === '' ? null : Math.max(0, Number(min));
    const hi = max === '' ? null : Math.max(0, Number(max));
    if (lo != null && hi != null && lo > hi) onChange({ minPrice: hi, maxPrice: lo });
    else onChange({ minPrice: lo, maxPrice: hi });
  };

  return (
    <div>
      {facets.categories?.length > 0 && categoryMode !== 'category' && (
        <Group title={t('filters.category')}>
          <ul className="space-y-0.5">
            {facets.categories.map((c) => (
              <li key={c.slug}>
                <CheckRow
                  checked={value.category === c.slug}
                  onChange={() => onChange({ category: value.category === c.slug ? null : c.slug })}
                  label={l(c)}
                  count={c.count}
                />
              </li>
            ))}
          </ul>
        </Group>
      )}
      {categoryMode === 'category' && categoryHref && (
        <Group title={t('filters.category')}>
          <Link to={categoryHref} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-brand-700 hover:underline">
            {t('filters.allCategories')}
          </Link>
        </Group>
      )}

      <Group title={t('filters.availability')}>
        <CheckRow
          checked={Boolean(value.inStock)}
          onChange={() => onChange({ inStock: !value.inStock })}
          label={t('filters.inStockOnly')}
          count={facets.inStockCount}
        />
      </Group>

      {facets.brands.length > 0 && (
        <Group
          title={t('filters.brand')}
          action={
            value.brands.length > 0 && (
              <button type="button" onClick={() => onChange({ brands: [] })} className="min-h-11 px-2 text-sm font-semibold text-brand-700 hover:underline">
                {t('common:clear')}
              </button>
            )
          }
        >
          {facets.brands.length > 8 && (
            <label className="relative mb-2 block">
              <span className="sr-only">{t('filters.searchBrands')}</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                value={brandQuery}
                onChange={(e) => setBrandQuery(e.target.value)}
                placeholder={t('filters.searchBrands')}
                className="h-11 w-full rounded-lg border border-ink-300 pl-8 pr-2 text-sm focus:border-brand-500 focus:outline-none"
              />
            </label>
          )}
          <ul className="space-y-0.5">
            {visibleBrands.map((b) => (
              <li key={b.name}>
                <CheckRow checked={value.brands.includes(b.name)} onChange={() => toggleBrand(b.name)} label={b.name} count={b.count} />
              </li>
            ))}
            {brandQuery && brands.length === 0 && <li className="px-1 py-1.5 text-sm text-ink-500">{t('filters.noBrand', { q: brandQuery })}</li>}
          </ul>
          {!brandQuery && brands.length > 8 && (
            <button type="button" onClick={() => setShowAllBrands((s) => !s)} className="mt-1 min-h-11 px-1 text-sm font-semibold text-brand-700 hover:underline">
              {showAllBrands ? t('filters.showFewer') : t('filters.showAllBrands', { count: brands.length })}
            </button>
          )}
        </Group>
      )}

      <Group
        title={t('filters.price')}
        action={
          (value.minPrice != null || value.maxPrice != null) && (
            <button type="button" onClick={() => onChange({ minPrice: null, maxPrice: null })} className="min-h-11 px-2 text-sm font-semibold text-brand-700 hover:underline">
              {t('common:clear')}
            </button>
          )
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {PRICE_PRESETS.map(([a, b], i) => (
            <button
              key={i}
              type="button"
              aria-pressed={activePreset === i}
              onClick={() => onChange(activePreset === i ? { minPrice: null, maxPrice: null } : { minPrice: a, maxPrice: b })}
              className={cn(
                'min-h-11 rounded-full border px-3.5 text-sm font-semibold transition',
                activePreset === i ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-ink-300 text-ink-700 hover:border-ink-400',
              )}
            >
              {presetLabel(t, [a, b])}
            </button>
          ))}
        </div>
        <form onSubmit={applyCustom} className="mt-3 flex items-center gap-2">
          <label className="flex-1">
            <span className="sr-only">{t('filters.minPrice')}</span>
            <input
              inputMode="numeric"
              value={min}
              onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={`₹${Math.floor((facets.priceRange.min || 0) / 100)}`}
              className="h-11 w-full rounded-lg border border-ink-300 px-2.5 text-base tabular focus:border-brand-600 focus:outline-none"
            />
          </label>
          <span className="text-ink-400">–</span>
          <label className="flex-1">
            <span className="sr-only">{t('filters.maxPrice')}</span>
            <input
              inputMode="numeric"
              value={max}
              onChange={(e) => setMax(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={`₹${Math.ceil((facets.priceRange.max || 0) / 100)}`}
              className="h-11 w-full rounded-lg border border-ink-300 px-2.5 text-base tabular focus:border-brand-600 focus:outline-none"
            />
          </label>
          <button type="submit" className="h-11 min-w-11 rounded-lg bg-ink-900 px-3 text-sm font-semibold text-white hover:bg-ink-700">
            {t('common:go')}
          </button>
        </form>
        {facets.priceRange.max > 0 && (
          <p className="mt-2 text-sm text-ink-500">
            {t('filters.range', { min: formatPrice(facets.priceRange.min), max: formatPrice(facets.priceRange.max) })}
          </p>
        )}
      </Group>
    </div>
  );
}
