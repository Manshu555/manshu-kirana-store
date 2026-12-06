import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Eye, Route as RouteIcon, Send } from 'lucide-react';
import { get, post } from '../../../api/client.js';
import { Button } from '../../../components/ui/Button.jsx';
import { Skeleton } from '../../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../../components/ui/States.jsx';
import { useErrorText } from '../../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../../utils/format.js';
import { RouteMap } from '../../driver/RouteMap.jsx';
import { formatKm, formatMinutes } from '../../driver/routeState.js';
import { useAdminToast } from '../AdminToast.jsx';
import { MAX_ROUTE_STOPS, OBJECTIVES, driverOptions, selectAll, selectionSummary, toggleSelection } from './routeAdmin.js';

/** Step 1 of a route: pick packed orders and a delivery person, preview the plan, then assign. */
export function PlanRoutePanel({ people, defaultObjective, onCreated }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [state, setState] = useState({ status: 'loading', items: [], error: null });
  const [date, setDate] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [driverId, setDriverId] = useState('');
  const [objective, setObjective] = useState(defaultObjective || 'duration');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => setObjective(defaultObjective || 'duration'), [defaultObjective]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.items.length ? 'ready' : 'loading', error: null }));
    try {
      const data = await get('/admin/routes/eligible-orders', { params: date ? { date } : {} });
      setState({ status: 'ready', items: data.items, error: null });
      setSelected((prev) => new Set([...prev].filter((id) => data.items.some((o) => o.id === id))));
    } catch (err) {
      setState({ status: 'error', items: [], error: err });
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // Any change to the inputs makes an earlier preview out of date.
  useEffect(() => setPreview(null), [selected, objective]);

  const drivers = useMemo(() => driverOptions(people), [people]);
  const summary = useMemo(() => selectionSummary(state.items, selected), [state.items, selected]);
  const chosenDriver = drivers.find((d) => d.id === driverId);
  const orderIds = state.items.filter((o) => selected.has(o.id)).map((o) => o.id);

  const runPreview = async () => {
    setBusy('preview');
    try {
      const data = await post('/admin/routes/preview', { orderIds, objective });
      setPreview({ ...data.route, id: `preview-${Date.now()}` }); // new id: the map re-fits to each preview
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    setBusy('create');
    try {
      const data = await post('/admin/routes', { orderIds, deliveryPersonId: driverId, objective });
      toast(t('routes.plan.toastCreated', { id: data.route.routeId, name: chosenDriver?.name || '' }));
      setSelected(new Set());
      setPreview(null);
      setDriverId('');
      await load();
      onCreated?.(data.route);
    } catch (err) {
      toast(errorText(err), 'error');
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-labelledby="plan-orders" className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="plan-orders" className="text-lg font-bold text-ink-900">{t('routes.plan.ordersTitle')}</h2>
            <p className="text-sm text-ink-500">{t('routes.plan.ordersHint', { max: MAX_ROUTE_STOPS })}</p>
          </div>
          <label className="text-sm text-ink-700">
            {t('routes.plan.batchDate')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="ml-2 min-h-11 rounded-xl border border-ink-200 px-3" />
          </label>
        </div>

        {state.status === 'loading' && <Skeleton className="mt-4 h-40 rounded-2xl" />}
        {state.status === 'error' && <ErrorState message={errorText(state.error)} onRetry={load} />}
        {state.status === 'ready' && state.items.length === 0 && (
          <EmptyState icon={RouteIcon} title={t('routes.plan.emptyTitle')} message={t('routes.plan.emptyMessage')} />
        )}
        {state.status === 'ready' && state.items.length > 0 && (
          <>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSelected((s) => selectAll(s, state.items.map((o) => o.id)))}>
                {t('routes.plan.selectAll')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={!selected.size}>
                {t('routes.plan.clear')}
              </Button>
            </div>
            <ul className="mt-3 divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white">
              {state.items.map((o) => {
                const on = selected.has(o.id);
                const full = !on && selected.size >= MAX_ROUTE_STOPS;
                return (
                  <li key={o.id}>
                    <label className={cn('flex cursor-pointer gap-3 p-3', on && 'bg-brand-50', full && 'cursor-not-allowed opacity-60')}>
                      <input type="checkbox" className="mt-1 h-5 w-5" checked={on} disabled={full} onChange={() => setSelected((s) => toggleSelection(s, o.id))} />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="flex flex-wrap items-center gap-x-2 font-semibold text-ink-900">
                          {o.orderId}
                          <span className="font-normal text-ink-600">{o.customer.name}</span>
                          {o.status === 'Out for Delivery' && <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-900">{t('routes.plan.retry')}</span>}
                        </span>
                        <span className="block truncate text-ink-600">
                          {[o.customer.line1, o.customer.city].filter(Boolean).join(', ')}
                          {o.distanceKm != null && ` · ${t('routes.plan.kmFromStore', { km: o.distanceKm })}`}
                        </span>
                        <span className="block text-ink-600">
                          {o.payment.method === 'cod' && o.payment.status !== 'paid' ? t('routes.plan.cod', { amount: formatPrice(o.grandTotalPaise) }) : t('routes.plan.paid')}
                          {o.batchDate && ` · ${o.batchDate}`}
                        </span>
                        {o.lastDeliveryFailure && (
                          <span className="mt-1 flex items-center gap-1 text-amber-800">
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                            {t('routes.plan.failedBefore', { reason: t(`routes.reasons.${o.lastDeliveryFailure.reason}`), route: o.lastDeliveryFailure.routeId })}
                            {o.lastDeliveryFailure.note && ` — ${o.lastDeliveryFailure.note}`}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start" aria-labelledby="plan-assign">
        <div className="rounded-2xl border border-ink-200 bg-white p-4">
          <h2 id="plan-assign" className="text-lg font-bold text-ink-900">{t('routes.plan.assignTitle')}</h2>
          <p className="mt-1 text-sm text-ink-700">
            {t('routes.plan.selected', { count: summary.count, max: MAX_ROUTE_STOPS })}
            {summary.codPaise > 0 && ` · ${t('routes.plan.codTotal', { amount: formatPrice(summary.codPaise) })}`}
          </p>
          <label className="mt-3 block text-sm font-medium text-ink-800">
            {t('routes.plan.driver')}
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3">
              <option value="">{t('routes.plan.chooseDriver')}</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id} disabled={d.disabled}>
                  {d.name}
                  {d.busy ? ` — ${t('routes.plan.busy', { id: d.activeRoute.routeId })}` : !d.telegramLinked ? ` — ${t('routes.plan.noTelegram')}` : ''}
                </option>
              ))}
            </select>
          </label>
          {drivers.length === 0 && <p className="mt-1 text-sm text-amber-800">{t('routes.plan.noDrivers')}</p>}
          {chosenDriver && !chosenDriver.telegramLinked && <p className="mt-1 text-sm text-amber-800">{t('routes.plan.noTelegramHint')}</p>}
          <label className="mt-3 block text-sm font-medium text-ink-800">
            {t('routes.plan.objective')}
            <select value={objective} onChange={(e) => setObjective(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3">
              {OBJECTIVES.map((o) => (
                <option key={o} value={o}>
                  {t(`routes.objectives.${o}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={runPreview} loading={busy === 'preview'} disabled={!summary.count || Boolean(busy)}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              {t('routes.plan.preview')}
            </Button>
            <Button onClick={create} loading={busy === 'create'} disabled={!summary.count || !driverId || Boolean(busy)}>
              <Send className="h-4 w-4" aria-hidden="true" />
              {t('routes.plan.assign')}
            </Button>
          </div>
        </div>

        {preview && (
          <div className="rounded-2xl border border-ink-200 bg-white p-4">
            <h3 className="font-bold text-ink-900">{t('routes.plan.previewTitle')}</h3>
            <p className="text-sm text-ink-700">
              {[formatKm(preview.totals.distanceMeters), formatMinutes(preview.totals.durationSeconds), preview.totals.costPaise != null ? formatPrice(preview.totals.costPaise) : null]
                .filter(Boolean)
                .join(' · ') || t('routes.plan.noDistances')}
            </p>
            <div className="mt-2">
              <RouteMap route={preview} labels={{ store: t('routes.map.store'), you: t('routes.map.driver'), map: t('routes.map.label') }} />
            </div>
            <ol className="mt-2 space-y-1 text-sm">
              {preview.stops.map((s) => (
                <li key={s.id} className={cn(s.unreachable && 'text-amber-800')}>
                  {s.sequence}. {s.orderId} — {s.customer.name}
                  {s.legDistanceMeters != null && ` · ${formatKm(s.legDistanceMeters)}`}
                  {s.unreachable && ` · ${t('routes.unreachable')}`}
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
    </div>
  );
}
