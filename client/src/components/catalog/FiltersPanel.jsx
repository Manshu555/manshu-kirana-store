import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, Search } from 'lucide-react';
import { cn, formatPrice } from '../../utils/format.js';

const PRICE_PRESETS = [
  [null, 50, 'Under ₹50'],
  [50, 100, '₹50 – ₹100'],
  [100, 250, '₹100 – ₹250'],
  [250, 500, '₹250 – ₹500'],
  [500, null, 'Above ₹500'],
];

function Group({ title, children, action }) {
  return (
    <section className="border-b border-ink-100 py-4 first:pt-0 last:border-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function CheckRow({ checked, onChange, label, count }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1.5 text-sm hover:bg-ink-100/50">
      <input type="checkbox" checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        className={cn(
          'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400',
          checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300 bg-white',
        )}
        aria-hidden="true"
      >
        {checked && <Check className="h-3 w-3" strokeWidth={3.5} />}
      </span>
      <span className="min-w-0 flex-1 truncate text-ink-700">{label}</span>
      {count != null && <span className="text-xs text-ink-400 tabular">{count}</span>}
    </label>
  );
}

/**
 * Filter controls. `value` = { brands: [], minPrice, maxPrice, inStock, category } (prices in rupees).
 */
export function FiltersPanel({ facets, value, onChange, categoryMode, categoryHref }) {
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
        <Group title="Category">
          <ul className="space-y-0.5">
            {facets.categories.map((c) => (
              <li key={c.slug}>
                <CheckRow
                  checked={value.category === c.slug}
                  onChange={() => onChange({ category: value.category === c.slug ? null : c.slug })}
                  label={c.name}
                  count={c.count}
                />
              </li>
            ))}
          </ul>
        </Group>
      )}
      {categoryMode === 'category' && categoryHref && (
        <Group title="Category">
          <Link to={categoryHref} className="text-sm font-semibold text-brand-700 hover:underline">
            ← All categories
          </Link>
        </Group>
      )}

      <Group
        title="Availability"
      >
        <CheckRow
          checked={Boolean(value.inStock)}
          onChange={() => onChange({ inStock: !value.inStock })}
          label="In stock only"
          count={facets.inStockCount}
        />
      </Group>

      {facets.brands.length > 0 && (
        <Group
          title="Brand"
          action={
            value.brands.length > 0 && (
              <button type="button" onClick={() => onChange({ brands: [] })} className="text-xs font-semibold text-brand-700 hover:underline">
                Clear
              </button>
            )
          }
        >
          {facets.brands.length > 8 && (
            <label className="relative mb-2 block">
              <span className="sr-only">Search brands</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                value={brandQuery}
                onChange={(e) => setBrandQuery(e.target.value)}
                placeholder="Search brands"
                className="h-9 w-full rounded-lg border border-ink-200 pl-8 pr-2 text-sm focus:border-brand-500 focus:outline-none"
              />
            </label>
          )}
          <ul className="space-y-0.5">
            {visibleBrands.map((b) => (
              <li key={b.name}>
                <CheckRow checked={value.brands.includes(b.name)} onChange={() => toggleBrand(b.name)} label={b.name} count={b.count} />
              </li>
            ))}
            {brandQuery && brands.length === 0 && <li className="px-1 py-1.5 text-sm text-ink-400">No brand matches “{brandQuery}”</li>}
          </ul>
          {!brandQuery && brands.length > 8 && (
            <button type="button" onClick={() => setShowAllBrands((s) => !s)} className="mt-1.5 px-1 text-xs font-semibold text-brand-700 hover:underline">
              {showAllBrands ? 'Show fewer' : `Show all ${brands.length} brands`}
            </button>
          )}
        </Group>
      )}

      <Group
        title="Price"
        action={
          (value.minPrice != null || value.maxPrice != null) && (
            <button type="button" onClick={() => onChange({ minPrice: null, maxPrice: null })} className="text-xs font-semibold text-brand-700 hover:underline">
              Clear
            </button>
          )
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {PRICE_PRESETS.map(([a, b, label], i) => (
            <button
              key={label}
              type="button"
              aria-pressed={activePreset === i}
              onClick={() => onChange(activePreset === i ? { minPrice: null, maxPrice: null } : { minPrice: a, maxPrice: b })}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold transition',
                activePreset === i ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-ink-200 text-ink-700 hover:border-ink-300',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={applyCustom} className="mt-3 flex items-center gap-2">
          <label className="flex-1">
            <span className="sr-only">Minimum price in rupees</span>
            <input
              inputMode="numeric"
              value={min}
              onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={`₹${Math.floor((facets.priceRange.min || 0) / 100)}`}
              className="h-9 w-full rounded-lg border border-ink-200 px-2.5 text-sm tabular focus:border-brand-500 focus:outline-none"
            />
          </label>
          <span className="text-ink-400">–</span>
          <label className="flex-1">
            <span className="sr-only">Maximum price in rupees</span>
            <input
              inputMode="numeric"
              value={max}
              onChange={(e) => setMax(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={`₹${Math.ceil((facets.priceRange.max || 0) / 100)}`}
              className="h-9 w-full rounded-lg border border-ink-200 px-2.5 text-sm tabular focus:border-brand-500 focus:outline-none"
            />
          </label>
          <button type="submit" className="h-9 rounded-lg bg-ink-900 px-3 text-sm font-semibold text-white hover:bg-ink-700">
            Go
          </button>
        </form>
        {facets.priceRange.max > 0 && (
          <p className="mt-2 text-xs text-ink-400">
            Prices here range {formatPrice(facets.priceRange.min)} – {formatPrice(facets.priceRange.max)}
          </p>
        )}
      </Group>
    </div>
  );
}
