import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, MessageCircle, Package } from 'lucide-react';
import { get } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { formatPrice } from '../../utils/format.js';
import { buildOrderWhatsappUrl } from '../../utils/whatsappLinks.js';

export default function OrderSuccessPage() {
  const { orderId } = useParams();
  const { state } = useLocation();
  const { t, i18n } = useTranslation('orders');
  const storeSettings = useSelector((s) => s.store.settings);
  const [order, setOrder] = useState(state?.order || null);
  const [loading, setLoading] = useState(!state?.order);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('success.title') });
  }, [t]);

  useEffect(() => {
    if (order) return;
    get(`/orders/${orderId}`)
      .then((res) => setOrder(res.order))
      .finally(() => setLoading(false));
  }, [order, orderId]);

  if (loading) {
    return (
      <div className="container-page py-10">
        <Skeleton className="mx-auto h-64 max-w-lg rounded-3xl" />
      </div>
    );
  }

  const waUrl = order
    ? buildOrderWhatsappUrl({
        storeWhatsapp: storeSettings?.whatsappNumber,
        order,
        language: i18n.language,
      })
    : null;

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="mx-auto max-w-lg rounded-3xl border border-brand-200 bg-white p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-100 text-brand-700">
          <CheckCircle2 className="h-10 w-10" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-2xl font-extrabold text-ink-900">{t('success.title')}</h1>
        <p className="mt-1 text-[15px] text-ink-600">{t('success.subtitle')}</p>

        {state?.lateCaptureRefunded && (
          <p role="alert" className="mt-4 rounded-xl bg-saffron-50 px-3 py-2 text-sm font-semibold text-ink-900">
            {t('payment:lateCaptureRefunded')}
          </p>
        )}

        {order && (
          <div className="mt-6 space-y-2 rounded-2xl bg-surface p-4 text-left text-sm">
            <p className="flex justify-between">
              <span className="text-ink-600">{t('success.orderNumber')}</span>
              <strong className="font-extrabold text-ink-900 tabular">{order.orderId}</strong>
            </p>
            <p className="flex justify-between">
              <span className="text-ink-600">{t('success.slot')}</span>
              <strong className="text-ink-900">
                {order.deliverySlot?.date} · {order.deliverySlot?.label}
              </strong>
            </p>
            {order.pricing?.crateDepositTotal > 0 && (
              <p className="flex justify-between">
                <span className="text-ink-600">{t('wholesale:cart.crateDepositTotal')}</span>
                <strong className="text-ink-900 tabular">{formatPrice(order.pricing.crateDepositTotal)}</strong>
              </p>
            )}
            <p className="flex justify-between">
              <span className="text-ink-600">{t('detail.grandTotal')}</span>
              <strong className="font-extrabold text-ink-900 tabular">{formatPrice(order.pricing?.grandTotal)}</strong>
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {waUrl && (
            <Button as="a" href={waUrl} target="_blank" rel="noopener noreferrer" variant="secondary" size="lg" className="w-full">
              <MessageCircle className="h-5 w-5 text-brand-700" aria-hidden="true" />
              {t('success.sendWhatsapp')}
            </Button>
          )}
          <Button as={Link} to={`/orders/${order?.orderId || orderId}`} size="lg" className="w-full">
            <Package className="h-5 w-5" aria-hidden="true" />
            {t('success.trackOrder')}
          </Button>
          <Button as={Link} to="/" variant="ghost" size="md" className="w-full">
            {t('success.continueShopping')}
          </Button>
        </div>
      </div>
    </div>
  );
}
