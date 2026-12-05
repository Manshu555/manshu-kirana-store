import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router';
import { SearchX, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocalized } from '../../i18n/localized.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { ProductGrid } from '../../components/product/ProductGrid.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { SearchBar } from '../../components/layout/SearchBar.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { CategoryIcon } from '../../components/ui/CategoryIcon.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { FiltersPanel } from '../../components/catalog/FiltersPanel.jsx';
import { ActiveFilters } from '../../components/catalog/ActiveFilters.jsx';
import { InfiniteSentinel } from '../../components/catalog/InfiniteSentinel.jsx';
import { SubcategoryPictureBar } from '../../components/catalog/SubcategoryPictureBar.jsx';
import { PictureModeToggle } from '../../components/prefs/PictureModeToggle.jsx';
import { useProductListing } from './useProductListing.js';

const SORT_OPTIONS = ['relevance', 'popular', 'price_asc', 'price_desc', 'newest', 'discount'];

const num = (v) => (v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** Reads filter state from the URL (prices in rupees). */
function readFilters(params, slug) {
  return {
    category: slug || params.get('category') || null,
    brands: (params.get('brand') || '').split(',').map((s) => s.trim()).filter(Boolean),
    minPrice: num(params.get('minPrice')),
    maxPrice: num(params.get('maxPrice')),
    inStock: params.get('inStock') === 'true',
  };
}

function FilterSheet({ open, onClose, total, loading, children }) {
  const { t } = useTranslation('catalog');
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] lg:hidden">
      <div className="absolute inset-0 animate-fade-in bg-ink-900/40" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label={t('list.filters')} className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] animate-pop flex-col rounded-t-3xl bg-white">
        <header className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="text-lg font-bold">{t('list.filters')}</h2>
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label={t('list.closeFilters')}>
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <footer className="border-t border-ink-100 p-4 pb-safe">
          <Button size="lg" className="w-full" onClick={onClose} loading={loading}>
            {t('list.showProducts', { count: total })}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Listing for /products, /category/:slug and /search?q= with filters and infinite scroll. */
export default function ProductListPage({ mode = 'all' }) {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { t } = useTranslation('catalog');
  const l = useLocalized();
  const errorText = useErrorText();
  const q = (params.get('q') || '').trim();
  const sub = mode === 'category' ? (params.get('sub') || '').trim() : '';
  const sort = params.get('sort') || '';
  const filters = useMemo(() => readFilters(params, mode === 'category' ? slug : null), [params, slug, mode]);
  const needsQuery = mode === 'search' && !q;

  const apiParams = useMemo(
    () => ({
      category: filters.category || undefined,
      q: mode === 'search' ? q : (sub || undefined),
      brand: filters.brands.length ? filters.brands.join(',') : undefined,
      minPrice: filters.minPrice ?? undefined,
      maxPrice: filters.maxPrice ?? undefined,
      inStock: filters.inStock ? 'true' : undefined,
      sort: sort || undefined,
    }),
    [filters, q, sub, sort, mode],
  );
  const listing = useProductListing(apiParams, { enabled: !needsQuery });
  const { status, items, total, facets, category, search } = listing;

  const title =
    mode === 'category'
      ? (category && l(category)) || t('list.category')
      : mode === 'search'
        ? q
          ? t('list.resultsFor', { q: search?.correctedQuery || q })
          : t('list.search')
        : t('list.allProducts');

  useEffect(() => {
    document.title = t('common:pageTitle', { title });
  }, [title, t]);

  const update = useCallback(
    (patch) => {
      const next = new URLSearchParams(params);
      const set = (k, v) => (v === null || v === undefined || v === '' || v === false ? next.delete(k) : next.set(k, String(v)));
      if ('brands' in patch) set('brand', patch.brands.join(','));
      if ('minPrice' in patch) set('minPrice', patch.minPrice);
      if ('maxPrice' in patch) set('maxPrice', patch.maxPrice);
      if ('inStock' in patch) set('inStock', patch.inStock ? 'true' : null);
      if ('category' in patch) set('category', patch.category);
      if ('sort' in patch) set('sort', patch.sort);
      if ('sub' in patch) set('sub', patch.sub);
      setParams(next, { replace: false });
    },
    [params, setParams],
  );

  const clearAll = () => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (sort) next.set('sort', sort);
    setParams(next);
  };

  const activeCount =
    filters.brands.length +
    (filters.minPrice != null || filters.maxPrice != null ? 1 : 0) +
    (filters.inStock ? 1 : 0) +
    (mode !== 'category' && filters.category ? 1 : 0);

  const categoryFacet = facets?.categories?.find((c) => c.slug === filters.category);
  const categoryName = categoryFacet ? l(categoryFacet) : null;
  const sortOptions = SORT_OPTIONS.filter((v) => v !== 'relevance' || mode === 'search');
  const effectiveSort = sort || listing.sort || (mode === 'search' ? 'relevance' : 'popular');

  if (needsQuery) {
    return (
      <div className="container-page py-6">
        <h1 className="text-2xl font-extrabold">{t('list.search')}</h1>
        <SearchBar className="mt-4 md:hidden" autoFocus />
        <p className="mt-6 text-[15px] text-ink-500">{t('list.searchHint')}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {t('searchBox.chips', { returnObjects: true }).map((term) => (
            <Link key={term} to={`/search?q=${encodeURIComponent(term)}`} className="inline-flex min-h-11 items-center rounded-full border border-ink-200 bg-white px-4 text-[15px] font-medium text-ink-700 hover:border-brand-400 hover:bg-brand-50">
              {term}
            </Link>
          ))}
        </div>
      </div>
    );
  }

  const filtersPanel = (
    <FiltersPanel
      facets={facets}
      value={filters}
      onChange={update}
      categoryMode={mode === 'category' ? 'category' : 'all'}
      categoryHref={mode === 'category' ? '/categories' : undefined}
    />
  );

  return (
    <div className="container-page py-5 sm:py-6">
      <nav aria-label={t('product:breadcrumb')} className="text-sm text-ink-500">
        <Link to="/" className="hover:text-brand-700">{t('common:home')}</Link>
        {mode === 'category' && (
          <>
            <span className="mx-1.5">/</span>
            <Link to="/categories" className="hover:text-brand-700">{t('common:categories')}</Link>
          </>
        )}
        <span className="mx-1.5">/</span>
        <span className="text-ink-700">{title}</span>
      </nav>

      <div className="mt-3 flex items-center gap-3">
        {category && mode === 'category' && (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-brand-700" style={{ background: category.color }}>
            <CategoryIcon name={category.icon} className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold sm:text-2xl">
            {status === 'loading' && !category && mode === 'category' ? <Skeleton className="h-7 w-48" /> : title}
          </h1>
          <p className="text-[15px] text-ink-500">
            {status === 'succeeded' ? t('list.count', { count: total }) : mode === 'category' ? (category && l(category, 'description')) || ' ' : ' '}
          </p>
        </div>
      </div>

      {search?.correctedQuery && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-saffron-50 px-3.5 py-2.5 text-sm text-ink-700" role="status">
          <Sparkles className="h-4 w-4 shrink-0 text-saffron-700" aria-hidden="true" />
          <span>
            <Trans t={t} i18nKey="list.corrected" values={{ query: search.query, corrected: search.correctedQuery }} components={{ b: <span className="font-semibold" /> }} />
          </span>
        </p>
      )}

      {mode === 'category' && (
        <SubcategoryPictureBar categorySlug={slug} activeSub={sub} onSelect={(val) => update({ sub: val })} />
      )}

      <div className="mt-5 lg:grid lg:grid-cols-[248px_1fr] lg:gap-6">
        <aside className="hidden lg:block" aria-label={t('list.filters')}>
          <div className="sticky top-[150px] max-h-[calc(100dvh-170px)] overflow-y-auto rounded-2xl border border-ink-100 bg-white p-4">
            {facets ? filtersPanel : <Skeleton className="h-72 w-full" />}
          </div>
        </aside>

        <div className="min-w-0">
          {/* Toolbar */}
          <div className="sticky top-[150px] z-10 -mx-4 mb-4 flex flex-wrap items-center gap-2 border-b border-ink-100 bg-surface/95 px-4 py-2 backdrop-blur md:top-[124px] lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-ink-300 bg-white px-3.5 text-[15px] font-semibold text-ink-900 lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {t('list.filters')}
              {activeCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-700 px-1 text-[11px] text-white">{activeCount}</span>}
            </button>
            <div className="hidden min-w-0 flex-1 lg:block">
              <ActiveFilters value={filters} categoryName={mode !== 'category' ? categoryName : null} onChange={update} onClearAll={clearAll} />
            </div>
            <PictureModeToggle compact />
            <label className="ml-auto flex items-center gap-2 text-sm">
              <span className="hidden text-ink-500 sm:inline">{t('list.sortBy')}</span>
              <select
                value={effectiveSort}
                onChange={(e) => update({ sort: e.target.value })}
                aria-label={t('list.sortAria')}
                className="min-h-11 max-w-[11.5rem] rounded-xl border border-ink-300 bg-white px-3 font-semibold text-ink-900 focus:border-brand-500 focus:outline-none"
              >
                {sortOptions.map((v) => (
                  <option key={v} value={v}>{t(`sort.${v}`)}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="mb-4 lg:hidden">
            <ActiveFilters value={filters} categoryName={mode !== 'category' ? categoryName : null} onChange={update} onClearAll={clearAll} />
          </div>

          {status === 'failed' ? (
            <ErrorState message={errorText(listing.error)} onRetry={listing.retry} />
          ) : status === 'succeeded' && items.length === 0 ? (
            activeCount > 0 ? (
              <EmptyState
                icon={SlidersHorizontal}
                title={t('list.noMatchTitle')}
                message={t('list.noMatchText')}
                action={<Button variant="secondary" onClick={clearAll}>{t('list.clearFilters')}</Button>}
              />
            ) : (
              <EmptyState
                icon={SearchX}
                title={mode === 'search' ? t('list.noResultsTitle', { q }) : t('list.emptyShelfTitle')}
                message={mode === 'search' ? t('list.noResultsText') : t('list.emptyShelfText')}
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button as={Link} to="/categories" variant="secondary">{t('common:browseCategories')}</Button>
                    <Button as={Link} to="/">{t('common:backToHome')}</Button>
                  </div>
                }
              />
            )
          ) : (
            <div className={status === 'loading' && items.length ? 'opacity-60 transition-opacity' : undefined} aria-busy={status === 'loading'}>
              <ProductGrid layout="sidebar" products={items} loading={status === 'loading' && !items.length} allowPictureMode />
            </div>
          )}

          {status === 'succeeded' && (
            <InfiniteSentinel
              hasMore={listing.hasMore}
              loading={listing.loadingMore}
              error={listing.loadMoreError}
              onLoadMore={listing.loadMore}
              shown={items.length}
              total={total}
            />
          )}
        </div>
      </div>

      <FilterSheet open={sheetOpen} onClose={() => setSheetOpen(false)} total={total} loading={status === 'loading'}>
        {filtersPanel}
      </FilterSheet>
    </div>
  );
}
