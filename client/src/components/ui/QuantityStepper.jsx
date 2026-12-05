import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';
import { cn } from '../../utils/format.js';

/** − qty + control with 48×48 px buttons (§7). `display` overrides the shown quantity (e.g. "750 g"). */
export function QuantityStepper({ qty, display, onIncrement, onDecrement, max, className, label = '' }) {
  const { t } = useTranslation('cart');
  const atMax = max != null && qty >= max;
  return (
    <div className={cn('flex h-12 items-center justify-between rounded-xl bg-brand-700 text-white', className)}>
      <button
        type="button"
        onClick={onDecrement}
        className="grid h-12 w-12 shrink-0 place-items-center rounded-l-xl hover:bg-brand-800"
        aria-label={t('removeOne', { name: label })}
      >
        <Minus className="h-5 w-5" strokeWidth={2.5} />
      </button>
      <span className="min-w-0 flex-1 px-1 text-center text-sm font-bold leading-tight tabular sm:text-base" aria-live="polite">
        {display ?? qty}
      </span>
      <button
        type="button"
        onClick={onIncrement}
        disabled={atMax}
        title={atMax ? t('maxQty') : undefined}
        className="grid h-12 w-12 shrink-0 place-items-center rounded-r-xl hover:bg-brand-800 disabled:opacity-40"
        aria-label={t('addOne', { name: label })}
      >
        <Plus className="h-5 w-5" strokeWidth={2.5} />
      </button>
    </div>
  );
}
