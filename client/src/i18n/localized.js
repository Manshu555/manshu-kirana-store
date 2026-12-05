import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/** Picks `${field}Hi` in Hindi when present, else the English field (missing Hindi → English). */
export function pick(obj, field, lng) {
  if (!obj) return '';
  if (lng === 'hi') {
    const hi = obj[`${field}Hi`];
    if (hi && String(hi).trim()) return hi;
  }
  return obj[field] ?? '';
}

export function useLocalized() {
  const { i18n } = useTranslation();
  const lng = i18n.language;
  return useCallback((obj, field = 'name') => pick(obj, field, lng), [lng]);
}
