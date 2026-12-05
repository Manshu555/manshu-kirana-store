import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { Heart, ShoppingCart, User } from 'lucide-react';
import { Logo } from '../brand/Logo.jsx';
import { SearchBar } from './SearchBar.jsx';
import { LocationSelector } from './LocationSelector.jsx';
import { CategoryNav } from './CategoryNav.jsx';
import { StoreStatusBanner } from './StoreStatusBanner.jsx';
import { openCart, selectCartCount, selectCartTotals } from '../../features/cart/cartSlice.js';
import { formatPrice } from '../../utils/format.js';

export function Header() {
  const dispatch = useDispatch();
  const count = useSelector(selectCartCount);
  const { subtotal } = useSelector(selectCartTotals);
  const wishCount = useSelector((s) => s.wishlist.ids.length);

  return (
    <header className="sticky top-0 z-40 bg-white/95 shadow-[0_1px_0_rgb(0_0_0/0.04)] backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <StoreStatusBanner />
      <div className="container-page">
        <div className="flex h-16 items-center gap-2 sm:gap-4 lg:h-[72px]">
          <Link to="/" className="shrink-0 rounded-lg" aria-label="Manshu Kirana Store home">
            <Logo compact />
          </Link>

          <div className="hidden md:block">
            <LocationSelector />
          </div>

          <SearchBar className="hidden flex-1 md:block" />

          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <div className="md:hidden">
              <LocationSelector compact />
            </div>
            <Link
              to="/login"
              className="hidden h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-700 hover:bg-ink-100/70 sm:flex"
            >
              <User className="h-5 w-5" aria-hidden="true" />
              <span className="hidden lg:inline">Login / Sign up</span>
            </Link>
            <Link
              to="/wishlist"
              className="relative hidden h-10 w-10 place-items-center rounded-xl text-ink-700 hover:bg-ink-100/70 md:grid"
              aria-label={`Wishlist, ${wishCount} items`}
            >
              <Heart className="h-5 w-5" aria-hidden="true" />
              {wishCount > 0 && (
                <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {wishCount}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => dispatch(openCart())}
              className="hidden h-11 items-center gap-2.5 rounded-xl bg-brand-600 pl-3 pr-4 text-white shadow-sm transition hover:bg-brand-700 md:flex"
              aria-label={`Cart, ${count} items`}
            >
              <span className="relative">
                <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="flex flex-col items-start leading-none">
                <span className="text-[11px] font-medium text-brand-100">{count ? `${count} item${count > 1 ? 's' : ''}` : 'My cart'}</span>
                <span className="mt-0.5 text-sm font-bold tabular">{count ? formatPrice(subtotal) : 'Empty'}</span>
              </span>
            </button>
          </div>
        </div>
        <div className="pb-3 md:hidden">
          <SearchBar />
        </div>
      </div>
      <CategoryNav />
    </header>
  );
}
