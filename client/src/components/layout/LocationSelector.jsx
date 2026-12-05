import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ChevronDown, CircleCheck, MapPin, Store, TriangleAlert } from 'lucide-react';
import { Modal } from '../ui/Modal.jsx';
import { Button } from '../ui/Button.jsx';
import { checkPincode, clearLocationCheck } from '../../features/store/storeSlice.js';
import { cn } from '../../utils/format.js';

export function LocationSelector({ compact = false }) {
  const dispatch = useDispatch();
  const location = useSelector((s) => s.store.location);
  const settings = useSelector((s) => s.store.settings);
  const check = useSelector((s) => s.store.locationCheck);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState(location?.pincode || '');
  const valid = /^\d{6}$/.test(pin);

  useEffect(() => {
    if (open) dispatch(clearLocationCheck());
  }, [open, dispatch]);

  const label = compact && location
    ? location.pincode
    : location
    ? location.deliverable
      ? location.area || location.pincode
      : `${location.pincode} · pickup only`
    : 'Select pincode';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'group flex min-w-0 items-center gap-2 rounded-xl text-left transition hover:bg-ink-100/70',
          compact ? 'px-1.5 py-1' : 'px-2.5 py-1.5',
        )}
        aria-label={`Delivery location: ${label}. Change`}
      >
        <MapPin className={cn('shrink-0 text-brand-600', compact ? 'h-4 w-4' : 'h-5 w-5')} aria-hidden="true" />
        <span className="min-w-0">
          {!compact && <span className="block text-[11px] font-medium leading-tight text-ink-500">Deliver to</span>}
          <span className="flex items-center gap-0.5 text-sm font-bold leading-tight text-ink-900">
            <span className="max-w-[140px] truncate lg:max-w-[180px]">{label}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-400 group-hover:text-ink-700" aria-hidden="true" />
          </span>
        </span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Where should we deliver?">
        <p className="text-sm text-ink-500">
          We deliver to selected pincodes around our store. Enter yours to check availability.
        </p>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) dispatch(checkPincode(pin));
          }}
        >
          <input
            autoFocus
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="6-digit pincode"
            aria-label="Pincode"
            className="h-11 flex-1 rounded-xl border border-ink-200 px-3.5 text-base tracking-widest tabular focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
          />
          <Button type="submit" size="lg" disabled={!valid} loading={check.status === 'loading'}>
            Check
          </Button>
        </form>

        {check.status === 'failed' && <p className="mt-3 text-sm text-red-600">{check.error}</p>}
        {check.result && (
          <div
            className={cn(
              'mt-4 flex gap-3 rounded-2xl p-3.5 text-sm',
              check.result.deliverable ? 'bg-brand-50 text-brand-800' : 'bg-saffron-50 text-saffron-700',
            )}
            role="status"
          >
            {check.result.deliverable ? (
              <CircleCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
            ) : (
              <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <div>
              <p className="font-semibold">{check.result.message}</p>
              {check.result.deliverable && (
                <Button size="sm" className="mt-3" onClick={() => setOpen(false)}>
                  Start shopping
                </Button>
              )}
            </div>
          </div>
        )}

        {settings?.deliveryAreas?.length > 0 && (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Areas we deliver to</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {settings.deliveryAreas.map((a) => (
                <button
                  key={a.pincode}
                  type="button"
                  onClick={() => {
                    setPin(a.pincode);
                    dispatch(checkPincode(a.pincode));
                  }}
                  className="rounded-full border border-ink-200 px-3 py-1 text-xs font-medium text-ink-700 hover:border-brand-400 hover:bg-brand-50"
                >
                  {a.pincode}
                </button>
              ))}
            </div>
          </div>
        )}
        {settings?.pickupEnabled && (
          <p className="mt-5 flex items-start gap-2 rounded-xl bg-ink-100/60 p-3 text-xs text-ink-700">
            <Store className="h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            Outside our delivery area? Order online and pick up from the store counter.
          </p>
        )}
      </Modal>
    </>
  );
}
