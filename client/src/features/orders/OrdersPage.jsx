import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Package, RefreshCw } from 'lucide-react';
import { get, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { fetchServerCart, openCart } from '../cart/cartSlice.js';

export default function OrdersPage() {
  const { t, i18n } = useTranslation('orders');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [state, setState] = useState({ status: 'loading', items: [], error: null });
  const [reorderingId, setReorderingId] = useState(null);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const res = await get('/orders');
      setState({ status: 'ready', items: res.items || [], error: null });
    } catch (err) {
      setState({ status: 'error', items: [], error: err });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const buyAgain = async (order) => {
    setReorderingId(order.id);
    try {
      await put('/cart', {
        items: (order.items || []).map((it) => ({ variantId: it.variantId, qty: it.qty })),
      });
      await dispatch(fetchServerCart());
      dispatch(openCart());
    } catch {
      navigate(`/orders/${order.orderId}`);
    } finally {
      setReorderingId(null);
    }
  };

  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    numberingSystem: 'latn',
  });

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <h1 className="text-2xl font-extrabold text-ink-900">{t('title')}</h1>

        {state.status === 'loading' && (
          <div role="status" aria-label={t('loading')} className="space-y-3">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-28 rounded-2xl" />
            ))}
          </div>
        )}
        {state.status === 'error' && (
          <ErrorState message={`${t('loadFailed')} ${errorText(state.error)}`} onRetry={load} />
        )}
        {state.status === 'ready' && state.items.length === 0 && (
          <EmptyState
            icon={Package}
            title={t('emptyTitle')}
            message={t('emptyMessage')}
            action={
              <Button as={Link} to="/">
                {t('browseStore')}
              </Button>
            }
          />
        )}

        {state.items.length > 0 && (
          <div className="space-y-3">
            {state.items.map((o) => (
              <article key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-ink-900 tabular">{o.orderId}</h2>
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-xs font-bold',
                          o.status === 'Delivered'
                            ? 'bg-brand-100 text-brand-800'
                            : o.status === 'Cancelled'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-saffron-100 text-ink-900',
                        )}
                      >
                        {t(`statuses.${o.status}`)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink-600">
                      {dateFmt.format(new Date(o.createdAt))} · {o.items?.length || 0} ·{' '}
                      <strong className="text-ink-900 tabular">{formatPrice(o.pricing?.grandTotal)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" loading={reorderingId === o.id} onClick={() => buyAgain(o)}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      {reorderingId === o.id ? t('buyingAgain') : t('buyAgain')}
                    </Button>
                    <Button as={Link} to={`/orders/${o.orderId}`} size="sm">
                      {t('viewOrder')}
                    </Button>
                  </div>
                </div>

                {o.deliveryOtp?.code && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2">
                    <div>
                      <p className="text-xs font-extrabold uppercase tracking-wide text-brand-800">
                        {t('deliveryOtp.label')}
                      </p>
                      <p className="text-xs text-brand-700">{t('deliveryOtp.badgeHint')}</p>
                    </div>
                    <span
                      data-testid={`order-otp-${o.orderId}`}
                      className="rounded-lg border border-brand-300 bg-white px-3 py-1 text-lg font-black tracking-[0.22em] text-brand-900 tabular"
                    >
                      {o.deliveryOtp.code}
                    </span>
                  </div>
                )}

                {o.deliveryOtp?.verified && (
                  <p className="mt-2.5 text-xs font-bold text-brand-700">{t('deliveryOtp.verified')}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
