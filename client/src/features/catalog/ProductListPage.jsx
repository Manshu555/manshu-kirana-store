import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, SearchX } from 'lucide-react';
import { get } from '../../api/client.js';
import { ProductGrid } from '../../components/product/ProductGrid.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { SearchBar } from '../../components/layout/SearchBar.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { CategoryIcon } from '../../components/ui/CategoryIcon.jsx';
import { cn } from '../../utils/format.js';

const SORT_OPTIONS = [
  ['popular', 'Popularity'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['newest', 'Newest first'],
  ['discount', 'Biggest discount'],
];

/** Listing for /products, /category/:slug and /search?q= (filters expand in Phase 2). */
export default function ProductListPage({ mode = 'all' }) {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const sort = params.get('sort') || 'popular';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [reload, setReload] = useState(0);

  const needsQuery = mode === 'search' && !q.trim();

  useEffect(() => {
    if (needsQuery) return undefined;
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: null }));
    get('/products', {
      params: { category: mode === 'category' ? slug : undefined, q: mode === 'search' ? q : undefined, sort, page, limit: 24 },
      signal: ctrl.signal,
    })
      .then((data) => setState({ status: 'succeeded', data, error: null }))
      .catch((e) => {
        if (e.message !== 'canceled') setState({ status: 'failed', data: null, error: e.message });
      });
    return () => ctrl.abort();
  }, [mode, slug, q, sort, page, needsQuery, reload]);

  const data = state.data;
  const title =
    mode === 'category' ? data?.category?.name || 'Category' : mode === 'search' ? (q ? `Results for “${q}”` : 'Search') : 'All products';

  useEffect(() => {
    document.title = `${title} — Manshu Kirana Store`;
  }, [title]);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  if (needsQuery) {
    return (
      <div className="container-page py-6">
        <h1 className="text-2xl font-extrabold">Search</h1>
        <SearchBar className="mt-4 md:hidden" autoFocus />
        <p className="mt-6 text-sm text-ink-500">Search by product, brand or category — for example “atta”, “Amul” or “snacks”.</p>
      </div>
    );
  }

  return (
    <div className="container-page py-5 sm:py-6">
      <nav aria-label="Breadcrumb" className="text-xs text-ink-500">
        <Link to="/" className="hover:text-brand-700">Home</Link>
        <span className="mx-1.5">/</span>
        <span className="text-ink-700">{title}</span>
      </nav>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          {data?.category && (
            <span className="grid h-12 w-12 place-items-center rounded-2xl text-brand-700" style={{ background: data.category.color }}>
              <CategoryIcon name={data.category.icon} className="h-6 w-6" />
            </span>
          )}
          <div>
            <h1 className="text-xl font-extrabold sm:text-2xl">{title}</h1>
            <p className="text-sm text-ink-500">
              {state.status === 'succeeded' ? `${data.total} product${data.total === 1 ? '' : 's'}` : data?.category?.description || ' '}
            </p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-ink-500">Sort by</span>
          <select
            value={sort}
            onChange={(e) => setParam('sort', e.target.value)}
            className="h-10 rounded-xl border border-ink-200 bg-white px-3 font-semibold text-ink-900 focus:border-brand-500 focus:outline-none"
          >
            {SORT_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-5">
        {state.status === 'failed' ? (
          <ErrorState message={state.error} onRetry={() => setReload((n) => n + 1)} />
        ) : state.status === 'succeeded' && data.items.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={mode === 'search' ? `No results for “${q}”` : 'No products here yet'}
            message={
              mode === 'search'
                ? 'Check the spelling or try a simpler word, like “atta”, “milk” or “biscuit”.'
                : 'We are restocking this shelf. Please check back soon.'
            }
            action={<Button as={Link} to="/" variant="secondary">Back to home</Button>}
          />
        ) : (
          <ProductGrid products={data?.items || []} loading={state.status === 'loading'} />
        )}
      </div>

      {state.status === 'succeeded' && data.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-1.5">
          <button disabled={page <= 1} onClick={() => setParam('page', String(page - 1))} className="grid h-10 w-10 place-items-center rounded-xl border border-ink-200 bg-white disabled:opacity-40" aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          {Array.from({ length: data.totalPages }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              onClick={() => setParam('page', String(n))}
              aria-current={n === page ? 'page' : undefined}
              className={cn('h-10 min-w-10 rounded-xl px-3 text-sm font-semibold', n === page ? 'bg-brand-600 text-white' : 'border border-ink-200 bg-white hover:border-ink-300')}
            >
              {n}
            </button>
          ))}
          <button disabled={page >= data.totalPages} onClick={() => setParam('page', String(page + 1))} className="grid h-10 w-10 place-items-center rounded-xl border border-ink-200 bg-white disabled:opacity-40" aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}
    </div>
  );
}
