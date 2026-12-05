import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { Heart } from 'lucide-react';
import { get } from '../../api/client.js';
import { ProductGrid } from '../../components/product/ProductGrid.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';

export default function WishlistPage() {
  const ids = useSelector((s) => s.wishlist.ids);
  const [state, setState] = useState({ status: 'idle', items: [], error: null });
  const key = ids.join(',');

  useEffect(() => {
    document.title = 'Wishlist — Manshu Kirana Store';
    if (!key) return setState({ status: 'succeeded', items: [], error: null });
    setState((s) => ({ ...s, status: 'loading' }));
    get('/products', { params: { ids: key, limit: 60 } })
      .then((d) => setState({ status: 'succeeded', items: d.items, error: null }))
      .catch((e) => setState({ status: 'failed', items: [], error: e.message }));
    return undefined;
  }, [key]);

  // Hide items removed from the wishlist without refetching
  const items = state.items.filter((p) => ids.includes(p.id));

  return (
    <div className="container-page py-6">
      <h1 className="text-2xl font-extrabold">My wishlist</h1>
      <p className="mt-1 text-sm text-ink-500">Saved on this device. Log in (coming soon) to keep it across devices.</p>
      <div className="mt-5">
        {state.status === 'failed' ? (
          <ErrorState message={state.error} />
        ) : state.status === 'succeeded' && items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Your wishlist is empty"
            message="Tap the heart on any product to save it here."
            action={<Button as={Link} to="/">Browse products</Button>}
          />
        ) : (
          <ProductGrid products={items} loading={state.status !== 'succeeded'} skeletonCount={Math.min(ids.length || 4, 10)} />
        )}
      </div>
    </div>
  );
}
