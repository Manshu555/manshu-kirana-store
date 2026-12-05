import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Heart, ShoppingCart, User } from 'lucide-react';
import { Logo } from '../brand/Logo.jsx';
import { SearchBar } from './SearchBar.jsx';
import { LocationSelector } from './LocationSelector.jsx';
import { CategoryNav } from './CategoryNav.jsx';
import { StoreStatusBanner } from './StoreStatusBanner.jsx';
import { LanguageSwitcher } from '../prefs/LanguageSwitcher.jsx';
import { TextSizeToggle } from '../prefs/TextSizeToggle.jsx';
import { openCart, selectCartCount, selectCartTotals } from '../../features/cart/cartSlice.js';
import { formatPrice } from '../../utils/format.js';

/** Icon + short label action (never icon-only for customers, §7). */
function HeaderAction({ to, Icon, label, badge, ariaLabel }) {
  return (
    <Link
      to={to}
      aria-label={ariaLabel}
      className="relative flex min-h-11 min-w-11 flex-col items-center justify-center rounded-xl px-1.5 text-ink-700 hover:bg-ink-100/70"
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className="text-[11px] font-semibold leading-tight">{label}</span>
      {badge > 0 && (
        <span aria-hidden="true" className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
          {badge}
        </span>
      )}
    </Link>
  );
}

export function Header() {
  const dispatch = useDispatch();
  const { t } = useTranslation('nav');
  const count = useSelector(selectCartCount);
  const { subtotal } = useSelector(selectCartTotals);
  const wishCount = useSelector((s) => s.wishlist.ids.length);
  const user = useSelector((s) => s.auth.user);
  const accountLabel = user ? user.name.split(' ')[0].slice(0, 12) : t('login');

  return (
    <header className="sticky top-0 z-40 bg-white/95 shadow-[0_1px_0_rgb(0_0_0/0.04)] backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <StoreStatusBanner />
      <div className="container-page">
        <div className="flex h-16 items-center gap-2 sm:gap-3 lg:h-[72px]">
          <Link to="/" className="shrink-0 rounded-lg">
            <Logo compact tiny />
            <span className="sr-only">, {t('common:home')}</span>
          </Link>

          <div className="hidden md:block">
            <LocationSelector />
          </div>

          <SearchBar className="hidden flex-1 lg:block" />

          <div className="ml-auto flex min-w-0 items-center gap-1 lg:ml-0">
            <div className="min-w-0 md:hidden">
              <LocationSelector compact />
            </div>
            <LanguageSwitcher />
            <TextSizeToggle className="hidden lg:block" />
            <div className="hidden lg:block">
              <HeaderAction to={user ? '/account' : '/login'} Icon={User} label={accountLabel} ariaLabel={user ? `${accountLabel} — ${t('account')}` : t('login')} />
            </div>
            <div className="hidden md:block">
              <HeaderAction to="/wishlist" Icon={Heart} label={t('wishlist')} badge={wishCount} ariaLabel={t('wishlistAria', { count: wishCount })} />
            </div>
            <button
              type="button"
              onClick={() => dispatch(openCart())}
              className="hidden min-h-12 items-center gap-2.5 rounded-xl bg-brand-700 pl-3 pr-4 text-white shadow-sm transition hover:bg-brand-800 md:flex"
            >
              <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              <span className="flex flex-col items-start leading-tight">
                <span className="whitespace-nowrap text-[12px] font-medium text-white/90">{count ? t('cartItems', { count }) : t('myCart')}</span>
                <span className="whitespace-nowrap text-sm font-bold tabular">{count ? formatPrice(subtotal) : t('empty')}</span>
              </span>
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 pb-3 lg:hidden">
          <SearchBar className="flex-1" />
          <TextSizeToggle />
        </div>
      </div>
      <CategoryNav />
    </header>
  );
}
