import { NavLink } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { Heart, House, LayoutGrid, Search, ShoppingCart } from 'lucide-react';
import { openCart, selectCartCount } from '../../features/cart/cartSlice.js';
import { cn } from '../../utils/format.js';

const item = 'flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold';

export function MobileBottomNav() {
  const dispatch = useDispatch();
  const count = useSelector(selectCartCount);
  const link = ({ isActive }) => cn(item, isActive ? 'text-brand-700' : 'text-ink-500');
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-100 bg-white/95 pb-safe backdrop-blur md:hidden">
      <div className="flex">
        <NavLink to="/" end className={link}>
          <House className="h-5 w-5" aria-hidden="true" /> Home
        </NavLink>
        <NavLink to="/categories" className={link}>
          <LayoutGrid className="h-5 w-5" aria-hidden="true" /> Categories
        </NavLink>
        <NavLink to="/search" className={link}>
          <Search className="h-5 w-5" aria-hidden="true" /> Search
        </NavLink>
        <NavLink to="/wishlist" className={link}>
          <Heart className="h-5 w-5" aria-hidden="true" /> Wishlist
        </NavLink>
        <button type="button" onClick={() => dispatch(openCart())} className={cn(item, 'text-ink-500')} aria-label={`Cart, ${count} items`}>
          <span className="relative">
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
            {count > 0 && (
              <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-white">
                {count}
              </span>
            )}
          </span>
          Cart
        </button>
      </div>
    </nav>
  );
}
