import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Boxes, CheckCircle2, Search, ShieldCheck } from 'lucide-react';
import { get, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { formatAdminStock } from './rupees.js';

function AdjustInventoryModal({ target, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();

  const [mode, setMode] = useState('delta');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('restock');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    setMode('delta');
    setAmount('');
    setReason('restock');
    setNote('');
  }, [target?.variantId]);

  if (!target) return null;
  const isLoose = target.kind === 'loose';
  const reasons = isLoose
    ? ['restock', 'admin_adjustment', 'damage_or_expiry', 'correction', 'weighing_variance']
    : ['restock', 'admin_adjustment', 'damage_or_expiry', 'correction'];

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const body = { variantId: target.variantId, note: note.trim() };
    if (mode === 'out') {
      body.reason = 'mark_out_of_stock';
    } else {
      body.reason = reason;
      const raw = amount.trim();
      const val = isLoose ? raw : Number(raw);
      if (!raw || (!isLoose && (!Number.isSafeInteger(val) || (mode === 'delta' && val === 0)))) {
        setErr(t('errors:QTY_NOT_INTEGER'));
        return;
      }
      if (mode === 'delta') body.delta = val;
      else body.setTo = val;
    }

    setSaving(true);
    try {
      await post('/admin/inventory/adjust', body);
      toast(t('products.toast.stockSaved'));
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(target)} onClose={onClose} title={t('inventory.modalTitle', { name: target.productName })}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm font-semibold text-ink-700">
          {target.variantLabel} ({target.sku})
        </p>
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
          {t('products.quickStock.current', { stock: formatAdminStock(target.stock, target.stockUnit) })}
        </p>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.modeLabel')}</span>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
          >
            <option value="delta">{t('products.quickStock.modeDelta')}</option>
            <option value="set">{t('products.quickStock.modeSet')}</option>
            <option value="out">{t('products.quickStock.modeOut')}</option>
          </select>
        </label>

        {mode !== 'out' && (
          <>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">
                {isLoose ? t('products.quickStock.amount') : t('products.quickStock.amountPacks')}
              </span>
              <input
                type="text"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={isLoose ? '2.5 kg' : '10'}
                required
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.reason')}</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
              >
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {t(`products.quickStock.reasons.${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.note')}</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('products.quickStock.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function InventoryPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();

  const [tab, setTab] = useState('lowStock');
  const [includeOut, setIncludeOut] = useState(true);
  const [lowState, setLowState] = useState({ status: 'loading', items: [], error: null });

  const [searchQ, setSearchQ] = useState('');
  const debouncedSearch = useDebounce(searchQ, 250);
  const [searchState, setSearchState] = useState({ status: 'ready', items: [] });

  const [skuFilter, setSkuFilter] = useState('');
  const debouncedSku = useDebounce(skuFilter, 250);
  const [reasonFilter, setReasonFilter] = useState('');
  const [movPage, setMovPage] = useState(1);
  const [movState, setMovState] = useState({ status: 'loading', data: null, error: null });

  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState(null);
  const [adjustTarget, setAdjustTarget] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('inventory.title') });
  }, [t]);

  const loadLowStock = useCallback(async () => {
    setLowState((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const res = await get('/admin/inventory/low-stock', { params: { includeOutOfStock: String(includeOut) } });
      setLowState({ status: 'ready', items: res.items || [], error: null });
    } catch (err) {
      setLowState({ status: 'error', items: [], error: err });
    }
  }, [includeOut]);

  const loadMovements = useCallback(async () => {
    setMovState((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const params = { page: movPage, limit: 30 };
      if (debouncedSku.trim()) params.sku = debouncedSku.trim();
      if (reasonFilter) params.reason = reasonFilter;
      const data = await get('/admin/inventory/movements', { params });
      setMovState({ status: 'ready', data, error: null });
    } catch (err) {
      setMovState({ status: 'error', data: null, error: err });
    }
  }, [movPage, debouncedSku, reasonFilter]);

  useEffect(() => {
    if (tab === 'lowStock') loadLowStock();
  }, [tab, loadLowStock]);

  useEffect(() => {
    if (tab === 'movements') loadMovements();
  }, [tab, loadMovements]);

  useEffect(() => {
    if (tab !== 'adjust') return;
    let active = true;
    get('/admin/products', { params: { q: debouncedSearch.trim() || undefined, limit: 20 } })
      .then((d) => active && setSearchState({ status: 'ready', items: d.items || [] }))
      .catch(() => active && setSearchState({ status: 'ready', items: [] }));
    return () => {
      active = false;
    };
  }, [tab, debouncedSearch]);

  const runVerify = async () => {
    setVerifying(true);
    try {
      const res = await get('/admin/inventory/verify');
      setVerifyReport(res);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setVerifying(false);
    }
  };

  const refreshActive = () => {
    if (tab === 'lowStock') loadLowStock();
    else if (tab === 'movements') loadMovements();
    else {
      get('/admin/products', { params: { q: debouncedSearch.trim() || undefined, limit: 20 } })
        .then((d) => setSearchState({ status: 'ready', items: d.items || [] }))
        .catch(() => {});
    }
  };

  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('inventory.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('inventory.subtitle')}</p>
        </div>
        <Button variant="secondary" loading={verifying} onClick={runVerify}>
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          {verifying ? t('inventory.verifying') : t('inventory.verify')}
        </Button>
      </div>

      {verifyReport && (
        <div
          role="status"
          className={cn(
            'flex items-center gap-3 rounded-2xl border p-4 text-sm font-semibold',
            verifyReport.ok ? 'border-brand-200 bg-brand-50 text-brand-900' : 'border-red-200 bg-red-50 text-red-900',
          )}
        >
          {verifyReport.ok ? (
            <>
              <CheckCircle2 className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
              <span>{t('inventory.verifyOk', { count: verifyReport.checked })}</span>
            </>
          ) : (
            <>
              <AlertCircle className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
              <span>{t('inventory.verifyProblems', { count: verifyReport.problems?.length || 0 })}</span>
            </>
          )}
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-ink-200 pb-3">
        {['lowStock', 'adjust', 'movements'].map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              'min-h-11 rounded-xl px-4 text-sm font-bold transition-colors',
              tab === k ? 'bg-brand-700 text-white' : 'bg-white text-ink-700 hover:bg-ink-100',
            )}
          >
            {t(`inventory.tabs.${k}`)}
          </button>
        ))}
      </div>

      {/* Tab 1: Low stock */}
      {tab === 'lowStock' && (
        <div className="space-y-4">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-800">
            <input
              type="checkbox"
              checked={includeOut}
              onChange={(e) => setIncludeOut(e.target.checked)}
              className="h-5 w-5 accent-brand-700"
            />
            {t('inventory.includeOutOfStock')}
          </label>

          {lowState.status === 'loading' && <Skeleton className="h-32 rounded-2xl" />}
          {lowState.status === 'error' && (
            <ErrorState message={`${t('inventory.loadFailed')} ${errorText(lowState.error)}`} onRetry={loadLowStock} />
          )}
          {lowState.status === 'ready' && lowState.items.length === 0 && (
            <EmptyState icon={Boxes} title={t('inventory.noLowStockTitle')} message={t('inventory.noLowStockMessage')} />
          )}
          {lowState.items.length > 0 && (
            <div className="space-y-2.5">
              {lowState.items.map((item) => (
                <div
                  key={item.variantId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-extrabold text-ink-900">{item.productName}</h2>
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-xs font-bold',
                          item.status === 'out_of_stock' ? 'bg-red-100 text-red-800' : 'bg-saffron-100 text-ink-900',
                        )}
                      >
                        {t(item.status === 'out_of_stock' ? 'inventory.outOfStockBadge' : 'inventory.lowStockBadge')}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink-600 tabular">
                      {item.variantLabel} · {item.sku} ·{' '}
                      <strong>{t('inventory.stockNow', { stock: formatAdminStock(item.stock, item.stockUnit) })}</strong> ·{' '}
                      {t('inventory.threshold', { threshold: formatAdminStock(item.threshold, item.stockUnit) })}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setAdjustTarget({
                        variantId: item.variantId,
                        productName: item.productName,
                        variantLabel: item.variantLabel,
                        sku: item.sku,
                        kind: item.kind,
                        stock: item.stock,
                        stockUnit: item.stockUnit,
                      })
                    }
                  >
                    {t('inventory.adjustBtn')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Quick search & adjust */}
      {tab === 'adjust' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={t('inventory.searchProductPlaceholder')}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white pl-9 pr-3 text-[15px]"
            />
          </div>
          <div className="space-y-2.5">
            {searchState.items.map((p) =>
              p.variants.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4"
                >
                  <div>
                    <h2 className="font-extrabold text-ink-900">
                      {p.name} — {v.label}
                    </h2>
                    <p className="mt-0.5 text-sm text-ink-600 tabular">
                      {v.sku} · {t('inventory.stockNow', { stock: formatAdminStock(v.stock, v.stockUnit) })}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setAdjustTarget({
                        variantId: v.id,
                        productName: p.name,
                        variantLabel: v.label,
                        sku: v.sku,
                        kind: v.kind,
                        stock: v.stock,
                        stockUnit: v.stockUnit,
                      })
                    }
                  >
                    {t('inventory.adjustBtn')}
                  </Button>
                </div>
              )),
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Movement history */}
      {tab === 'movements' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={skuFilter}
              onChange={(e) => {
                setSkuFilter(e.target.value);
                setMovPage(1);
              }}
              placeholder={t('inventory.skuFilter')}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
            />
            <select
              value={reasonFilter}
              onChange={(e) => {
                setReasonFilter(e.target.value);
                setMovPage(1);
              }}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
            >
              <option value="">{t('inventory.allReasons')}</option>
              {[
                'initial',
                'restock',
                'order_placed',
                'order_cancelled',
                'payment_failed',
                'payment_expired',
                'admin_adjustment',
                'mark_out_of_stock',
                'csv_import',
                'damage_or_expiry',
                'correction',
                'weighing_variance',
              ].map((r) => (
                <option key={r} value={r}>
                  {t(`inventory.reasons.${r}`)}
                </option>
              ))}
            </select>
          </div>

          {movState.status === 'loading' && <Skeleton className="h-32 rounded-2xl" />}
          {movState.status === 'error' && (
            <ErrorState message={`${t('inventory.loadFailed')} ${errorText(movState.error)}`} onRetry={loadMovements} />
          )}
          {movState.status === 'ready' && movState.data?.items?.length === 0 && (
            <EmptyState icon={Boxes} title={t('inventory.noMovementsTitle')} message={t('inventory.noMovementsMessage')} />
          )}
          {movState.data?.items?.length > 0 && (
            <div className="space-y-2.5">
              {movState.data.items.map((m) => (
                <div key={m.id} className="rounded-2xl border border-ink-100 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-ink-900">
                      {m.productName} {m.variantLabel ? `· ${m.variantLabel}` : ''} ({m.sku})
                    </span>
                    <span className="text-xs font-semibold text-ink-500">{dateFmt.format(new Date(m.createdAt))}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-sm tabular">
                    <span className={cn('font-bold', m.delta >= 0 ? 'text-brand-700' : 'text-red-700')}>
                      {m.delta >= 0 ? '+' : '−'}
                      {formatAdminStock(Math.abs(m.delta), m.stockUnit)}
                    </span>
                    <span className="text-ink-700">
                      {t('inventory.movementDelta', {
                        prev: formatAdminStock(m.previousStock, m.stockUnit),
                        next: formatAdminStock(m.newStock, m.stockUnit),
                      })}
                    </span>
                    <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                      {t(`inventory.reasons.${m.reason}`)}
                    </span>
                  </div>
                  {m.note && <p className="mt-1 text-xs text-ink-600">{m.note}</p>}
                </div>
              ))}
              {movState.data.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <Button variant="secondary" size="sm" disabled={movPage <= 1} onClick={() => setMovPage((p) => p - 1)}>
                    {t('products.pagePrev')}
                  </Button>
                  <span className="text-sm font-semibold text-ink-700">
                    {t('products.pageInfo', { page: movPage, totalPages: movState.data.totalPages })}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={movPage >= movState.data.totalPages}
                    onClick={() => setMovPage((p) => p + 1)}
                  >
                    {t('products.pageNext')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <AdjustInventoryModal target={adjustTarget} onClose={() => setAdjustTarget(null)} onSaved={refreshActive} />
    </div>
  );
}
