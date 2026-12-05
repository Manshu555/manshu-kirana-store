import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Translates an API error (or a Redux SerializedError / string) into the current
 * language: code + params → errors namespace, falling back to the English message.
 */
export function useErrorText() {
  const { t } = useTranslation('errors');
  return useCallback(
    (err) => {
      if (!err) return t('generic');
      if (typeof err === 'string') return err;
      const code = err.code && err.code !== 'ERR_BAD_REQUEST' ? err.code : null;
      if (code) return t(code, { ...(err.params || {}), defaultValue: err.message || t('generic') });
      return err.message || t('generic');
    },
    [t],
  );
}
