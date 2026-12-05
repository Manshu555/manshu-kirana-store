import { useEffect, useRef } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '../ui/Button.jsx';

/** Loads the next page when scrolled near; keeps a button as a fallback. */
export function InfiniteSentinel({ hasMore, loading, error, onLoadMore, shown, total }) {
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
    <div ref={ref} className="mt-8 flex flex-col items-center gap-3 text-sm text-ink-500">
      <p aria-live="polite">
        Showing {shown} of {total} products
      </p>
      {hasMore && (
        <>
          {loading ? (
            <LoaderCircle className="h-6 w-6 animate-spin text-brand-600" aria-label="Loading more products" />
          ) : (
            <Button variant="secondary" onClick={onLoadMore}>
              {error ? 'Retry loading more' : 'Load more products'}
            </Button>
          )}
          {error && <p className="text-red-600">{error}</p>}
        </>
      )}
      {!hasMore && shown > 24 && <p className="text-xs text-ink-400">You’ve reached the end</p>}
    </div>
  );
}
