import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Heart, Info } from 'lucide-react';
import { get } from '../../api/client.js';
import { ProductGrid } from '../../components/product/ProductGrid.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { fetchServerWishlist, syncClearUnavailableWishlist } from './wishlistSlice.js';

export default function WishlistPage() {
  const { t } = useTranslation('catalog');
  const dispatch = useDispatch();
  const errorText = useErrorText();
  const authUser = useSelector((s) => s.auth.user);
  const {
    mode,
    ids,
    items: serverItems,
    unavailableCount,
    status: serverStatus,
    error: serverError,
  } = useSelector((s) => s.wishlist);

  const [guestState, setGuestState] = useState({ status: 'idle', items: [], error: null });
  const key = ids.join(',');
  const isServer = mode === 'server' || Boolean(authUser);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('wishlist.title') });
  }, [t]);

  useEffect(() => {
    if (isServer && serverStatus === 'idle' && authUser) {
      dispatch(fetchServerWishlist());
    }
  }, [dispatch, isServer, serverStatus, authUser]);

  const loadGuestProducts = useCallback(() => {
    if (isServer) return;
    if (!key) {
      setGuestState({ status: 'succeeded', items: [], error: null });
      return;
    }
    setGuestState((s) => ({ ...s, status: 'loading', error: null }));
    get('/products', { params: { ids: key, limit: 60 } })
      .then((d) => setGuestState({ status: 'succeeded', items: d.items, error: null }))
      .catch((e) => setGuestState({ status: 'failed', items: [], error: e }));
  }, [isServer, key]);

  useEffect(() => {
    loadGuestProducts();
  }, [loadGuestProducts]);

  const status = isServer ? (serverStatus === 'idle' ? 'loading' : serverStatus) : guestState.status;
  const error = isServer ? serverError : guestState.error;
  // Filter server/guest items by current ids so optimistic/instant removal reflects immediately
  const items = (isServer ? serverItems : guestState.items).filter((p) => ids.includes(p.id));

  return (
    <div className="container-page py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{t('wishlist.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">
            {isServer ? t('wishlist.loggedInNote') : t('wishlist.note')}
          </p>
        </div>
        {!isServer && (
          <Button as={Link} to="/login" variant="secondary" size="sm">
            {t('wishlist.loginToSync')}
          </Button>
        )}
      </div>

      {isServer && unavailableCount > 0 && status === 'succeeded' && (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <span className="flex items-center gap-2 font-medium">
            <Info className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            {t('wishlist.unavailableNote', { count: unavailableCount })}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => dispatch(syncClearUnavailableWishlist())}
          >
            {t('wishlist.clearUnavailable')}
          </Button>
        </div>
      )}

      <div className="mt-5">
        {status === 'failed' ? (
          <ErrorState
            message={errorText(error)}
            onRetry={isServer ? () => dispatch(fetchServerWishlist()) : loadGuestProducts}
          />
        ) : status === 'succeeded' && items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title={t('wishlist.emptyTitle')}
            message={t('wishlist.emptyText')}
            action={<Button as={Link} to="/">{t('common:browseProducts')}</Button>}
          />
        ) : (
          <ProductGrid
            products={items}
            loading={status !== 'succeeded'}
            skeletonCount={Math.min(ids.length || 4, 10)}
          />
        )}
      </div>
    </div>
  );
}
