import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Ban, MapPin, RefreshCw, Route as RouteIcon } from 'lucide-react';
import { get, post } from '../../../api/client.js';
import { Button } from '../../../components/ui/Button.jsx';
import { Skeleton } from '../../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../../components/ui/States.jsx';
import { useErrorText } from '../../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../../utils/format.js';
import { RouteMap } from '../../driver/RouteMap.jsx';
import { formatKm, formatMinutes } from '../../driver/routeState.js';
import { connectRouteUpdates } from '../../../realtime/routeUpdates.js';
import { useAdminToast } from '../AdminToast.jsx';
import { locationAgeMinutes } from './routeAdmin.js';

const POLL_MS = 20_000; // while the live socket is down
const POLL_LIVE_MS = 90_000;
const FILTERS = ['active', 'completed', 'cancelled', ''];
const STATUS_TONE = {
  assigned: 'bg-sky-100 text-sky-900',
  in_progress: 'bg-brand-100 text-brand-900',
  completed: 'bg-ink-100 text-ink-800',
  cancelled: 'bg-red-100 text-red-900',
};
const STOP_TONE = { pending: 'text-ink-900', delivered: 'text-brand-800', failed: 'text-red-700', cancelled: 'text-ink-500 line-through' };

/** Routes list and live detail (refreshes every 20 s while open; realtime comes in Phase 6). */
export function RoutesPanel({ focusId, onChanged }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [filter, setFilter] = useState('active');
  const [list, setList] = useState({ status: 'loading', items: [], error: null });
  const [selectedId, setSelectedId] = useState(focusId || null);
  const [busy, setBusy] = useState(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (focusId) setSelectedId(focusId);
  }, [focusId]);

  const load = useCallback(async () => {
    try {
      const data = await get('/admin/routes', { params: { ...(filter ? { status: filter } : {}), limit: 50 } });
      setList({ status: 'ready', items: data.items, error: null });
    } catch (err) {
      setList((s) => (s.items.length ? s : { status: 'error', items: [], error: err }));
    }
  }, [filter]);

  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), live ? POLL_LIVE_MS : POLL_MS);
    return () => clearInterval(id);
  }, [load, live]);

  // Live signals from the server (admin room); a short delay groups bursts into one reload.
  useEffect(() => {
    let timer = null;
    const stop = connectRouteUpdates({
      getAuth: async () => ({ ticket: (await post('/realtime/ticket', {})).ticket }),
      onUpdate: () => {
        clearTimeout(timer);
        timer = setTimeout(load, 800);
      },
      onConnection: setLive,
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [load]);

  const route = useMemo(() => list.items.find((r) => r.id === selectedId) || null, [list.items, selectedId]);
  const mapLabels = useMemo(() => ({ store: t('routes.map.store'), you: t('routes.map.driver'), map: t('routes.map.label') }), [t]);

  const recalc = async () => {
    setBusy('recalc');
    try {
      const data = await post(`/admin/routes/${route.id}/recalculate`, {});
      const r = data.result;
      toast(r.recalculated ? t('routes.detail.recalculated') : t(`routes.detail.notRecalculated.${r.reason}`, { defaultValue: r.reason }), r.recalculated ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!window.confirm(t('routes.detail.confirmCancel', { id: route.routeId }))) return;
    setBusy('cancel');
    try {
      await post(`/admin/routes/${route.id}/cancel`, {});
      toast(t('routes.detail.cancelled', { id: route.routeId }));
      await load();
      onChanged?.();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const active = route && ['assigned', 'in_progress'].includes(route.status);
  const age = locationAgeMinutes(route);

  return (
    <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <section aria-labelledby="routes-list">
        <div className="flex items-center justify-between gap-2">
          <h2 id="routes-list" className="text-lg font-bold text-ink-900">{t('routes.list.title')}</h2>
          <Button variant="ghost" size="sm" onClick={load} aria-label={t('routes.list.refresh')}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={t('routes.list.filter')}>
          {FILTERS.map((f) => (
            <button
              key={f || 'all'}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn('min-h-11 rounded-full px-3 text-sm', filter === f ? 'bg-ink-900 text-white' : 'bg-white text-ink-700 border border-ink-200')}
            >
              {t(`routes.list.filters.${f || 'all'}`)}
            </button>
          ))}
        </div>
        {list.status === 'loading' && <Skeleton className="mt-3 h-32 rounded-2xl" />}
        {list.status === 'error' && <ErrorState message={errorText(list.error)} onRetry={load} />}
        {list.status === 'ready' && list.items.length === 0 && <EmptyState icon={RouteIcon} title={t('routes.list.emptyTitle')} message={t('routes.list.emptyMessage')} />}
        <ul className="mt-3 space-y-2">
          {list.items.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelectedId(r.id)}
                aria-current={r.id === selectedId || undefined}
                className={cn('w-full rounded-2xl border bg-white p-3 text-left', r.id === selectedId ? 'border-brand-700 ring-2 ring-brand-700/20' : 'border-ink-200')}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink-900">{r.routeId}</span>
                  <span className={cn('rounded-full px-2 py-0.5 text-xs', STATUS_TONE[r.status])}>{t(`routes.status.${r.status}`)}</span>
                </span>
                <span className="mt-1 block text-sm text-ink-700">{r.deliveryPerson?.name || '—'}</span>
                <span className="block text-sm text-ink-600">{t('routes.progress', r.progress)}</span>
                {r.lastOptimizationError && <span className="mt-1 block text-xs text-amber-800">{t(`routes.optError.${r.lastOptimizationError}`, { defaultValue: r.lastOptimizationError })}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="route-detail" className="min-w-0">
        {!route && <p className="rounded-2xl border border-dashed border-ink-200 p-8 text-center text-ink-500">{t('routes.detail.pick')}</p>}
        {route && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="route-detail" className="text-xl font-extrabold text-ink-900">
                  {route.routeId} <span className={cn('ml-1 rounded-full px-2 py-0.5 align-middle text-xs font-medium', STATUS_TONE[route.status])}>{t(`routes.status.${route.status}`)}</span>
                </h2>
                <p className="text-sm text-ink-700">
                  {route.deliveryPerson?.name}
                  {route.deliveryPerson && !route.deliveryPerson.telegramLinked && ` · ${t('routes.plan.noTelegram')}`}
                  {' · '}
                  {t(`routes.objectives.${route.objective}`)}
                </p>
                <p className="text-sm text-ink-600">
                  {t('routes.progress', route.progress)}
                  {route.totals.remainingDistanceMeters != null && ` · ${t('routes.detail.left', { km: formatKm(route.totals.remainingDistanceMeters), time: formatMinutes(route.totals.remainingDurationSeconds) || '—' })}`}
                  {route.totals.remainingCostPaise != null && ` · ${formatPrice(route.totals.remainingCostPaise)}`}
                </p>
              </div>
              {active && (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={recalc} loading={busy === 'recalc'} disabled={Boolean(busy)}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    {t('routes.detail.recalculate')}
                  </Button>
                  <Button variant="outline" size="sm" className="border-red-700 text-red-700" onClick={cancel} loading={busy === 'cancel'} disabled={Boolean(busy)}>
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    {t('routes.detail.cancel')}
                  </Button>
                </div>
              )}
            </div>

            {active && (
              <p className={cn('flex items-center gap-2 rounded-xl px-3 py-2 text-sm', route.location.fresh ? 'bg-brand-50 text-brand-900' : 'bg-amber-50 text-amber-900')}>
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                {age == null
                  ? t('routes.detail.noLocation')
                  : t(route.location.fresh ? 'routes.detail.locationFresh' : 'routes.detail.locationStale', { min: age, source: t(`routes.sources.${route.location.source}`, { defaultValue: route.location.source }) })}
              </p>
            )}
            {route.lastOptimizationError && (
              <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t(`routes.optError.${route.lastOptimizationError}`, { defaultValue: route.lastOptimizationError })}
              </p>
            )}

            <RouteMap route={route} labels={mapLabels} />

            <ol className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white">
              {[...route.stops]
                .sort((a, b) => a.sequence - b.sequence)
                .map((s) => (
                  <li key={s.id} className="p-3 text-sm">
                    <p className={cn('font-semibold', STOP_TONE[s.status])}>
                      {s.sequence}. {s.orderId} — {s.customer.name}
                      <span className="ml-2 font-normal text-ink-600">{t(`routes.stopStatus.${s.status}`)}</span>
                    </p>
                    <p className="text-ink-600">
                      {[s.customer.line1, s.customer.landmark, s.customer.city].filter(Boolean).join(', ')}
                      {s.customer.phone && ` · ${s.customer.phone}`}
                    </p>
                    <p className="text-ink-600">
                      {s.payment?.codAmountPaise ? t('routes.plan.cod', { amount: formatPrice(s.payment.codAmountPaise) }) : t('routes.plan.paid')}
                      {s.legDistanceMeters != null && s.status === 'pending' && ` · ${formatKm(s.legDistanceMeters)}`}
                      {s.completedAt && ` · ${new Date(s.completedAt).toLocaleTimeString()}`}
                    </p>
                    {s.unreachable && s.status === 'pending' && <p className="text-amber-800">⚠️ {t('routes.unreachable')}</p>}
                    {s.failureReason && (
                      <p className="text-red-700">
                        {t(`routes.reasons.${s.failureReason}`)}
                        {s.failureNote && ` — ${s.failureNote}`}
                      </p>
                    )}
                  </li>
                ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
