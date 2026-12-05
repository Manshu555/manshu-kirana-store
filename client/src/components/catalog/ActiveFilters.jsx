import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

export function ActiveFilters({ value, categoryName, onChange, onClearAll }) {
  const { t } = useTranslation('catalog');
  const chips = [];
  if (value.category && categoryName) chips.push({ key: 'cat', label: categoryName, clear: { category: null } });
  for (const b of value.brands) chips.push({ key: `b-${b}`, label: b, clear: { brands: value.brands.filter((x) => x !== b) } });
  if (value.minPrice != null || value.maxPrice != null) {
    const label =
      value.minPrice != null && value.maxPrice != null
        ? t('filters.between', { min: value.minPrice, max: value.maxPrice })
        : value.minPrice != null
          ? t('filters.above', { min: value.minPrice })
          : t('filters.under', { max: value.maxPrice });
    chips.push({ key: 'price', label, clear: { minPrice: null, maxPrice: null } });
  }
  if (value.inStock) chips.push({ key: 'stock', label: t('filters.inStock'), clear: { inStock: false } });
  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={t('filters.active')}>
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.clear)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-50 pl-3.5 pr-2.5 text-sm font-semibold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100"
          aria-label={t('filters.remove', { label: c.label })}
        >
          {c.label} <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ))}
      <button type="button" onClick={onClearAll} className="min-h-11 px-2 text-sm font-semibold text-ink-700 underline-offset-2 hover:text-ink-900 hover:underline">
        {t('common:clearAll')}
      </button>
    </div>
  );
}
