import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Banknote, Download, IndianRupee, PlusCircle, RefreshCw } from 'lucide-react';
import { get } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { CashAdjustmentModal, SettleCashModal } from './CashCollectionModal.jsx';

const TABS = ['daily', 'orders', 'settlements', 'adjustments'];

export default function CashCollectionPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [driverId, setDriverId] = useState('');
  const [status, setStatus] = useState('all');
  const [tab, setTab] = useState('daily');
  const [state, setState] = useState({ status: 'loading', data: null, error: null });

  const [settleOpen, setSettleOpen] = useState(false);
  const [settleDriverId, setSettleDriverId] = useState('');
  const [adjustOpen, setAdjustOpen] = useState(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      if (driverId) params.driverId = driverId;
      if (status && status !== 'all') params.status = status;
      const data = await get('/admin/cash-collections', { params });
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [from, to, driverId, status]);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('cashCollection.title') });
    load();
  }, [t, load]);

  const data = state.data;
  const dateTimeFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });

  const exportCsvUrl = (() => {
    const sp = new URLSearchParams();
    if (from) sp.set('from', from);
    if (to) sp.set('to', to);
    if (driverId) sp.set('driverId', driverId);
    if (status && status !== 'all') sp.set('status', status);
    const qs = sp.toString();
    return `/api/v1/admin/cash-collections/export.csv${qs ? `?${qs}` : ''}`;
  })();

  const openSettleFor = (drvId = '') => {
    setSettleDriverId(drvId);
    setSettleOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-brand-700">{t('cashCollection.breadcrumb')}</p>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('cashCollection.title')}</h1>
          <p className="text-sm text-ink-600">{t('cashCollection.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t('overview.refresh')}
          </Button>
          <Button as="a" href={exportCsvUrl} download="delivery-cash-collections.csv" variant="secondary" size="sm">
            <Download className="h-4 w-4" aria-hidden="true" />
            {t('cashCollection.exportCsv')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAdjustOpen(true)} disabled={!data?.drivers?.length}>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            {t('cashCollection.addAdjustment')}
          </Button>
          <Button size="sm" onClick={() => openSettleFor('')} disabled={!data?.driverBalances?.some((d) => d.outstandingPaise > 0)}>
            <Banknote className="h-4 w-4" aria-hidden="true" />
            {t('cashCollection.settleCashBtn')}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-ink-100 bg-white p-4 sm:grid-cols-5">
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
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-600">{t('cashCollection.filters.driver')}</span>
          <select
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
          >
            <option value="">{t('cashCollection.filters.allDrivers')}</option>
            {(data?.drivers || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-600">{t('cashCollection.filters.status')}</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
          >
            <option value="all">{t('cashCollection.statuses.all')}</option>
            <option value="pending">{t('cashCollection.statuses.pending')}</option>
            <option value="partial">{t('cashCollection.statuses.partial')}</option>
            <option value="settled">{t('cashCollection.statuses.settled')}</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11 flex-1"
            onClick={() => {
              const today = data?.todayDate || new Date().toISOString().slice(0, 10);
              setFrom(today);
              setTo(today);
            }}
          >
            {t('overview.range.today')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => {
              setFrom('');
              setTo('');
              setDriverId('');
              setStatus('all');
            }}
          >
            {t('cashCollection.filters.clear')}
          </Button>
        </div>
      </div>

      {state.status === 'loading' && <Skeleton className="h-64 rounded-2xl" />}
      {state.status === 'error' && <ErrorState message={errorText(state.error)} onRetry={load} />}

      {data && (
        <>
          {/* Summary KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label={t('cashCollection.kpis.collected')} value={formatPrice(data.summary.periodCollectedPaise)} />
            <KpiCard label={t('cashCollection.kpis.deposited')} value={formatPrice(data.summary.periodDepositedPaise)} tone="brand" />
            <KpiCard label={t('cashCollection.kpis.outstanding')} value={formatPrice(data.summary.totalOutstandingAllTimePaise)} tone={data.summary.totalOutstandingAllTimePaise > 0 ? 'warn' : 'brand'} />
            <KpiCard label={t('cashCollection.kpis.previousPending')} value={formatPrice(data.summary.previousPendingTotalPaise)} tone={data.summary.previousPendingTotalPaise > 0 ? 'warn' : 'default'} />
          </div>

          {/* Pending Settlements from Previous Dates */}
          {data.pendingPreviousDrivers?.length > 0 && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('cashCollection.previousPendingTitle')}</span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.pendingPreviousDrivers.map((d) => (
                  <div key={d.driverId} className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm">
                    <div>
                      <Link to={`/admin/cash-collections/drivers/${d.driverId}`} className="font-bold text-ink-900 hover:underline">
                        {d.driverName}
                      </Link>
                      <p className="text-xs text-ink-600">
                        {t('cashCollection.pendingFrom', { date: d.oldestPendingDate, count: d.previousPendingOrdersCount })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-amber-900 tabular">{formatPrice(d.previousPendingPaise)}</p>
                      <button
                        type="button"
                        onClick={() => openSettleFor(d.driverId)}
                        className="text-xs font-bold text-brand-700 hover:underline"
                      >
                        {t('cashCollection.settleAction')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Driver Balances Strip */}
          {data.driverBalances?.length > 0 && (
            <section className="rounded-2xl border border-ink-100 bg-white p-4">
              <h2 className="text-base font-extrabold text-ink-900">{t('cashCollection.driverBreakdownTitle')}</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.driverBalances.map((d) => (
                  <div key={d.driverId} className="rounded-xl border border-ink-100 p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/admin/cash-collections/drivers/${d.driverId}`} className="font-extrabold text-brand-800 hover:underline">
                        {d.driverName}
                      </Link>
                      <span className="text-xs font-bold text-ink-500">{d.ordersCount} COD</span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-xs">
                      <div>
                        <span className="block text-ink-500">{t('cashCollection.cols.collected')}</span>
                        <strong className="tabular text-ink-900">{formatPrice(d.collectedPaise)}</strong>
                      </div>
                      <div>
                        <span className="block text-ink-500">{t('cashCollection.cols.deposited')}</span>
                        <strong className="tabular text-brand-800">{formatPrice(d.depositedPaise)}</strong>
                      </div>
                      <div>
                        <span className="block text-ink-500">{t('cashCollection.cols.pending')}</span>
                        <strong className={d.outstandingPaise > 0 ? 'tabular text-red-700' : 'tabular text-brand-800'}>
                          {formatPrice(d.outstandingPaise)}
                        </strong>
                      </div>
                    </div>
                    <div className="mt-2.5 flex gap-2">
                      <Button as={Link} to={`/admin/cash-collections/drivers/${d.driverId}`} variant="secondary" size="sm" className="flex-1">
                        {t('cashCollection.viewDriver')}
                      </Button>
                      {d.outstandingPaise > 0 && (
                        <Button size="sm" onClick={() => openSettleFor(d.driverId)}>
                          {t('cashCollection.settleAction')}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section tabs */}
          <div className="flex flex-wrap gap-2" role="tablist">
            {TABS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  'min-h-11 rounded-xl px-4 text-sm font-bold',
                  tab === k ? 'bg-brand-700 text-white' : 'border border-ink-200 bg-white text-ink-700 hover:bg-ink-100',
                )}
              >
                {t(`cashCollection.tabs.${k}`)}
              </button>
            ))}
          </div>

          {tab === 'daily' && (
            <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              {data.rows.length === 0 ? (
                <div className="p-6">
                  <EmptyState icon={IndianRupee} title={t('cashCollection.emptyTitle')} message={t('cashCollection.emptyMessage')} />
                </div>
              ) : (
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-ink-100 bg-surface text-xs uppercase text-ink-500">
                    <tr>
                      <th className="px-4 py-3">{t('cashCollection.cols.date')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.driver')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.ordersDelivered')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.collected')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.deposited')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.pending')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {data.rows.map((r) => (
                      <tr key={`${r.date}-${r.driverId}`}>
                        <td className="px-4 py-3 font-semibold tabular text-ink-900">{r.date}</td>
                        <td className="px-4 py-3">
                          <Link to={`/admin/cash-collections/drivers/${r.driverId}`} className="font-bold text-brand-800 hover:underline">
                            {r.driverName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 tabular">{r.ordersDelivered}</td>
                        <td className="px-4 py-3 font-bold tabular text-ink-900">{formatPrice(r.cashCollectedPaise)}</td>
                        <td className="px-4 py-3 font-semibold tabular text-brand-800">{formatPrice(r.cashDepositedPaise)}</td>
                        <td className="px-4 py-3 font-bold tabular text-red-700">{formatPrice(r.pendingAmountPaise)}</td>
                        <td className="px-4 py-3">
                          <StatusPill status={r.settlementStatus} t={t} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'orders' && (
            <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              {data.collections.length === 0 ? (
                <div className="p-6">
                  <EmptyState icon={IndianRupee} title={t('cashCollection.emptyOrders')} message={t('cashCollection.emptyMessage')} />
                </div>
              ) : (
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-ink-100 bg-surface text-xs uppercase text-ink-500">
                    <tr>
                      <th className="px-4 py-3">{t('cashCollection.cols.order')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.date')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.driver')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.collected')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.settledAmount')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.pending')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {data.collections.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3 font-bold tabular text-ink-900">
                          {c.orderNumber}
                          {c.isPartialCollection && (
                            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              {t('cashCollection.partialBadge')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular">{c.collectionDate}</td>
                        <td className="px-4 py-3">
                          <Link to={`/admin/cash-collections/drivers/${c.driverId}`} className="font-semibold text-brand-800 hover:underline">
                            {c.driverName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-bold tabular">{formatPrice(c.amountPaise)}</td>
                        <td className="px-4 py-3 tabular text-brand-800">{formatPrice(c.settledAmountPaise)}</td>
                        <td className="px-4 py-3 font-bold tabular text-red-700">{formatPrice(c.pendingAmountPaise)}</td>
                        <td className="px-4 py-3 text-xs font-bold uppercase">{t(`cashCollection.colStatuses.${c.status}`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'settlements' && (
            <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              {data.settlements.length === 0 ? (
                <div className="p-6">
                  <EmptyState icon={Banknote} title={t('cashCollection.emptySettlements')} message={t('cashCollection.emptySettlementsMsg')} />
                </div>
              ) : (
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-ink-100 bg-surface text-xs uppercase text-ink-500">
                    <tr>
                      <th className="px-4 py-3">{t('cashCollection.fields.settlementDate')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.driver')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.deposited')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.balanceChange')}</th>
                      <th className="px-4 py-3">{t('cashCollection.fields.reference')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.receivedBy')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {data.settlements.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3 tabular">
                          <div className="font-semibold text-ink-900">{s.settlementDate}</div>
                          <div className="text-xs text-ink-500">{dateTimeFmt.format(new Date(s.receivedAt))}</div>
                        </td>
                        <td className="px-4 py-3 font-bold text-ink-900">{s.driverName}</td>
                        <td className="px-4 py-3 font-extrabold tabular text-brand-800">{formatPrice(s.amountPaise)}</td>
                        <td className="px-4 py-3 text-xs tabular text-ink-700">
                          {formatPrice(s.outstandingBeforePaise)} → <strong>{formatPrice(s.outstandingAfterPaise)}</strong>
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-700">
                          {s.settlementReference || '—'}
                          {s.notes ? <div className="text-ink-500">{s.notes}</div> : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-700">{s.receivedByName || 'Admin'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'adjustments' && (
            <section className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              {data.adjustments.length === 0 ? (
                <div className="p-6">
                  <EmptyState icon={PlusCircle} title={t('cashCollection.emptyAdjustments')} message={t('cashCollection.adjustModal.hint')} />
                </div>
              ) : (
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-ink-100 bg-surface text-xs uppercase text-ink-500">
                    <tr>
                      <th className="px-4 py-3">{t('cashCollection.cols.date')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.driver')}</th>
                      <th className="px-4 py-3">{t('cashCollection.fields.direction')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.amount')}</th>
                      <th className="px-4 py-3">{t('cashCollection.fields.reason')}</th>
                      <th className="px-4 py-3">{t('cashCollection.cols.receivedBy')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {data.adjustments.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-semibold tabular">{a.adjustmentDate}</td>
                        <td className="px-4 py-3 font-bold text-ink-900">{a.driverName}</td>
                        <td className="px-4 py-3 text-xs font-bold uppercase">
                          {t(`cashCollection.adjustModal.${a.direction}`)}
                        </td>
                        <td className="px-4 py-3 font-bold tabular">
                          {a.deltaPaise > 0 ? `+${formatPrice(a.amountPaise)}` : `-${formatPrice(a.amountPaise)}`}
                        </td>
                        <td className="px-4 py-3 text-ink-700">{a.reason}</td>
                        <td className="px-4 py-3 text-xs text-ink-600">{a.createdByName || 'Admin'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      <SettleCashModal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        onSaved={load}
        drivers={data?.driverBalances || []}
        initialDriverId={settleDriverId}
        defaultDate={data?.todayDate || ''}
      />

      <CashAdjustmentModal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        onSaved={load}
        drivers={data?.drivers || []}
        initialDriverId={driverId}
        defaultDate={data?.todayDate || ''}
      />
    </div>
  );
}

function KpiCard({ label, value, tone = 'default' }) {
  return (
    <div
      className={cn(
        'rounded-2xl border p-4',
        tone === 'brand'
          ? 'border-brand-200 bg-brand-50/70'
          : tone === 'warn'
            ? 'border-amber-200 bg-amber-50/70'
            : 'border-ink-100 bg-white',
      )}
    >
      <p className="text-xs font-semibold text-ink-600">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular text-ink-900">{value}</p>
    </div>
  );
}

function StatusPill({ status, t }) {
  return (
    <span
      className={cn(
        'rounded-full px-2.5 py-0.5 text-xs font-bold',
        status === 'settled'
          ? 'bg-brand-100 text-brand-800'
          : status === 'partial'
            ? 'bg-saffron-100 text-ink-900'
            : 'bg-red-100 text-red-800',
      )}
    >
      {t(`cashCollection.statuses.${status}`)}
    </span>
  );
}
