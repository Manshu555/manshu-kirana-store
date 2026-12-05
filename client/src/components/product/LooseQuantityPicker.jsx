import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { linePrice } from '@mks/shared/pricing';
import { validateLooseQty } from '@mks/shared/looseRules';
import { post } from '../../api/client.js';
import { useQuantityLabel } from '../../i18n/formatters.js';
import { cn, formatPrice } from '../../utils/format.js';

/**
 * Interactive weight / volume picker for loose grocery variants (§21.2).
 * - Renders preset quantity chips (e.g. 250g, 500g, 750g, 1kg, 2kg, 5kg) with prices.
 * - Supports custom quantity selection via >=48px −/+ stepper (and direct input on PDP).
 * - Uses @mks/shared BigInt pricing immediately and verifies custom amounts via POST /cart/line-quote.
 */
export function LooseQuantityPicker({
  variant,
  value,
  onChange,
  compact = false,
  verifyServer = false,
  onQuote,
}) {
  const { t } = useTranslation('product');
  const ql = useQuantityLabel();
  const loose = variant?.loose;
  const [customOpen, setCustomOpen] = useState(false);
  const [rawInput, setRawInput] = useState(String(value ?? ''));
  const [quote, setQuote] = useState({ status: 'idle', data: null });

  const ceiling = loose ? Math.min(loose.maxQty, LIMITS.LOOSE_QTY_MAX[loose.baseUnit] ?? 50_000) : 0;
  const maxAllowed = loose ? Math.min(variant.stock, ceiling) : 0;
  const out = variant.stockStatus === 'out_of_stock' || maxAllowed < (loose?.minQty ?? 1);

  useEffect(() => {
    setRawInput(String(value ?? ''));
  }, [value]);

  const ruleError = loose && value != null ? validateLooseQty(loose, value) : null;
  const stockError = loose && isSafeInt(value) && value > variant.stock ? { code: 'INSUFFICIENT_STOCK' } : null;
  const activeError = ruleError || stockError;

  // Debounced server confirmation for PDP / custom quantities (§6, §21.2)
  useEffect(() => {
    if (!verifyServer || !loose || !isSafeInt(value) || value <= 0 || activeError) {
      setQuote({ status: 'idle', data: null });
      onQuote?.(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      const ctrl = new AbortController();
      setQuote((q) => ({ ...q, status: 'loading' }));
      post('/cart/line-quote', { variantId: variant.id, qty: value }, { signal: ctrl.signal })
        .then((data) => {
          setQuote({ status: 'done', data });
          onQuote?.(data);
        })
        .catch(() => {
          setQuote({ status: 'error', data: null });
        });
      return () => ctrl.abort();
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifyServer, variant?.id, value, Boolean(activeError)]);

  if (!loose) return null;

  const isPreset = loose.presetQtys.includes(value);
  const showCustomPanel = loose.allowCustomQty && (customOpen || !isPreset);

  const stepDown = () => {
    const base = isSafeInt(value) ? value : loose.minQty;
    const next = Math.max(loose.minQty, base - loose.stepQty);
    onChange(next);
  };

  const stepUp = () => {
    const base = isSafeInt(value) ? value : loose.minQty;
    const next = Math.min(maxAllowed, base + loose.stepQty);
    if (next >= loose.minQty) onChange(next);
  };

  const handleInputChange = (e) => {
    const digits = e.target.value.replace(/[^\d]/g, '').slice(0, 6);
    setRawInput(digits);
    if (!digits) return;
    const parsed = Number(digits);
    if (isSafeInt(parsed)) onChange(parsed);
  };

  const errorMessage = () => {
    if (!activeError) return null;
    if (activeError.code === 'INSUFFICIENT_STOCK') {
      return t('errors:INSUFFICIENT_STOCK', { available: ql(variant.stock, loose.baseUnit) });
    }
    if (activeError.code === 'QTY_BELOW_MIN') {
      return t('errors:QTY_BELOW_MIN', { min: ql(loose.minQty, loose.baseUnit) });
    }
    if (activeError.code === 'QTY_ABOVE_MAX') {
      return t('errors:QTY_ABOVE_MAX', { max: ql(ceiling, loose.baseUnit) });
    }
    if (activeError.code === 'QTY_BAD_STEP') {
      return t('errors:QTY_BAD_STEP', { step: ql(loose.stepQty, loose.baseUnit) });
    }
    return t(`errors:${activeError.code}`);
  };

  const presetsToShow = compact ? loose.presetQtys.slice(0, 4) : loose.presetQtys;

  return (
    <div className="space-y-2">
      {!compact && <p className="text-base font-semibold text-ink-800">{t('selectQuantity')}</p>}

      <div
        role="radiogroup"
        aria-label={t('selectQuantity')}
        className={cn('grid gap-1.5', compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}
      >
        {presetsToShow.map((q) => {
          const disabled = q > maxAllowed || out;
          const selected = value === q && !customOpen;
          const price = linePrice(variant, q);
          return (
            <button
              key={q}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => {
                setCustomOpen(false);
                onChange(q);
              }}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border-2 px-1.5 py-1.5 text-center transition',
                compact ? 'min-h-11 text-xs font-bold leading-tight' : 'min-h-14 px-3 py-2 text-sm font-bold',
                selected
                  ? 'border-brand-700 bg-brand-50 text-brand-900'
                  : 'border-ink-300 bg-white text-ink-900 hover:border-ink-400',
                disabled && 'cursor-not-allowed border-ink-200 bg-ink-100/70 text-ink-400 opacity-60',
              )}
            >
              <span>{ql(q, loose.baseUnit)}</span>
              {!compact && <span className="mt-0.5 text-xs font-semibold text-ink-600 tabular">{formatPrice(price)}</span>}
            </button>
          );
        })}

        {loose.allowCustomQty && !out && (
          <button
            type="button"
            aria-expanded={showCustomPanel}
            onClick={() => setCustomOpen((o) => !o)}
            className={cn(
              'flex items-center justify-center gap-1 rounded-xl border-2 px-2 py-1.5 font-bold transition',
              compact ? 'col-span-2 min-h-11 text-xs' : 'min-h-14 text-sm',
              showCustomPanel
                ? 'border-brand-700 bg-brand-50 text-brand-900'
                : 'border-dashed border-ink-300 bg-white text-ink-700 hover:border-ink-400',
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{compact ? t('otherShort') : t('otherQuantity')}</span>
          </button>
        )}
      </div>

      {showCustomPanel && !out && (
        <div className={cn('rounded-xl border border-ink-200 bg-ink-50/70', compact ? 'p-1.5' : 'p-3')}>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={stepDown}
              disabled={!isSafeInt(value) || value <= loose.minQty}
              aria-label={t('cart:removeOne', { name: ql(loose.stepQty, loose.baseUnit) })}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-ink-300 bg-white text-ink-900 hover:bg-ink-100 disabled:opacity-40"
            >
              <Minus className="h-5 w-5" strokeWidth={2.5} />
            </button>

            {compact ? (
              <span className="min-w-0 flex-1 text-center text-sm font-bold text-ink-900 tabular" aria-live="polite">
                {isSafeInt(value) ? ql(value, loose.baseUnit) : ''}
              </span>
            ) : (
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <label className="w-full max-w-[10rem]">
                  <span className="sr-only">{t('customQtyLabel', { unit: t(`units:${loose.baseUnit}`) })}</span>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={rawInput}
                      onChange={handleInputChange}
                      className="h-12 w-full rounded-xl border border-ink-300 bg-white px-3 pr-12 text-center text-base font-bold text-ink-900 tabular focus:border-brand-700 focus:outline-none"
                    />
                    <span className="pointer-events-none absolute right-3 text-xs font-semibold text-ink-500">
                      {t(`units:${loose.baseUnit}`)}
                    </span>
                  </div>
                </label>
                {isSafeInt(value) && value > 0 && (
                  <span className="mt-1 text-xs font-semibold text-brand-700">
                    {ql(value, loose.baseUnit)}
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={stepUp}
              disabled={!isSafeInt(value) || value + loose.stepQty > maxAllowed}
              aria-label={t('cart:addOne', { name: ql(loose.stepQty, loose.baseUnit) })}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-ink-300 bg-white text-ink-900 hover:bg-ink-100 disabled:opacity-40"
            >
              <Plus className="h-5 w-5" strokeWidth={2.5} />
            </button>
          </div>

          {!compact && (
            <p className="mt-2 text-xs text-ink-600">
              {t('customStepHint', {
                step: ql(loose.stepQty, loose.baseUnit),
                min: ql(loose.minQty, loose.baseUnit),
                max: ql(maxAllowed, loose.baseUnit),
              })}
            </p>
          )}
        </div>
      )}

      {activeError && (
        <p role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage()}</span>
        </p>
      )}

      {verifyServer && !activeError && quote.status === 'done' && quote.data?.ok && (
        <p className="flex items-center gap-1 text-xs font-medium text-brand-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('serverVerified')}</span>
        </p>
      )}
    </div>
  );
}
