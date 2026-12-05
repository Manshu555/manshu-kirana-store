import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Lock,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { del, get, patch, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { CategoryIcon } from '../../components/ui/CategoryIcon.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useLocalized } from '../../i18n/localized.js';
import { cn, formatPrice } from '../../utils/format.js';

function alignStepQty(val, minQty, step) {
  const m = Math.max(1, Number(minQty) || 1);
  const s = Math.max(1, Number(step) || 1);
  const raw = Math.max(m, Math.floor(Number(val) || m));
  const offset = raw - m;
  return m + Math.floor(offset / s) * s;
}

/**
 * Wholesale & Bulk Quick-Order Storefront (/wholesale).
 * Displays bulk packaging variants (crates, cartons, bori/bags), permission-gated wholesale + tier pricing,
 * live 5 PM IST batch delivery schedule, and persistent bulk cart summary.
 */
export default function WholesaleCatalogPage() {
  const { t, i18n } = useTranslation('wholesale');
  const l = useLocalized();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);
  const categories = useSelector((s) => s.catalog.categories.items);
  const storeLocation = useSelector((s) => s.location);

  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [accountState, setAccountState] = useState({ allowWholesale: false, account: null });
  const [cart, setCart] = useState({ items: [], notes: '', summary: {} });

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [draftQty, setDraftQty] = useState({});
  const [notesDraft, setNotesDraft] = useState('');
  const [busyId, setBusyId] = useState('');
  const [bannerErr, setBannerErr] = useState('');
  const [addedToast, setAddedToast] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setBannerErr('');
    try {
      const requests = [
        get('/products', { params: { wholesale: 'true', limit: 60 } }),
        get('/wholesale/schedule', {
          params: {
            method: 'home_delivery',
            ...(storeLocation?.pincode ? { pincode: storeLocation.pincode } : {}),
          },
        }).catch(() => null),
      ];
      if (user) {
        requests.push(get('/wholesale/account').catch(() => ({ allowWholesale: false, account: null })));
        requests.push(
          get('/wholesale/cart', {
            params: {
              deliveryMethod: 'home_delivery',
              ...(storeLocation?.pincode ? { pincode: storeLocation.pincode } : {}),
            },
          }).catch(() => ({ items: [], notes: '', summary: {} })),
        );
      }

      const [prodRes, schedRes, accRes, cartRes] = await Promise.all(requests);
      setProducts(prodRes?.items || []);
      setSchedule(schedRes);
      if (user) {
        setAccountState(accRes || { allowWholesale: false, account: null });
        const c = cartRes || { items: [], notes: '', summary: {} };
        setCart(c);
        setNotesDraft(c.notes || '');
      } else {
        setAccountState({ allowWholesale: false, account: null });
        setCart({ items: [], notes: '', summary: {} });
      }
    } catch (err) {
      setBannerErr(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [errorText, storeLocation?.pincode, user]);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('catalog.pageTitle') });
    loadAll();
  }, [loadAll, t]);

  const rows = useMemo(() => {
    const out = [];
    for (const p of products) {
      const catId = p.category?.id || p.category?._id || p.category || '';
      const catName = p.category ? l(p.category) : '';
      for (const v of p.variants || []) {
        if (!v.wholesaleEnabled) continue;
        out.push({ product: p, variant: v, catId: String(catId), catName });
      }
    }
    return out;
  }, [l, products]);

  const brands = useMemo(() => {
    const set = new Set();
    for (const r of rows) {
      if (r.product.brand?.trim()) set.add(r.product.brand.trim());
    }
    return ['all', ...Array.from(set).sort()];
  }, [rows]);

  const catOptions = useMemo(() => {
    const used = new Set(rows.map((r) => r.catId).filter(Boolean));
    return categories.filter((c) => used.has(String(c.id || c._id)));
  }, [categories, rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ product, variant, catId }) => {
      if (selectedCat !== 'all' && catId !== selectedCat) return false;
      if (selectedBrand !== 'all' && (product.brand || '').trim() !== selectedBrand) return false;
      if (!q) return true;
      return (
        (product.name || '').toLowerCase().includes(q) ||
        (product.nameHi || '').toLowerCase().includes(q) ||
        (product.brand || '').toLowerCase().includes(q) ||
        (variant.sku || '').toLowerCase().includes(q) ||
        (variant.sellingUnit || '').toLowerCase().includes(q) ||
        (variant.label || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, selectedBrand, selectedCat]);

  const getDraft = (v) => draftQty[v.id] ?? (v.minimumOrderQuantity || 1);

  const stepDraft = (v, delta) => {
    const min = v.minimumOrderQuantity || 1;
    const step = v.quantityIncrement || 1;
    const cur = getDraft(v);
    const next = Math.max(min, cur + delta * step);
    setDraftQty((d) => ({ ...d, [v.id]: alignStepQty(next, min, step) }));
  };

  const handleAddToBulkCart = async (variant) => {
    if (!user) {
      navigate('/login', { state: { from: { pathname: '/wholesale' } } });
      return;
    }
    setBannerErr('');
    setBusyId(variant.id);
    try {
      const qty = alignStepQty(getDraft(variant), variant.minimumOrderQuantity, variant.quantityIncrement);
      const res = await post('/wholesale/cart/items', { variantId: variant.id, qty });
      setCart(res);
      setAddedToast(t('catalog.addedMsg', { label: variant.sellingUnit || variant.label, qty }));
      setTimeout(() => setAddedToast(''), 2500);
    } catch (err) {
      setBannerErr(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const handleUpdateCartQty = async (item, nextQty) => {
    setBannerErr('');
    setBusyId(`cart-${item.variantId}`);
    try {
      let res;
      if (nextQty <= 0) {
        res = await del(`/wholesale/cart/items/${item.variantId}`);
      } else {
        res = await patch(`/wholesale/cart/items/${item.variantId}`, { qty: nextQty });
      }
      setCart(res);
    } catch (err) {
      setBannerErr(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const handleSaveNotes = async () => {
    if (!user) return;
    try {
      const res = await patch('/wholesale/cart/notes', { notes: notesDraft });
      setCart(res);
    } catch (err) {
      setBannerErr(errorText(err));
    }
  };

  const handleClearCart = async () => {
    setBusyId('clear');
    try {
      const res = await del('/wholesale/cart');
      setCart(res);
      setNotesDraft('');
    } catch (err) {
      setBannerErr(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const cartSummary = cart?.summary || {};
  const cartItems = cart?.items || [];
  const totalPacks = cartItems.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);
  const accStatus = accountState?.account?.status || 'none';
  const allowWholesale = Boolean(accountState?.allowWholesale);

  const CartPanelContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-ink-100 pb-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-5 w-5 text-brand-700" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-ink-900">{t('cart.title')}</h2>
        </div>
        {cartItems.length > 0 && (
          <button
            type="button"
            onClick={handleClearCart}
            disabled={busyId === 'clear'}
            className="text-xs font-semibold text-red-700 hover:underline"
          >
            {t('cart.clear')}
          </button>
        )}
      </div>

      {!user ? (
        <div className="my-6 rounded-2xl bg-surface p-4 text-center">
          <p className="text-sm font-medium text-ink-700">{t('cart.signInPrompt')}</p>
          <Button as={Link} to="/login" size="md" className="mt-3 w-full">
            {t('nav:login')}
          </Button>
        </div>
      ) : !cartItems.length ? (
        <div className="my-8 text-center">
          <Package className="mx-auto h-10 w-10 text-ink-300" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-ink-700">{t('cart.empty')}</p>
          <p className="mt-1 text-xs text-ink-500">{t('cart.emptyHint')}</p>
        </div>
      ) : (
        <>
          <ul className="my-3 max-h-[38vh] space-y-2.5 overflow-y-auto pr-1">
            {cartItems.map((it) => {
              const min = it.minimumOrderQuantity || 1;
              const step = it.quantityIncrement || 1;
              return (
                <li key={it.variantId} className="rounded-xl border border-ink-100 bg-surface p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-ink-900 truncate">{l(it)}</p>
                      <p className="text-xs text-ink-600">
                        {it.sellingUnit || it.label} · {formatPrice(it.price)}
                        {it.priceMode === 'wholesale_tier' && (
                          <span className="ml-1.5 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-800">
                            {t('catalog.tierApplied', { minQty: it.tierMinQty })}
                          </span>
                        )}
                      </p>
                      {it.crateDepositTotal > 0 && (
                        <p className="text-[11px] font-medium text-ink-600">
                          {t('cart.crateDepositLine', { amount: formatPrice(it.crateDepositTotal) })}
                        </p>
                      )}
                    </div>
                    <strong className="shrink-0 font-extrabold text-ink-900 tabular">{formatPrice(it.lineTotal)}</strong>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-ink-200 bg-white">
                      <button
                        type="button"
                        aria-label={t('common:decrease')}
                        disabled={busyId === `cart-${it.variantId}`}
                        onClick={() => handleUpdateCartQty(it, it.qty - step < min ? 0 : it.qty - step)}
                        className="grid h-9 w-9 place-items-center text-ink-700 hover:bg-ink-50"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="min-w-10 px-2 text-center font-bold tabular">{it.qty}</span>
                      <button
                        type="button"
                        aria-label={t('common:increase')}
                        disabled={busyId === `cart-${it.variantId}`}
                        onClick={() => handleUpdateCartQty(it, it.qty + step)}
                        className="grid h-9 w-9 place-items-center text-ink-700 hover:bg-ink-50"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUpdateCartQty(it, 0)}
                      aria-label={t('common:remove')}
                      className="grid h-9 w-9 place-items-center rounded-lg text-ink-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <label className="mt-2 block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('cart.notesLabel')}</span>
            <textarea
              rows={2}
              maxLength={400}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onBlur={handleSaveNotes}
              placeholder={t('cart.notesPlaceholder')}
              className="w-full rounded-xl border border-ink-200 p-2.5 text-xs"
            />
          </label>

          <dl className="mt-3 space-y-1.5 border-t border-ink-100 pt-3 text-sm">
            <div className="flex justify-between text-ink-600">
              <dt>{t('cart.totalPacks')}</dt>
              <dd className="font-semibold text-ink-900 tabular">{totalPacks}</dd>
            </div>
            <div className="flex justify-between text-ink-600">
              <dt>{t('cart.itemsSubtotal')}</dt>
              <dd className="font-semibold text-ink-900 tabular">{formatPrice(cartSummary.itemsTotal)}</dd>
            </div>
            {cartSummary.crateDepositTotal > 0 && (
              <div className="flex justify-between text-ink-600">
                <dt>{t('cart.crateDepositTotal')}</dt>
                <dd className="font-semibold text-ink-900 tabular">{formatPrice(cartSummary.crateDepositTotal)}</dd>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-ink-900">
              <dt>{t('cart.estimatedTotal')}</dt>
              <dd className="tabular">{formatPrice(cartSummary.grandTotal)}</dd>
            </div>
          </dl>

          {schedule?.batch && (
            <p className="mt-2.5 rounded-xl bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-900">
              {t('schedule.batchEstimate', {
                date: schedule.batch.date,
                label: schedule.batch.label,
              })}
            </p>
          )}

          <Button as={Link} to="/wholesale/checkout" size="lg" className="mt-4 w-full">
            {t('cart.proceedCheckout')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="container-page py-6 sm:py-8 pb-24 lg:pb-10">
      {/* Top Wholesale Hero Banner */}
      <section className="rounded-3xl border border-brand-200 bg-gradient-to-br from-brand-50 via-white to-saffron-50/40 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-700 px-3 py-1 text-xs font-bold text-white">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('catalog.badge')}
            </span>
            <h1 className="mt-2.5 text-2xl font-extrabold text-ink-900 sm:text-3xl">{t('catalog.heading')}</h1>
            <p className="mt-1 text-sm text-ink-700 sm:text-base">{t('catalog.subheading')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {schedule?.batch && (
              <div className="rounded-2xl border border-ink-200 bg-white px-4 py-2.5 text-xs shadow-xs">
                <p className="flex items-center gap-1.5 font-bold text-ink-900">
                  <CalendarClock className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  {t('schedule.title', { cutoff: schedule.batch.cutoffTime })}
                </p>
                <p className="mt-0.5 text-ink-600">
                  {schedule.batch.placedAfterCutoff
                    ? t('schedule.afterCutoff', { date: schedule.batch.date })
                    : t('schedule.beforeCutoff', { date: schedule.batch.date })}
                </p>
              </div>
            )}
            <Button as={Link} to="/wholesale/account" variant="secondary" size="md">
              {user ? t('account.manageBtn') : t('account.applyBtn')}
            </Button>
          </div>
        </div>

        {/* Account Permission Status Strip */}
        {!user ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-200 bg-white/90 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 text-ink-700">
              <Lock className="h-4 w-4 text-brand-700" aria-hidden="true" />
              {t('catalog.guestPricingNotice')}
            </span>
            <Link to="/login" className="font-bold text-brand-700 hover:underline">
              {t('catalog.loginToOrder')}
            </Link>
          </div>
        ) : !allowWholesale ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-saffron-300 bg-saffron-50 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 font-medium text-ink-900">
              <Lock className="h-4 w-4 shrink-0 text-ink-800" aria-hidden="true" />
              {accStatus === 'pending'
                ? t('catalog.pendingApprovalNotice')
                : t('catalog.applyToUnlockNotice')}
            </span>
            <Link to="/wholesale/account" className="font-bold text-brand-800 underline">
              {t('account.checkStatus')}
            </Link>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-brand-200 bg-white px-4 py-2.5 text-sm font-semibold text-brand-900">
            <CheckCircle2 className="h-4 w-4 text-brand-700" aria-hidden="true" />
            {t('catalog.approvedBusinessBanner', {
              business: accountState.account?.businessName || user.name,
            })}
          </div>
        )}
      </section>

      {bannerErr && (
        <p role="alert" className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {bannerErr}
        </p>
      )}
      {addedToast && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
          {addedToast}
        </p>
      )}

      {/* Search & Filters */}
      <div className="mt-6 flex flex-col gap-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('catalog.searchPlaceholder')}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white pl-10 pr-4 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('catalog.categoryFilter')}>
          <button
            type="button"
            onClick={() => setSelectedCat('all')}
            className={cn(
              'min-h-10 rounded-full px-3.5 text-xs font-bold transition',
              selectedCat === 'all' ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-50',
            )}
          >
            {t('common:all')}
          </button>
          {catOptions.map((c) => {
            const cid = String(c.id || c._id);
            return (
              <button
                key={cid}
                type="button"
                onClick={() => setSelectedCat(cid)}
                className={cn(
                  'min-h-10 rounded-full px-3.5 text-xs font-bold transition',
                  selectedCat === cid ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-50',
                )}
              >
                {l(c)}
              </button>
            );
          })}
        </div>

        {brands.length > 2 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('catalog.brandFilter')}>
            <span className="mr-1 text-xs font-semibold text-ink-500">{t('catalog.brandLabel')}:</span>
            {brands.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setSelectedBrand(b)}
                className={cn(
                  'min-h-9 rounded-lg px-2.5 text-xs font-semibold transition',
                  selectedBrand === b ? 'bg-ink-900 text-white' : 'bg-ink-100 text-ink-700 hover:bg-ink-200',
                )}
              >
                {b === 'all' ? t('common:all') : b}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main 2-column Grid: Quick-Order Bulk List + Sticky Bulk Cart */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
        <div className="space-y-3">
          {loading ? (
            Array.from({ length: 4 }).map((_, idx) => <Skeleton key={idx} className="h-32 rounded-2xl" />)
          ) : !filteredRows.length ? (
            <div className="rounded-2xl border border-ink-100 bg-white p-10 text-center">
              <Package className="mx-auto h-10 w-10 text-ink-300" aria-hidden="true" />
              <p className="mt-2 font-bold text-ink-900">{t('catalog.emptyTitle')}</p>
              <p className="mt-1 text-sm text-ink-600">{t('catalog.emptyHint')}</p>
            </div>
          ) : (
            filteredRows.map(({ product, variant, catName }) => {
              const outOfStock = (variant.stock || 0) <= 0;
              const minQty = variant.minimumOrderQuantity || 1;
              const inc = variant.quantityIncrement || 1;
              const qty = getDraft(variant);
              const imgUrl = product.images?.[0]?.url;

              // Determine active wholesale tier preview if authorized
              let previewPrice = variant.price;
              if (allowWholesale) {
                let best = variant.wholesalePrice ?? variant.price;
                for (const tier of variant.bulkPricingTiers || []) {
                  if (qty >= tier.minQty && tier.pricePaise < best) best = tier.pricePaise;
                }
                previewPrice = best;
              }

              return (
                <article
                  key={variant.id}
                  className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)] transition hover:border-brand-200"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface">
                        {imgUrl ? (
                          <img src={imgUrl} alt="" className="h-full w-full object-contain p-1" />
                        ) : (
                          <CategoryIcon name={product.category?.icon} className="h-7 w-7 text-brand-700" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {product.brand && (
                            <span className="rounded bg-ink-100 px-1.5 py-0.5 font-bold text-ink-700">{product.brand}</span>
                          )}
                          <span className="font-semibold text-brand-800">{catName}</span>
                          <span className="font-mono text-ink-400">{variant.sku}</span>
                        </div>
                        <Link
                          to={`/product/${product.slug}`}
                          className="mt-0.5 block text-base font-extrabold text-ink-900 hover:text-brand-700"
                        >
                          {l(product)}
                        </Link>
                        <p className="mt-0.5 text-sm font-semibold text-ink-700">
                          {variant.sellingUnit || variant.label}
                          {variant.unitsPerPack > 1 && ` · ${t('catalog.unitsPerPack', { count: variant.unitsPerPack })}`}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-lg bg-surface px-2 py-0.5 font-semibold text-ink-700">
                            {t('catalog.moqIncrement', { min: minQty, step: inc })}
                          </span>
                          <span
                            className={cn(
                              'rounded-lg px-2 py-0.5 font-bold',
                              outOfStock ? 'bg-red-50 text-red-700' : 'bg-brand-50 text-brand-800',
                            )}
                          >
                            {outOfStock ? t('catalog.outOfStock') : t('catalog.inStock', { count: variant.stock })}
                          </span>
                          {variant.returnablePackagingEnabled && variant.crateDeposit > 0 && (
                            <span className="rounded-lg bg-saffron-50 px-2 py-0.5 font-semibold text-ink-900">
                              {t('catalog.crateDepositBadge', { amount: formatPrice(variant.crateDeposit) })}
                            </span>
                          )}
                        </div>

                        {allowWholesale && variant.bulkPricingTiers?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {variant.bulkPricingTiers.map((tier) => (
                              <span
                                key={tier.minQty}
                                className={cn(
                                  'rounded-md border px-2 py-0.5 text-[11px] font-bold tabular',
                                  qty >= tier.minQty
                                    ? 'border-brand-600 bg-brand-50 text-brand-900'
                                    : 'border-ink-200 bg-white text-ink-700',
                                )}
                              >
                                {tier.minQty}+ → {formatPrice(tier.pricePaise)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Price & Stepper */}
                    <div className="flex flex-row items-center justify-between gap-3 border-t border-ink-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0 shrink-0">
                      <div className="text-left sm:text-right">
                        <div className="flex items-baseline gap-2 sm:justify-end">
                          <span className="text-lg font-extrabold text-ink-900 tabular">{formatPrice(previewPrice)}</span>
                          {allowWholesale && previewPrice < variant.price && (
                            <span className="text-xs text-ink-400 line-through tabular">{formatPrice(variant.price)}</span>
                          )}
                        </div>
                        {!allowWholesale && (
                          <p className="text-[11px] font-semibold text-ink-500">{t('catalog.retailRateShown')}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center rounded-xl border border-ink-200 bg-white">
                          <button
                            type="button"
                            aria-label={t('common:decrease')}
                            disabled={outOfStock || qty <= minQty}
                            onClick={() => stepDraft(variant, -1)}
                            className="grid h-11 w-10 place-items-center text-ink-700 disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <input
                            type="number"
                            aria-label={t('catalog.quantityInputAria', { name: l(product) })}
                            min={minQty}
                            step={inc}
                            disabled={outOfStock}
                            value={qty}
                            onChange={(e) =>
                              setDraftQty((d) => ({ ...d, [variant.id]: Math.max(minQty, Number(e.target.value) || minQty) }))
                            }
                            className="h-11 w-14 border-x border-ink-100 text-center text-sm font-bold tabular"
                          />
                          <button
                            type="button"
                            aria-label={t('common:increase')}
                            disabled={outOfStock}
                            onClick={() => stepDraft(variant, 1)}
                            className="grid h-11 w-10 place-items-center text-ink-700 disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        <Button
                          size="md"
                          disabled={outOfStock}
                          loading={busyId === variant.id}
                          onClick={() => handleAddToBulkCart(variant)}
                        >
                          {t('catalog.addBtn')}
                        </Button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Desktop Sticky Bulk Cart */}
        <aside className="hidden lg:sticky lg:top-24 lg:block rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
          {CartPanelContent}
        </aside>
      </div>

      {/* Mobile Floating Bulk Cart Bar */}
      {user && totalPacks > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-30 border-t border-brand-200 bg-brand-700 px-4 py-2.5 text-white shadow-lg lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-white/90">{t('cart.mobileSummary', { count: totalPacks })}</p>
              <p className="text-base font-extrabold tabular">{formatPrice(cartSummary.grandTotal)}</p>
            </div>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setMobileCartOpen(true)}
              className="bg-white text-brand-800 hover:bg-brand-50"
            >
              {t('cart.openBtn')}
            </Button>
          </div>
        </div>
      )}

      <Modal open={mobileCartOpen} onClose={() => setMobileCartOpen(false)} title={t('cart.title')}>
        {CartPanelContent}
      </Modal>
    </div>
  );
}
