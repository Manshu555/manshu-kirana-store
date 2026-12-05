import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Heart } from 'lucide-react';
import { get } from '../../api/client.js';
import { ProductGrid } from '../../components/product/ProductGrid.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';

export default function WishlistPage() {
  const { t } = useTranslation('catalog');
  const errorText = useErrorText();
  const ids = useSelector((s) => s.wishlist.ids);
  const [state, setState] = useState({ status: 'idle', items: [], error: null });
  const key = ids.join(',');

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('wishlist.title') });
  }, [t]);

  useEffect(() => {
    if (!key) return setState({ status: 'succeeded', items: [], error: null });
    setState((s) => ({ ...s, status: 'loading' }));
    get('/products', { params: { ids: key, limit: 60 } })
      .then((d) => setState({ status: 'succeeded', items: d.items, error: null }))
      .catch((e) => setState({ status: 'failed', items: [], error: e }));
    return undefined;
  }, [key]);

  // Hide items removed from the wishlist without refetching
  const items = state.items.filter((p) => ids.includes(p.id));

  return (
    <div className="container-page py-6">
      <h1 className="text-2xl font-extrabold">{t('wishlist.title')}</h1>
      <p className="mt-1 text-[15px] text-ink-500">{t('wishlist.note')}</p>
      <div className="mt-5">
        {state.status === 'failed' ? (
          <ErrorState message={errorText(state.error)} />
        ) : state.status === 'succeeded' && items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title={t('wishlist.emptyTitle')}
            message={t('wishlist.emptyText')}
            action={<Button as={Link} to="/">{t('common:browseProducts')}</Button>}
          />
        ) : (
          <ProductGrid products={items} loading={state.status !== 'succeeded'} skeletonCount={Math.min(ids.length || 4, 10)} />
        )}
      </div>
    </div>
  );
}
