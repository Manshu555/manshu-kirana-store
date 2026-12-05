import { useEffect, useRef } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '../../hooks/useErrorText.js';

/** Loads the next page when scrolled near; keeps a button as a fallback. */
export function InfiniteSentinel({ hasMore, loading, error, onLoadMore, shown, total }) {
  const { t } = useTranslation('catalog');
  const errorText = useErrorText();
  const ref = useRef(null);
  useEffect(() => {
    if (!hasMore || error) return undefined;
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && onLoadMore(), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, error, onLoadMore]);

  if (!total) return null;
  return (
    <div ref={ref} className="mt-8 flex flex-col items-center gap-3 text-[15px] text-ink-500">
      <p aria-live="polite">
        {t('list.showing', { shown, total })}
      </p>
      {hasMore && (
        <>
          {loading ? (
            <LoaderCircle className="h-6 w-6 animate-spin text-brand-600" aria-label={t('list.loadingMore')} />
          ) : (
            <Button variant="secondary" onClick={onLoadMore}>
              {error ? t('list.retryMore') : t('list.loadMore')}
            </Button>
          )}
          {error && <p className="text-red-700" role="alert">{errorText(error)}</p>}
        </>
      )}
      {!hasMore && shown > 24 && <p className="text-sm text-ink-500">{t('list.end')}</p>}
    </div>
  );
}
