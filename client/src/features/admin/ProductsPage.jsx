import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, ImageOff, Package, Pencil, Plus, Search, Tag, Boxes } from 'lucide-react';
import { get, patch } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { ProductFormModal } from './ProductFormModal.jsx';
import { QuickPriceModal, QuickStockModal } from './QuickVariantModals.jsx';
import { formatAdminStock } from './rupees.js';

export default function ProductsPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const debouncedQ = useDebounce(q, 250);
  const [category, setCategory] = useState(() => searchParams.get('category') || '');
  const [type, setType] = useState(() => searchParams.get('type') || '');
  const [active, setActive] = useState(() => searchParams.get('active') || '');
  const [missingHindi, setMissingHindi] = useState(() => searchParams.get('missingHindi') === 'true');
  const [missingImage, setMissingImage] = useState(() => searchParams.get('missingImage') === 'true');
  const [page, setPage] = useState(1);

  const [categories, setCategories] = useState([]);
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [formTarget, setFormTarget] = useState(null); // null | { mode: 'new' } | { mode: 'edit', product }
  const [priceTarget, setPriceTarget] = useState(null);
  const [stockTarget, setStockTarget] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('products.title') });
  }, [t]);

  useEffect(() => {
    get('/admin/categories')
      .then((d) => setCategories(Array.isArray(d) ? d : d.items || d.categories || []))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = { page, limit: 20 };
      if (debouncedQ.trim()) params.q = debouncedQ.trim();
      if (category) params.category = category;
      if (type) params.type = type;
      if (active) params.active = active;
      if (missingHindi) params.missingHindi = 'true';
      if (missingImage) params.missingImage = 'true';
      const data = await get('/admin/products', { params });
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [page, debouncedQ, category, type, active, missingHindi, missingImage]);

  useEffect(() => {
    load();
  }, [load]);

  const openEdit = async (p) => {
    try {
      const res = await get(`/admin/products/${p.id}`);
      setFormTarget({ mode: 'edit', product: res.product });
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const toggleActive = async (p) => {
    try {
      await patch(`/admin/products/${p.id}/status`, { isActive: !p.isActive });
      toast(t(p.isActive ? 'products.toast.hidden' : 'products.toast.shown'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const clearAll = () => {
    setQ('');
    setCategory('');
    setType('');
    setActive('');
    setMissingHindi(false);
    setMissingImage(false);
    setPage(1);
    setSearchParams({});
  };

  const items = state.data?.items || [];
  const total = state.data?.total ?? 0;
  const totalPages = state.data?.totalPages ?? 1;
  const isHi = i18n.language === 'hi';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('products.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('products.subtitle')}</p>
        </div>
        <Button onClick={() => setFormTarget({ mode: 'new' })}>
          <Plus className="h-5 w-5" aria-hidden="true" />
          {t('products.add')}
        </Button>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              aria-label={t('products.searchPlaceholder')}
              placeholder={t('products.searchPlaceholder')}
              className="min-h-11 w-full rounded-xl border border-ink-200 pl-9 pr-3 text-[15px]"
            />
          </div>
          <select
            aria-label={t('products.allCategories')}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
          >
            <option value="">{t('products.allCategories')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {isHi && c.nameHi ? c.nameHi : c.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label={t('products.allTypes')}
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-2 text-sm"
            >
              <option value="">{t('products.allTypes')}</option>
              <option value="packaged">{t('products.typePackaged')}</option>
              <option value="loose">{t('products.typeLoose')}</option>
            </select>
            <select
              aria-label={t('products.allStatus')}
              value={active}
              onChange={(e) => {
                setActive(e.target.value);
                setPage(1);
              }}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-2 text-sm"
            >
              <option value="">{t('products.allStatus')}</option>
              <option value="true">{t('products.statusActive')}</option>
              <option value="false">{t('products.statusHidden')}</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={missingHindi}
              onClick={() => {
                setMissingHindi((v) => !v);
                setPage(1);
              }}
              className={cn(
                'min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors',
                missingHindi ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100',
              )}
            >
              {t('products.missingHindi')}
            </button>
            <button
              type="button"
              aria-pressed={missingImage}
              onClick={() => {
                setMissingImage((v) => !v);
                setPage(1);
              }}
              className={cn(
                'min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors',
                missingImage ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100',
              )}
            >
              {t('products.missingImage')}
            </button>
          </div>
          {state.data && <span className="text-sm font-semibold text-ink-600">{t('products.countSummary', { count: total })}</span>}
        </div>
      </div>

      {state.status === 'loading' && !state.data && (
        <div role="status" aria-label={t('products.loading')} className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-24 rounded-2xl" />
          ))}
        </div>
      )}

      {state.status === 'error' && (
        <ErrorState message={`${t('products.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}

      {state.data && items.length === 0 && (
        <EmptyState
          icon={Package}
          title={t('products.emptyTitle')}
          message={t('products.emptyMessage')}
          action={
            <Button variant="secondary" onClick={clearAll}>
              {t('products.clearFilters')}
            </Button>
          }
        />
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          {items.map((p) => {
            const hasLoose = p.variants.some((v) => v.kind === 'loose');
            const hasPackaged = p.variants.some((v) => v.kind !== 'loose');
            const thumb = p.images?.[0]?.url;
            return (
              <article key={p.id} className="rounded-2xl border border-ink-100 bg-white p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 gap-3">
                    {thumb ? (
                      <img src={thumb} alt="" className="h-16 w-16 shrink-0 rounded-xl border border-ink-100 object-cover" />
                    ) : (
                      <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-400">
                        <ImageOff className="h-6 w-6" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-extrabold text-ink-900">{p.name}</h2>
                        {p.nameHi && <span className="text-sm font-medium text-ink-600">({p.nameHi})</span>}
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-xs font-bold',
                            p.isActive ? 'bg-brand-100 text-brand-800' : 'bg-ink-100 text-ink-700',
                          )}
                        >
                          {t(p.isActive ? 'products.statusActive' : 'products.statusHidden')}
                        </span>
                        {hasLoose && (
                          <span className="rounded-full bg-saffron-100 px-2.5 py-0.5 text-xs font-bold text-ink-900">
                            {t('products.typeLoose')}
                          </span>
                        )}
                        {hasPackaged && (
                          <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-bold text-ink-700">
                            {t('products.typePackaged')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm text-ink-500">
                        {isHi && p.category?.nameHi ? p.category.nameHi : p.category?.name}
                        {p.brand ? ` · ${p.brand}` : ''}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {p.variants.map((v) => (
                          <span key={v.id} className="rounded-lg border border-ink-200 bg-surface px-2.5 py-1 text-xs font-semibold text-ink-800 tabular">
                            {v.label} · {formatPrice(v.price)}
                            {v.kind === 'loose' ? `/${v.unit}` : ''} · {formatAdminStock(v.stock, v.stockUnit)} ({v.sku})
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 sm:shrink-0">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(p)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      {t('products.actions.edit')}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setPriceTarget(p)}>
                      <Tag className="h-4 w-4" aria-hidden="true" />
                      {t('products.actions.quickPrice')}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setStockTarget(p)}>
                      <Boxes className="h-4 w-4" aria-hidden="true" />
                      {t('products.actions.quickStock')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => toggleActive(p)}>
                      {p.isActive ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      {t(p.isActive ? 'products.actions.hide' : 'products.actions.show')}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>
            {t('products.pagePrev')}
          </Button>
          <span className="text-sm font-semibold text-ink-700">{t('products.pageInfo', { page, totalPages })}</span>
          <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((x) => x + 1)}>
            {t('products.pageNext')}
          </Button>
        </div>
      )}

      <ProductFormModal
        open={Boolean(formTarget)}
        product={formTarget?.product || null}
        categories={categories}
        onClose={() => setFormTarget(null)}
        onSaved={() => load()}
      />
      <QuickPriceModal product={priceTarget} onClose={() => setPriceTarget(null)} onSaved={() => load()} />
      <QuickStockModal product={stockTarget} onClose={() => setStockTarget(null)} onSaved={() => load()} />
    </div>
  );
}
