import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Clock, HandCoins, Store, Truck } from 'lucide-react';
import { formatPrice } from '../../utils/format.js';
import { formatTime } from '../../i18n/formatters.js';

export function PromoStrip() {
  const { t, i18n } = useTranslation('catalog');
  const s = useSelector((st) => st.store.settings);
  if (!s) return null;
  const first = s.deliveryWindows?.[0];
  const items = [
    {
      key: 'delivery',
      Icon: Truck,
      title: s.freeDeliveryAbove ? t('promo.freeAbove', { amount: formatPrice(s.freeDeliveryAbove) }) : t('promo.homeDelivery'),
      text: s.deliveryFee ? t('promo.otherwiseFee', { fee: formatPrice(s.deliveryFee) }) : t('promo.noFee'),
    },
    {
      key: 'slot',
      Icon: Clock,
      title: t('promo.slotTitle'),
      text: first?.start ? t('promo.slotFrom', { time: formatTime(first.start, i18n.language) }) : t('promo.slotAny'),
    },
    s.pickupEnabled ? { key: 'pickup', Icon: Store, title: t('promo.pickupTitle'), text: t('promo.pickupText') } : null,
    // Online payment options are advertised only once Razorpay is configured (Phase 7)
    s.codEnabled ? { key: 'cod', Icon: HandCoins, title: t('promo.codTitle'), text: t('promo.codText') } : null,
  ].filter(Boolean);

  return (
    <section aria-label={t('promo.aria')} tabIndex={0} className="scrollbar-none -mx-4 flex rounded-xl focus-visible:outline-3 focus-visible:outline-brand-700 gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-4">
      {items.map(({ key, Icon, title, text }) => (
        <div key={key} className="flex min-w-[250px] items-center gap-3 rounded-2xl border border-ink-100 bg-white px-4 py-3.5 sm:min-w-0">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-bold text-ink-900">{title}</span>
            <span className="block text-sm text-ink-500">{text}</span>
          </span>
        </div>
      ))}
    </section>
  );
}
