import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, PackageCheck, Printer } from 'lucide-react';
import { get, patch } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';

export default function PackingPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [orderType, setOrderType] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState('');
  const [batchDate, setBatchDate] = useState('');
  const [checkedByOrder, setCheckedByOrder] = useState({});
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('packing.title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = {};
      if (orderType) params.orderType = orderType;
      if (deliveryMethod) params.deliveryMethod = deliveryMethod;
      if (batchDate) params.date = batchDate;
      const data = await get('/admin/packing-queue', { params });
      const initial = {};
      for (const g of data.groups || []) {
        for (const o of g.orders || []) {
          initial[o.id] = new Set((o.packing?.packedItems || []).map((pi) => pi.variantId));
        }
      }
      setCheckedByOrder(initial);
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [orderType, deliveryMethod, batchDate]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleItem = (orderId, variantId) => {
    setCheckedByOrder((prev) => {
      const next = new Set(prev[orderId] || []);
      if (next.has(variantId)) next.delete(variantId);
      else next.add(variantId);
      return { ...prev, [orderId]: next };
    });
  };

  const savePacking = async (order, markPacked) => {
    setBusyId(order.id);
    try {
      const checked = checkedByOrder[order.id] || new Set();
      const packedItems = order.items
        .filter((it) => checked.has(it.variantId))
        .map((it) => ({ variantId: it.variantId, qty: it.qty }));
      await patch(`/admin/orders/${order.orderId}/packing`, { packedItems, markPacked });
      toast(markPacked ? t('packing.toastPacked', { orderId: order.orderId }) : t('packing.toastSaved'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const printSlip = (order) => {
    const win = window.open('', '_blank', 'width=760,height=900');
    if (!win) return;
    const isHiCust = order.customerLanguage === 'hi';
    const doc = win.document;
    doc.title = t('packing.slipTitle', { orderId: order.orderId });
    const rows = order.items
      .map(
        (it) =>
          `<tr><td style="padding:8px;border-bottom:1px solid #ddd">${it.name}${it.nameHi ? `<br/><small>${it.nameHi}</small>` : ''}</td><td style="padding:8px;border-bottom:1px solid #ddd;font-size:18px;font-weight:700">${isHiCust ? it.qtyLabelHi : it.qtyLabel}</td></tr>`,
      )
      .join('');
    doc.body.innerHTML = `
      <div style="font-family:sans-serif;padding:24px;max-width:700px;margin:auto">
        <h1 style="margin:0 0 8px">${t('packing.slipTitle', { orderId: order.orderId })}</h1>
        <p><strong>${order.customer.name}</strong> · ${order.customer.phone}</p>
        ${order.shippingAddress ? `<p>${order.shippingAddress.line1}, ${order.shippingAddress.city} - ${order.shippingAddress.pincode}</p>` : ''}
        <p>${order.deliverySlot?.date} · ${order.deliverySlot?.label}</p>
        <p style="font-size:16px;font-weight:700">${
          order.payment.codAmount > 0
            ? t('packing.codCollect', { amount: formatPrice(order.payment.codAmount) })
            : t('packing.paidOnline')
        }</p>
        <table style="width:100%;border-collapse:collapse;margin-top:16px">${rows}</table>
      </div>
    `;
    win.focus();
    win.print();
  };

  const data = state.data;
  const isHi = i18n.language === 'hi';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">{t('packing.title')}</h1>
        <p className="mt-1 text-[15px] text-ink-500">{t('packing.subtitle')}</p>
        <p className="mt-1 text-xs font-semibold text-ink-600">{t('packing.exactWeightNote')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink-100 bg-white p-4">
        <select
          aria-label={t('orders.filters.orderType')}
          value={orderType}
          onChange={(e) => setOrderType(e.target.value)}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">{t('orders.filters.allTypes')}</option>
          <option value="retail">{t('wholesale.modes.retail')}</option>
          <option value="wholesale">{t('wholesale.modes.wholesale')}</option>
        </select>
        <select
          aria-label={t('orders.filters.deliveryMethod')}
          value={deliveryMethod}
          onChange={(e) => setDeliveryMethod(e.target.value)}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">{t('orders.filters.allMethods')}</option>
          <option value="home_delivery">{t('orders.detail.methodDelivery')}</option>
          <option value="store_pickup">{t('orders.detail.methodPickup')}</option>
        </select>
        <input
          type="date"
          aria-label={t('orders.filters.date')}
          value={batchDate}
          onChange={(e) => setBatchDate(e.target.value)}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm"
        />
      </div>

      {state.status === 'loading' && !data && <Skeleton className="h-36 rounded-2xl" />}
      {state.status === 'error' && (
        <ErrorState message={`${t('packing.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}
      {data && data.totalOrders === 0 && (
        <EmptyState icon={PackageCheck} title={t('packing.emptyTitle')} message={t('packing.emptyMessage')} />
      )}

      {data && data.totalOrders > 0 && (
        <>
          <section className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4">
            <h2 className="text-lg font-extrabold text-ink-900">{t('packing.pickListTitle')}</h2>
            <p className="text-sm text-ink-600">{t('packing.pickListSubtitle', { count: data.totalOrders })}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.pickList.map((entry) => (
                <div key={entry.sku} className="rounded-xl border border-brand-200 bg-white p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold text-ink-900">{isHi && entry.nameHi ? entry.nameHi : entry.name}</span>
                    <span className="text-lg font-extrabold text-brand-700 tabular">
                      {isHi ? entry.totalLabelHi : entry.totalLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-600">
                    {entry.orders.map((x) => `${x.orderId}: ${x.qtyLabel}`).join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {data.groups.map((g) => (
            <section key={g.key} className="space-y-3">
              <h2 className="text-lg font-bold text-ink-900">
                {g.date} · {g.label}
              </h2>
              {g.orders.map((o) => {
                const checked = checkedByOrder[o.id] || new Set();
                const allChecked = o.items.every((it) => checked.has(it.variantId));
                return (
                  <article key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-ink-900 tabular">
                            {o.orderId} · {o.customer.name} ({o.customer.phone})
                          </h3>
                          {o.orderType === 'wholesale' && (
                            <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-extrabold text-brand-900">
                              {t('wholesale.badge')}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-ink-700">
                          {o.payment.codAmount > 0
                            ? t('packing.codCollect', { amount: formatPrice(o.payment.codAmount) })
                            : t('packing.paidOnline')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" onClick={() => printSlip(o)}>
                          <Printer className="h-4 w-4" aria-hidden="true" />
                          {t('packing.printSlip')}
                        </Button>
                        <Button variant="secondary" size="sm" loading={busyId === o.id} onClick={() => savePacking(o, false)}>
                          {t('packing.saveChecklist')}
                        </Button>
                        <Button size="sm" disabled={!allChecked} loading={busyId === o.id} onClick={() => savePacking(o, true)}>
                          <Check className="h-4 w-4" aria-hidden="true" />
                          {t('packing.markPacked')}
                        </Button>
                      </div>
                    </div>
                    <ul className="mt-3 divide-y divide-ink-100">
                      {o.items.map((it) => (
                        <li key={it.variantId}>
                          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 py-2">
                            <span className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={checked.has(it.variantId)}
                                onChange={() => toggleItem(o.id, it.variantId)}
                                className="h-5 w-5 accent-brand-700"
                              />
                              <span className="font-semibold text-ink-900">
                                {isHi && it.nameHi ? it.nameHi : it.name}
                              </span>
                            </span>
                            <span className="text-base font-extrabold text-brand-700 tabular">
                              {isHi ? it.qtyLabelHi : it.qtyLabel}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
