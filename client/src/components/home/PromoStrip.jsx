import { useSelector } from 'react-redux';
import { Clock, ShieldCheck, Store, Truck } from 'lucide-react';
import { formatPrice } from '../../utils/format.js';

export function PromoStrip() {
  const s = useSelector((st) => st.store.settings);
  if (!s) return null;
  const firstWindow = s.deliveryWindows?.[0]?.label?.split('–')[0]?.trim();
  const items = [
    {
      Icon: Truck,
      title: s.freeDeliveryAbove ? `Free delivery above ${formatPrice(s.freeDeliveryAbove)}` : 'Home delivery',
      text: s.deliveryFee ? `Otherwise ${formatPrice(s.deliveryFee)} per order` : 'No delivery charges',
    },
    {
      Icon: Clock,
      title: 'Pick a delivery slot',
      text: firstWindow ? `Slots from ${firstWindow}, morning to evening` : 'Morning, afternoon or evening',
    },
    s.pickupEnabled
      ? { Icon: Store, title: 'Store pickup available', text: 'Order online, collect at the counter' }
      : null,
    // Online payment options are advertised only once Razorpay is configured (Phase 7)
    s.codEnabled
      ? { Icon: ShieldCheck, title: 'Cash on delivery', text: 'Pay when your order arrives' }
      : null,
  ].filter(Boolean);

  return (
    <section aria-label="Why shop with us" className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-4">
      {items.map(({ Icon, title, text }) => (
        <div key={title} className="flex min-w-[240px] items-center gap-3 rounded-2xl border border-ink-100 bg-white px-4 py-3.5 sm:min-w-0">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-ink-900">{title}</span>
            <span className="block text-xs text-ink-500">{text}</span>
          </span>
        </div>
      ))}
    </section>
  );
}
