import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { ShoppingBasket, Trash2, Truck } from 'lucide-react';
import { Drawer } from '../../components/ui/Modal.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { QuantityStepper } from '../../components/ui/QuantityStepper.jsx';
import { ProductImage } from '../../components/product/ProductImage.jsx';
import { EmptyState } from '../../components/ui/States.jsx';
import {
  closeCart,
  decrementItem,
  incrementItem,
  removeItem,
  selectCartCount,
  selectCartItems,
  selectCartTotals,
} from './cartSlice.js';
import { formatPrice } from '../../utils/format.js';

export function CartDrawer() {
  const dispatch = useDispatch();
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
      title={`My cart${count ? ` (${count})` : ''}`}
      footer={
        items.length > 0 && (
          <div>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-500">Items total</dt>
                <dd className="font-semibold tabular">{formatPrice(subtotal)}</dd>
              </div>
              {savings > 0 && (
                <div className="flex justify-between text-brand-700">
                  <dt>You save</dt>
                  <dd className="font-semibold tabular">−{formatPrice(savings)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-500">Delivery (estimate)</dt>
                <dd className="font-semibold tabular">{deliveryFee ? formatPrice(deliveryFee) : 'FREE'}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] leading-4 text-ink-400">
              Prices, offers and delivery charges are re-checked by the store at checkout.
            </p>
            {belowMin && (
              <p className="mt-3 rounded-lg bg-saffron-50 px-3 py-2 text-xs font-medium text-saffron-700">
                Minimum order is {formatPrice(minOrder)}. Add {formatPrice(minOrder - subtotal)} more to check out.
              </p>
            )}
            <Button as={Link} to="/checkout" onClick={close} size="lg" className="mt-3 w-full" aria-disabled={belowMin} tabIndex={belowMin ? -1 : 0} style={belowMin ? { pointerEvents: 'none', opacity: 0.5 } : undefined}>
              Proceed to checkout · {formatPrice(subtotal + deliveryFee)}
            </Button>
          </div>
        )
      }
    >
      {items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={ShoppingBasket}
            title="Your cart is empty"
            message="Add fresh fruits, vegetables and daily essentials to get started."
            action={
              <Button as={Link} to="/" onClick={close}>
                Start shopping
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {freeAbove > 0 && (
            <div className="rounded-2xl bg-white p-3.5 shadow-[var(--shadow-card)]">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                <Truck className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {toFree > 0 ? <>Add {formatPrice(toFree)} more for FREE delivery</> : 'Yay! You get FREE delivery'}
              </p>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink-100">
                <div className="h-full rounded-full bg-brand-500 transition-[width] duration-500" style={{ width: `${Math.min(100, (subtotal / freeAbove) * 100)}%` }} />
              </div>
            </div>
          )}
          <ul className="divide-y divide-ink-100 rounded-2xl bg-white shadow-[var(--shadow-card)]">
            {items.map((i) => (
              <li key={i.variantId} className="flex gap-3 p-3">
                <Link to={`/product/${i.slug}`} onClick={close} className="shrink-0">
                  <ProductImage src={i.image} alt={i.name} tint={i.categoryColor || undefined} size="sm" className="h-16 w-16 rounded-xl" />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-5">{i.name}</p>
                  <p className="text-xs text-ink-500">{i.label}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-bold tabular">
                      {formatPrice(i.price * i.qty)}
                      {i.mrp > i.price && <span className="ml-1.5 text-xs font-normal text-ink-400 line-through">{formatPrice(i.mrp * i.qty)}</span>}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => dispatch(removeItem(i.variantId))} className="grid h-8 w-8 place-items-center rounded-lg text-ink-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${i.name} from cart`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <QuantityStepper
                        size="sm"
                        className="w-[88px]"
                        qty={i.qty}
                        max={i.maxQty}
                        label={i.name}
                        onIncrement={() => dispatch(incrementItem(i.variantId))}
                        onDecrement={() => dispatch(decrementItem(i.variantId))}
                      />
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
