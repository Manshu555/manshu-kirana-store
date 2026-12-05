import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ShoppingBasket, Trash2, Truck } from 'lucide-react';
import { Drawer } from '../../components/ui/Modal.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { QuantityStepper } from '../../components/ui/QuantityStepper.jsx';
import { ProductImage } from '../../components/product/ProductImage.jsx';
import { EmptyState } from '../../components/ui/States.jsx';
import { useLocalized } from '../../i18n/localized.js';
import { useVariantLabel } from '../../i18n/variantLabel.js';
import { useQuantityLabel } from '../../i18n/formatters.js';
import {
  closeCart,
  decrementItem,
  incrementItem,
  itemLineMrp,
  itemLinePrice,
  removeItem,
  selectCartCount,
  selectCartItems,
  selectCartTotals,
} from './cartSlice.js';
import { formatPrice } from '../../utils/format.js';

export function CartDrawer() {
  const dispatch = useDispatch();
  const { t } = useTranslation('cart');
  const l = useLocalized();
  const vl = useVariantLabel();
  const ql = useQuantityLabel();
  const open = useSelector((s) => s.cart.drawerOpen);
  const items = useSelector(selectCartItems);
  const count = useSelector(selectCartCount);
  const { subtotal, savings } = useSelector(selectCartTotals);
  const settings = useSelector((s) => s.store.settings);
  const close = () => dispatch(closeCart());

  const freeAbove = settings?.freeDeliveryAbove ?? 0;
  const fee = settings?.deliveryFee ?? 0;
  const deliveryFee = subtotal >= freeAbove ? 0 : fee;
  const toFree = Math.max(0, freeAbove - subtotal);
  const minOrder = settings?.minOrderAmount ?? 0;
  const belowMin = subtotal < minOrder;

  return (
    <Drawer
      open={open}
      onClose={close}
      title={count ? t('titleCount', { count }) : t('title')}
      footer={
        items.length > 0 && (
          <div>
            <dl className="space-y-1.5 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-ink-500">{t('itemsTotal')}</dt>
                <dd className="font-semibold tabular">{formatPrice(subtotal)}</dd>
              </div>
              {savings > 0 && (
                <div className="flex justify-between text-brand-700">
                  <dt>{t('youSave')}</dt>
                  <dd className="font-semibold tabular">−{formatPrice(savings)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-500">{t('deliveryEstimate')}</dt>
                <dd className="font-semibold tabular">{deliveryFee ? formatPrice(deliveryFee) : t('common:free')}</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs leading-5 text-ink-500">{t('recheck')}</p>
            {belowMin && (
              <p className="mt-3 rounded-lg bg-saffron-50 px-3 py-2 text-sm font-medium text-ink-900">
                {t('minOrder', { min: formatPrice(minOrder), more: formatPrice(minOrder - subtotal) })}
              </p>
            )}
            <Button
              as={Link}
              to="/checkout"
              onClick={close}
              size="lg"
              className="mt-3 w-full"
              aria-disabled={belowMin}
              tabIndex={belowMin ? -1 : 0}
              style={belowMin ? { pointerEvents: 'none', opacity: 0.5 } : undefined}
            >
              {t('proceed', { total: formatPrice(subtotal + deliveryFee) })}
            </Button>
          </div>
        )
      }
    >
      {items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={ShoppingBasket}
            title={t('emptyTitle')}
            message={t('emptyText')}
            action={
              <Button as={Link} to="/" onClick={close}>
                {t('common:startShopping')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {freeAbove > 0 && (
            <div className="rounded-2xl bg-white p-3.5 shadow-[var(--shadow-card)]">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-ink-900" aria-live="polite">
                <Truck className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                {toFree > 0 ? t('addMoreFree', { amount: formatPrice(toFree) }) : t('gotFree')}
              </p>
              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-ink-100">
                <div className="h-full rounded-full bg-brand-600 transition-[width] duration-500" style={{ width: `${Math.min(100, (subtotal / freeAbove) * 100)}%` }} />
              </div>
            </div>
          )}
          <ul className="divide-y divide-ink-100 rounded-2xl bg-white shadow-[var(--shadow-card)]">
            {items.map((i) => {
              const isLoose = i.kind === 'loose' && i.loose;
              const lineTotal = itemLinePrice(i);
              const lineMrpVal = itemLineMrp(i);
              const displayQty = isLoose ? ql(i.qty, i.loose.baseUnit) : undefined;
              const subLabel = isLoose
                ? `${displayQty} · ${t('product:perUnit', { price: formatPrice(i.price), unit: t(`units:${i.loose.displayUnit}`) })}`
                : vl(i.label);
              return (
                <li key={i.variantId} className="flex gap-3 p-3">
                  <Link to={`/product/${i.slug}`} onClick={close} className="shrink-0" tabIndex={-1} aria-hidden="true">
                    <ProductImage src={i.image} alt="" tint={i.categoryColor || undefined} icon={i.categoryIcon || undefined} size="sm" className="h-16 w-16 rounded-xl" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={`/product/${i.slug}`} onClick={close} className="line-clamp-2 text-[15px] font-semibold leading-snug hover:text-brand-700">
                      {l(i)}
                    </Link>
                    <p className="text-sm text-ink-500">{subLabel}</p>
                    <p className="mt-1 text-base font-bold tabular">
                      {formatPrice(lineTotal)}
                      {lineMrpVal > lineTotal && (
                        <span className="ml-1.5 text-sm font-normal text-ink-500 line-through">{formatPrice(lineMrpVal)}</span>
                      )}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button
                        onClick={() => dispatch(removeItem(i.variantId))}
                        className="grid h-11 w-11 place-items-center rounded-xl text-ink-500 hover:bg-red-50 hover:text-red-700"
                        aria-label={t('remove', { name: l(i) })}
                      >
                        <Trash2 className="h-5 w-5" />
                      </button>
                      <QuantityStepper
                        className={isLoose ? 'min-w-[10.5rem]' : 'w-36'}
                        qty={i.qty}
                        display={displayQty}
                        max={i.maxQty}
                        label={l(i)}
                        onIncrement={() => dispatch(incrementItem(i.variantId))}
                        onDecrement={() => dispatch(decrementItem(i.variantId))}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
