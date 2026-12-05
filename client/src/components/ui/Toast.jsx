import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Info, X } from 'lucide-react';
import { dismissNotice } from '../../features/cart/cartSlice.js';

/** Shows cart notices such as "Only 3 can be added". */
export function CartToast() {
  const dispatch = useDispatch();
  const notice = useSelector((s) => s.cart.notice);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => dispatch(dismissNotice()), 3500);
    return () => clearTimeout(t);
  }, [notice, dispatch]);
  if (!notice) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-20 z-[70] flex justify-center px-4 md:bottom-6">
      <div className="flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-sm text-white shadow-[var(--shadow-pop)]">
        <Info className="h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
        <span>{notice}</span>
        <button onClick={() => dispatch(dismissNotice())} className="ml-1 rounded-full p-1 text-white/70 hover:text-white" aria-label="Dismiss">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
