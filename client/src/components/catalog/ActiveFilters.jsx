import { X } from 'lucide-react';

export function ActiveFilters({ value, categoryName, onChange, onClearAll }) {
  const chips = [];
  if (value.category && categoryName) chips.push({ key: 'cat', label: categoryName, clear: { category: null } });
  for (const b of value.brands) chips.push({ key: `b-${b}`, label: b, clear: { brands: value.brands.filter((x) => x !== b) } });
  if (value.minPrice != null || value.maxPrice != null) {
    const label =
      value.minPrice != null && value.maxPrice != null
        ? `₹${value.minPrice} – ₹${value.maxPrice}`
        : value.minPrice != null
          ? `Above ₹${value.minPrice}`
          : `Under ₹${value.maxPrice}`;
    chips.push({ key: 'price', label, clear: { minPrice: null, maxPrice: null } });
  }
  if (value.inStock) chips.push({ key: 'stock', label: 'In stock', clear: { inStock: false } });
  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.clear)}
          className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-2 text-xs font-semibold text-brand-800 ring-1 ring-brand-100 hover:bg-brand-100"
          aria-label={`Remove filter ${c.label}`}
        >
          {c.label} <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ))}
      <button type="button" onClick={onClearAll} className="text-xs font-semibold text-ink-500 underline-offset-2 hover:text-ink-900 hover:underline">
        Clear all
      </button>
    </div>
  );
}
