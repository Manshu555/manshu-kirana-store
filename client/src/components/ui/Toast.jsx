import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { CircleCheck, Info, X } from 'lucide-react';
import { dismissNotice } from '../../features/cart/cartSlice.js';
import { dismissWishlistNotice } from '../../features/wishlist/wishlistSlice.js';
import { pick } from '../../i18n/localized.js';
import { useErrorText } from '../../hooks/useErrorText.js';

/** Cart feedback toast with icon + short text ("✓ Added to cart", "Only 3 can be added"). */
export function CartToast() {
  const dispatch = useDispatch();
  const { t, i18n } = useTranslation('cart');
  const errorText = useErrorText();
  const notice = useSelector((s) => s.cart.notice);
  const drawerOpen = useSelector((s) => s.cart.drawerOpen);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => dispatch(dismissNotice()), 3500);
    return () => clearTimeout(timer);
  }, [notice, dispatch]);
  if (!notice) return null;
  const ok =
    notice.code === 'ADDED' ||
    notice.code === 'CART_MERGED' ||
    notice.code === 'MERGE_KEPT_SAVED' ||
    notice.code === 'MERGE_KEPT_DEVICE';
  if (notice.code === 'ADDED' && drawerOpen) return null;
  const Icon = ok ? CircleCheck : Info;
  const text = notice.isApiError
    ? errorText(notice)
    : t(`notice.${notice.code}`, { ...notice.params, name: pick(notice.params, 'name', i18n.language) });
  return (
    <div role="status" className="fixed inset-x-0 bottom-36 z-[70] flex justify-center px-4 md:bottom-6">
      <div className="flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-ink-900 py-2 pl-4 pr-2 text-[15px] text-white shadow-[var(--shadow-pop)]">
        <Icon className="h-5 w-5 shrink-0 text-leaf" aria-hidden="true" />
        <span>{text}</span>
        <button onClick={() => dispatch(dismissNotice())} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/80 hover:text-white" aria-label={t('common:dismiss')}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** Error/warning toast for wishlist sync actions when signed in. */
export function WishlistToast() {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const notice = useSelector((s) => s.wishlist.notice);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => dispatch(dismissWishlistNotice()), 4000);
    return () => clearTimeout(timer);
  }, [notice, dispatch]);
  if (!notice) return null;
  return (
    <div role="alert" className="fixed inset-x-0 bottom-36 z-[70] flex justify-center px-4 md:bottom-6">
      <div className="flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-ink-900 py-2 pl-4 pr-2 text-[15px] text-white shadow-[var(--shadow-pop)]">
        <Info className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
        <span>{errorText(notice)}</span>
        <button onClick={() => dispatch(dismissWishlistNotice())} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/80 hover:text-white" aria-label={t('dismiss')}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
