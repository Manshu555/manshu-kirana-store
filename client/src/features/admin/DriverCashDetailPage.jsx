import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Banknote, PlusCircle } from 'lucide-react';
import { get } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { CashAdjustmentModal, SettleCashModal } from './CashCollectionModal.jsx';

export default function DriverCashDetailPage() {
  const { driverId } = useParams();
  const { t } = useTranslation('admin');
  const errorText = useErrorText();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [settleOpen, setSettleOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      const data = await get(`/admin/cash-collections/drivers/${driverId}`, { params });
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [driverId, from, to]);

  useEffect(() => {
    document.title = t('pageTitle', { title: state.data?.driver?.name || t('cashCollection.title') });
    load();
  }, [t, load, state.data?.driver?.name]);

  const data = state.data;
  const driverBalanceList = data
    ? [
        {
          driverId: data.driver.id,
          driverName: data.driver.name,
          outstandingPaise: data.summary.outstandingPaise,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <Link to="/admin/cash-collections" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t('cashCollection.backToList')}
      </Link>

      {state.status === 'loading' && <Skeleton className="h-64 rounded-2xl" />}
      {state.status === 'error' && <ErrorState message={errorText(state.error)} onRetry={load} />}

      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-ink-900">{data.driver.name}</h1>
              <p className="text-sm text-ink-600">{data.driver.phone || t('cashCollection.title')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setAdjustOpen(true)}>
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                {t('cashCollection.addAdjustment')}
              </Button>
              <Button size="sm" disabled={data.summary.outstandingPaise <= 0} onClick={() => setSettleOpen(true)}>
                <Banknote className="h-4 w-4" aria-hidden="true" />
                {t('cashCollection.settleCashBtn')}
              </Button>
            </div>
          </div>

          <div className="grid gap-3 rounded-2xl border border-ink-100 bg-white p-3.5 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-600">{t('cashCollection.filters.from')}</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-600">{t('cashCollection.filters.to')}</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
              />
            </label>
            <div className="flex items-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => {
                  setFrom('');
                  setTo('');
                }}
              >
                {t('cashCollection.filters.clear')}
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-ink-100 bg-white p-4">
              <p className="text-xs font-semibold text-ink-600">{t('cashCollection.kpis.collected')}</p>
              <p className="mt-1 text-xl font-extrabold tabular">{formatPrice(data.summary.totalCollectedPaise)}</p>
            </div>
            <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4">
              <p className="text-xs font-semibold text-ink-600">{t('cashCollection.kpis.deposited')}</p>
              <p className="mt-1 text-xl font-extrabold tabular text-brand-800">{formatPrice(data.summary.totalDepositedPaise)}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-semibold text-ink-600">{t('cashCollection.kpis.previousPending')}</p>
              <p className="mt-1 text-xl font-extrabold tabular text-amber-900">{formatPrice(data.summary.previousUnsettledPaise)}</p>
            </div>
            <div className="rounded-2xl border border-ink-200 bg-white p-4">
              <p className="text-xs font-semibold text-ink-600">{t('cashCollection.kpis.outstanding')}</p>
              <p className={cn('mt-1 text-xl font-extrabold tabular', data.summary.outstandingPaise > 0 ? 'text-red-700' : 'text-brand-800')}>
                {formatPrice(data.summary.outstandingPaise)}
              </p>
            </div>
          </div>

          {/* Daily history */}
          <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white p-4">
            <h2 className="mb-3 text-base font-extrabold text-ink-900">{t('cashCollection.driverDetail.dailyHistory')}</h2>
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-ink-100 text-xs uppercase text-ink-500">
                <tr>
                  <th className="py-2 pr-3">{t('cashCollection.cols.date')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.ordersDelivered')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.collected')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.deposited')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.pending')}</th>
                  <th className="py-2">{t('cashCollection.cols.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.dailyHistory.map((d) => (
                  <tr key={d.date}>
                    <td className="py-2.5 pr-3 font-semibold tabular">{d.date}</td>
                    <td className="py-2.5 pr-3 tabular">{d.ordersDelivered}</td>
                    <td className="py-2.5 pr-3 font-bold tabular">{formatPrice(d.cashCollectedPaise)}</td>
                    <td className="py-2.5 pr-3 tabular text-brand-800">{formatPrice(d.cashDepositedPaise)}</td>
                    <td className="py-2.5 pr-3 font-bold tabular text-red-700">{formatPrice(d.pendingAmountPaise)}</td>
                    <td className="py-2.5 text-xs font-bold uppercase">{t(`cashCollection.statuses.${d.settlementStatus}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Running ledger */}
          <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white p-4">
            <h2 className="mb-3 text-base font-extrabold text-ink-900">{t('cashCollection.driverDetail.runningLedger')}</h2>
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-ink-100 text-xs uppercase text-ink-500">
                <tr>
                  <th className="py-2 pr-3">{t('cashCollection.cols.date')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.driverDetail.entry')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.amount')}</th>
                  <th className="py-2">{t('cashCollection.driverDetail.runningBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.runningLedger.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 pr-3 font-semibold tabular">{ev.date}</td>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold text-ink-900">
                        {ev.orderNumber ? `${ev.orderNumber} · ` : ''}
                        {ev.reference ? `${ev.reference} · ` : ''}
                      </span>
                      <span className="text-ink-600">{ev.note}</span>
                    </td>
                    <td className={cn('py-2.5 pr-3 font-bold tabular', ev.deltaPaise >= 0 ? 'text-ink-900' : 'text-brand-800')}>
                      {ev.deltaPaise >= 0 ? `+${formatPrice(ev.deltaPaise)}` : `-${formatPrice(Math.abs(ev.deltaPaise))}`}
                    </td>
                    <td className="py-2.5 font-extrabold tabular text-ink-900">{formatPrice(ev.runningOutstandingPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Individual COD Orders */}
          <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white p-4">
            <h2 className="mb-3 text-base font-extrabold text-ink-900">{t('cashCollection.tabs.orders')}</h2>
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-ink-100 text-xs uppercase text-ink-500">
                <tr>
                  <th className="py-2 pr-3">{t('cashCollection.cols.order')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.date')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.collected')}</th>
                  <th className="py-2 pr-3">{t('cashCollection.cols.settledAmount')}</th>
                  <th className="py-2">{t('cashCollection.cols.pending')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.collections.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3 font-bold tabular">{c.orderNumber}</td>
                    <td className="py-2.5 pr-3 tabular">{c.collectionDate}</td>
                    <td className="py-2.5 pr-3 font-bold tabular">{formatPrice(c.amountPaise)}</td>
                    <td className="py-2.5 pr-3 tabular text-brand-800">{formatPrice(c.settledAmountPaise)}</td>
                    <td className="py-2.5 font-bold tabular text-red-700">{formatPrice(c.pendingAmountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <SettleCashModal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        onSaved={load}
        drivers={driverBalanceList}
        initialDriverId={driverId}
        defaultDate={data?.summary?.todayDate || ''}
      />

      <CashAdjustmentModal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        onSaved={load}
        drivers={driverBalanceList}
        initialDriverId={driverId}
        defaultDate={data?.summary?.todayDate || ''}
      />
    </div>
  );
}
