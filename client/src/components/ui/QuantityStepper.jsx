import { Minus, Plus } from 'lucide-react';
import { cn } from '../../utils/format.js';

export function QuantityStepper({ qty, onIncrement, onDecrement, max, size = 'md', className, label = 'item' }) {
  const atMax = max != null && qty >= max;
  const h = size === 'sm' ? 'h-8' : 'h-9';
  return (
    <div className={cn('flex items-center justify-between rounded-xl bg-brand-600 text-white', h, className)}>
      <button type="button" onClick={onDecrement} className={cn('grid place-items-center rounded-l-xl px-2.5 hover:bg-brand-700', h)} aria-label={`Remove one ${label}`}>
        <Minus className="h-4 w-4" strokeWidth={2.5} />
      </button>
      <span className="min-w-6 text-center text-sm font-bold tabular" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        onClick={onIncrement}
        disabled={atMax}
        title={atMax ? 'Maximum available quantity reached' : undefined}
        className={cn('grid place-items-center rounded-r-xl px-2.5 hover:bg-brand-700 disabled:opacity-40', h)}
        aria-label={`Add one more ${label}`}
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}
