import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { quantityParts } from '@mks/shared/quantity';

const timeFormats = {};
const dayFormats = {};
const locale = (lng) => (lng === 'hi' ? 'hi-IN' : 'en-IN');

/** "07:00" → "7:00 am" (en-IN) / "7:00 am" in hi-IN digits stay Western (§22.1). */
export function formatTime(hhmm, lng) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const key = locale(lng);
  timeFormats[key] ||= new Intl.DateTimeFormat(key, { hour: 'numeric', minute: '2-digit', hour12: true, numberingSystem: 'latn' });
  return timeFormats[key].format(new Date(2000, 0, 1, h, m));
}

const DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
export function formatDay(dayKey, lng, style = 'short') {
  const key = `${locale(lng)}-${style}`;
  dayFormats[key] ||= new Intl.DateTimeFormat(locale(lng), { weekday: style });
  // 2000-01-02 was a Sunday
  return dayFormats[key].format(new Date(2000, 0, 2 + (DAY_INDEX[dayKey] ?? 0)));
}

export const formatWindow = (w, lng) => (w?.start && w?.end ? `${formatTime(w.start, lng)} – ${formatTime(w.end, lng)}` : w?.label || '');

/** Quantity label in the current language: 1500 g → "1.5 kg" / "1.5 किलो". */
export function useQuantityLabel() {
  const { t } = useTranslation('units');
  return useCallback(
    (base, baseUnit, unit) => {
      const p = quantityParts(base, baseUnit, unit);
      return `${p.value} ${t(p.unit)}`;
    },
    [t],
  );
}
