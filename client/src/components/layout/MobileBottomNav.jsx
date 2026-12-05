import { NavLink } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Heart, House, LayoutGrid, Search, ShoppingCart } from 'lucide-react';
import { openCart, selectCartCount } from '../../features/cart/cartSlice.js';
import { cn } from '../../utils/format.js';

const item = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-center text-[12px] font-semibold leading-tight';

export function MobileBottomNav() {
  const dispatch = useDispatch();
  const { t } = useTranslation('nav');
  const count = useSelector(selectCartCount);
  const link = ({ isActive }) => cn(item, isActive ? 'text-brand-700' : 'text-ink-700');
  return (
    <nav aria-label={t('primary')} className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-100 bg-white/95 pb-safe backdrop-blur md:hidden">
      <div className="flex">
        <NavLink to="/" end className={link}>
          <House className="h-6 w-6" aria-hidden="true" /> {t('home')}
        </NavLink>
        <NavLink to="/categories" className={link}>
          <LayoutGrid className="h-6 w-6" aria-hidden="true" /> {t('categories')}
        </NavLink>
        <NavLink to="/search" className={link}>
          <Search className="h-6 w-6" aria-hidden="true" /> {t('search')}
        </NavLink>
        <NavLink to="/wishlist" className={link}>
          <Heart className="h-6 w-6" aria-hidden="true" /> {t('wishlist')}
        </NavLink>
        <button type="button" onClick={() => dispatch(openCart())} className={cn(item, 'text-ink-700')} aria-label={t('cartAria', { count })}>
          <span className="relative">
            <ShoppingCart className="h-6 w-6" aria-hidden="true" />
            {count > 0 && (
              <span aria-hidden="true" className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-700 px-1 text-[10px] font-bold text-white">
                {count}
              </span>
            )}
          </span>
          {t('cart')}
        </button>
      </div>
    </nav>
  );
}
