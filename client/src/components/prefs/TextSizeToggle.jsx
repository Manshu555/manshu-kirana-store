import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { Check, Type } from 'lucide-react';
import { savePreferences } from '../../features/auth/authSlice.js';
import { cn } from '../../utils/format.js';

const KEY = 'mks_text_size';
export const TEXT_SIZES = [
  ['normal', 100],
  ['large', 115],
  ['larger', 130],
];

export function readTextSize() {
  try {
    const v = localStorage.getItem(KEY);
    return TEXT_SIZES.some(([k]) => k === v) ? v : 'normal';
  } catch {
    return 'normal';
  }
}

/** Scales every rem-based size (Tailwind) by changing the root font size. */
export function applyTextSize(size) {
  const pct = TEXT_SIZES.find(([k]) => k === size)?.[1] ?? 100;
  document.documentElement.style.fontSize = pct === 100 ? '' : `${pct}%`;
  document.documentElement.dataset.textSize = size;
}

/** "Text size" control: 100% / 115% / 130%, remembered on this device (§7). */
export function TextSizeToggle({ className }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);
  const [size, setSize] = useState(readTextSize);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    applyTextSize(size);
    try {
      localStorage.setItem(KEY, size);
    } catch {
      /* ignore */
    }
  }, [size]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className="flex min-h-11 min-w-11 flex-col items-center justify-center rounded-xl px-1.5 text-ink-700 hover:bg-ink-100/70"
      >
        <Type className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold leading-tight">{t('textSize.button')}</span>
      </button>
      {open && (
        <div role="group" aria-label={t('textSize.label')} className="absolute right-0 top-full z-50 mt-2 w-48 animate-pop rounded-2xl border border-ink-100 bg-white p-1.5 shadow-[var(--shadow-pop)]">
          {TEXT_SIZES.map(([key, pct]) => (
            <button
              key={key}
              type="button"
              aria-pressed={size === key}
              onClick={() => {
                setSize(key);
                setOpen(false);
                if (user) dispatch(savePreferences({ largeText: key !== 'normal' }));
              }}
              className={cn('flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-semibold hover:bg-ink-100/60', size === key && 'bg-brand-50 text-brand-800')}
            >
              <span style={{ fontSize: `${pct * 0.15}px` }} aria-hidden="true">
                A
              </span>
              <span className="flex-1 text-sm">{t(`textSize.${key}`)}</span>
              {size === key && <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
