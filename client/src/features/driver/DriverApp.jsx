import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, LoaderCircle, LocateFixed, MapPin, Navigation, Phone, Play, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button.jsx';
import { setLanguage } from '../../i18n/index.js';
import { cn, formatPrice } from '../../utils/format.js';
import { connectRouteUpdates } from '../../realtime/routeUpdates.js';
import { RouteMap } from './RouteMap.jsx';
import { driverApi, endSession, startSession } from './driverApi.js';
import { addressLine, finishedStops, formatKm, formatMinutes, mergeRoute, navigateUrl, pendingStops, shouldSendLocation } from './routeState.js';
import { confirmAction, loadTelegramWebApp, openExternal } from './telegramWebApp.js';

const POLL_MS = 15_000; // while the live socket is down
const POLL_LIVE_MS = 60_000; // safety net while it is up
const REASONS = ['customer_unreachable', 'customer_not_home', 'address_not_found', 'customer_refused', 'payment_issue', 'vehicle_problem', 'other'];
const KNOWN_ERRORS = new Set([
  'DRIVER_NOT_LINKED',
  'DRIVER_SESSION_EXPIRED',
  'DRIVER_SESSION_INVALID',
  'TELEGRAM_NOT_CONFIGURED',
  'ROUTE_NOT_STARTED',
  'ROUTE_NOT_ACTIVE',
  'STOP_NOT_PENDING',
  'NO_ACTIVE_ROUTE',
  'NETWORK_ERROR',
]);

/**
 * Delivery person's Mini App, opened from the Telegram bot. Identity comes only from Telegram's
 * signed initData, checked on the server. Live updates by polling (version-aware); Socket.IO later.
 */
export default function DriverApp() {
  const { t } = useTranslation('driver');
  const tgRef = useRef(null);
  const [phase, setPhase] = useState('loading'); // loading | outside | error | ready
  const [errorCode, setErrorCode] = useState(null);
  const [driver, setDriver] = useState(null);
  const [route, setRoute] = useState(undefined); // undefined = not loaded, null = no active route
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null); // { tone, text }
  const [failFor, setFailFor] = useState(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [liveShare, setLiveShare] = useState(false);
  const [live, setLive] = useState(false);
  const versionRef = useRef(null);
  const lastSent = useRef(null);

  const errText = useCallback((e) => t(`errors.${KNOWN_ERRORS.has(e?.code) ? e.code : 'generic'}`), [t]);

  const applyRoute = useCallback((incoming) => {
    setRoute((cur) => {
      const next = mergeRoute(cur, incoming);
      versionRef.current = next?.version ?? null;
      return next;
    });
  }, []);

  const refresh = useCallback(
    async ({ full = false } = {}) => {
      const data = await driverApi.route(full ? null : versionRef.current);
      if (data.unchanged) return;
      applyRoute(data.route);
    },
    [applyRoute],
  );

  // Sign in through Telegram
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const tg = await loadTelegramWebApp();
      tgRef.current = tg;
      if (!tg?.initData) {
        if (!cancelled) setPhase('outside');
        return;
      }
      tg.ready?.();
      tg.expand?.();
      try {
        const session = await startSession(tg.initData);
        if (cancelled) return;
        setDriver(session.driver);
        await setLanguage(session.driver.language === 'en' ? 'en' : 'hi', { persist: false });
        await refresh({ full: true });
        setPhase('ready');
      } catch (e) {
        if (!cancelled) {
          setErrorCode(e?.code || 'generic');
          setPhase('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      endSession();
    };
  }, [refresh]);

  // Live signals: re-fetch when the route changes
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    return connectRouteUpdates({
      getAuth: async () => ({ driverTicket: (await driverApi.realtimeTicket()).ticket }),
      onUpdate: () => refresh().catch(() => {}),
      onConnection: setLive,
    });
  }, [phase, refresh]);

  // Poll while visible (fallback, slower when the socket is connected)
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    const id = setInterval(tick, live ? POLL_LIVE_MS : POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [phase, refresh, live]);

  const sendFix = useCallback(async (pos, { force = false } = {}) => {
    const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    if (!force && !shouldSendLocation(lastSent.current, fix)) return null;
    lastSent.current = { ...fix, at: Date.now() };
    return driverApi.location(fix.lat, fix.lng, Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null);
  }, []);

  // Keep sharing while the screen is open (driver's explicit choice)
  useEffect(() => {
    if (!liveShare || !navigator.geolocation) return undefined;
    const id = navigator.geolocation.watchPosition(
      (pos) => sendFix(pos).catch(() => {}),
      () => setLiveShare(false),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [liveShare, sendFix]);

  const shareOnce = useCallback(() => {
    if (!navigator.geolocation) {
      setNotice({ tone: 'warn', text: t('location.unsupported') });
      return;
    }
    setBusy('location');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await sendFix(pos, { force: true });
          setNotice({ tone: 'ok', text: t('location.saved') });
          await refresh({ full: true });
        } catch (e) {
          setNotice({ tone: 'warn', text: errText(e) });
        } finally {
          setBusy(null);
        }
      },
      () => {
        setBusy(null);
        setNotice({ tone: 'warn', text: t('location.denied') });
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }, [errText, refresh, sendFix, t]);

  const act = useCallback(
    async (key, fn, okText) => {
      setBusy(key);
      setNotice(null);
      try {
        const data = await fn();
        if (data?.route !== undefined) applyRoute(data.route);
        const extra = data?.recalculation === 'LOCATION_STALE' ? t('notice.needLocation') : data?.recalculation === 'ROUTING_FAILED' ? t('notice.routingFailed') : '';
        setNotice({ tone: data?.alreadyDone ? 'info' : 'ok', text: [data?.alreadyDone ? t('notice.alreadyDone') : okText, extra].filter(Boolean).join(' ') });
        tgRef.current?.HapticFeedback?.notificationOccurred?.('success');
        return true;
      } catch (e) {
        setNotice({ tone: 'warn', text: errText(e) });
        await refresh({ full: true }).catch(() => {});
        return false;
      } finally {
        setBusy(null);
      }
    },
    [applyRoute, errText, refresh, t],
  );

  const pending = useMemo(() => pendingStops(route), [route]);
  const finished = useMemo(() => finishedStops(route), [route]);
  const next = pending[0] || null;
  const mapLabels = useMemo(() => ({ store: t('map.store'), you: t('map.you'), map: t('map.label') }), [t]);

  if (phase === 'loading') {
    return (
      <Shell>
        <div className="grid min-h-[60vh] place-items-center">
          <LoaderCircle className="h-8 w-8 animate-spin text-brand-700" aria-label={t('loading')} />
        </div>
      </Shell>
    );
  }
  if (phase === 'outside' || phase === 'error') {
    return (
      <Shell>
        <div className="mt-16 rounded-2xl border border-ink-200 bg-white p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-ink-900">{phase === 'outside' ? t('outside') : t(`errors.${KNOWN_ERRORS.has(errorCode) ? errorCode : 'generic'}`)}</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-ink-600">{t('hello', { name: driver?.name || '' })}</p>
          <h1 className="text-lg font-bold text-ink-900">{route ? t('title', { id: route.routeId }) : t('noRouteTitle')}</h1>
        </div>
        <Button variant="secondary" size="sm" onClick={() => refresh({ full: true }).catch(() => {})} aria-label={t('refresh')}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </Button>
      </header>

      {notice && (
        <p role="status" className={cn('mt-3 rounded-xl px-3 py-2 text-sm', notice.tone === 'warn' ? 'bg-amber-50 text-amber-900' : notice.tone === 'ok' ? 'bg-brand-50 text-brand-900' : 'bg-ink-100 text-ink-800')}>
          {notice.text}
        </p>
      )}

      {!route && <p className="mt-6 rounded-2xl bg-white p-5 text-center text-ink-700">{t('noRoute')}</p>}

      {route && (
        <>
          <p className="mt-2 text-sm text-ink-700">
            {t('progress', { delivered: route.progress.delivered, failed: route.progress.failed, remaining: route.progress.remaining })}
            {route.totals.remainingDistanceMeters != null && ` · ${formatKm(route.totals.remainingDistanceMeters)}`}
            {route.totals.remainingDurationSeconds != null && ` · ${formatMinutes(route.totals.remainingDurationSeconds)}`}
          </p>

          {!route.location.fresh && route.status === 'in_progress' && (
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('notice.needLocation')}</span>
            </div>
          )}

          <div className="mt-3">
            <RouteMap route={route} labels={mapLabels} />
            <p className="mt-1 text-xs text-ink-500">{t('map.note')}</p>
          </div>

          <section className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={shareOnce} loading={busy === 'location'}>
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
              {t('location.share')}
            </Button>
            <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 text-sm">
              <input type="checkbox" checked={liveShare} onChange={(e) => setLiveShare(e.target.checked)} />
              {t('location.keepSharing')}
            </label>
          </section>

          {route.status === 'assigned' && (
            <Button
              className="mt-4 w-full"
              size="lg"
              loading={busy === 'start'}
              onClick={async () => {
                if (await confirmAction(tgRef.current, t('confirm.start'))) act('start', driverApi.start, t('notice.started'));
              }}
            >
              <Play className="h-5 w-5" aria-hidden="true" />
              {t('start')}
            </Button>
          )}

          {next && (
            <section className="mt-4 rounded-2xl border-2 border-orange-600 bg-white p-4" aria-labelledby="next-stop">
              <p id="next-stop" className="text-sm font-semibold text-orange-700">
                {t('nextStop', { n: route.stops.length - pending.length + 1, total: route.stops.length })}
              </p>
              <p className="mt-1 text-lg font-bold text-ink-900">{next.customer.name}</p>
              <p className="mt-1 flex gap-1.5 text-sm text-ink-800">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
                {addressLine(next.customer)}
              </p>
              {next.customer.instructions && <p className="mt-1 text-sm text-ink-700">📝 {next.customer.instructions}</p>}
              <p className={cn('mt-2 text-base font-bold', next.payment?.codAmountPaise ? 'text-red-700' : 'text-brand-800')}>
                {next.payment?.codAmountPaise ? t('collectCash', { amount: formatPrice(next.payment.codAmountPaise) }) : t('paid')}
              </p>
              {next.unreachable && <p className="mt-1 text-sm text-amber-800">⚠️ {t('unreachable')}</p>}

              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" onClick={() => openExternal(tgRef.current, navigateUrl(next.coordinates))} disabled={!next.coordinates}>
                  <Navigation className="h-4 w-4" aria-hidden="true" />
                  {t('navigate')}
                </Button>
                <Button variant="secondary" size="sm" as="a" href={next.customer.phone ? `tel:${next.customer.phone}` : undefined} aria-disabled={!next.customer.phone}>
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  {t('call')}
                </Button>
                <Button
                  size="md"
                  className="col-span-1"
                  loading={busy === `dl:${next.id}`}
                  disabled={route.status !== 'in_progress' || Boolean(busy)}
                  onClick={async () => {
                    if (await confirmAction(tgRef.current, t('confirm.delivered', { name: next.customer.name }))) act(`dl:${next.id}`, () => driverApi.deliver(next.id), t('notice.delivered'));
                  }}
                >
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  {t('delivered')}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  className="border-red-700 text-red-700"
                  disabled={route.status !== 'in_progress' || Boolean(busy)}
                  onClick={() => {
                    setFailFor(next.id);
                    setReason('');
                    setNote('');
                  }}
                >
                  <XCircle className="h-5 w-5" aria-hidden="true" />
                  {t('notDelivered')}
                </Button>
              </div>
              {route.status !== 'in_progress' && <p className="mt-2 text-xs text-ink-600">{t('startFirst')}</p>}

              {failFor === next.id && (
                <form
                  className="mt-3 rounded-xl bg-ink-100/60 p-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!reason || (reason === 'other' && note.trim().length < 3)) return;
                    const ok = await act(`fl:${next.id}`, () => driverApi.fail(next.id, reason, note.trim()), t('notice.failed'));
                    if (ok) setFailFor(null);
                  }}
                >
                  <fieldset>
                    <legend className="text-sm font-semibold text-ink-900">{t('fail.why')}</legend>
                    {REASONS.map((r) => (
                      <label key={r} className="mt-1 flex min-h-10 items-center gap-2 text-sm">
                        <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                        {t(`reasons.${r}`)}
                      </label>
                    ))}
                  </fieldset>
                  <label className="mt-2 block text-sm">
                    {t(reason === 'other' ? 'fail.noteRequired' : 'fail.note')}
                    <textarea className="mt-1 w-full rounded-lg border border-ink-200 p-2" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                  <div className="mt-2 flex gap-2">
                    <Button type="submit" size="sm" className="bg-red-700 hover:bg-red-800" loading={busy === `fl:${next.id}`} disabled={!reason || (reason === 'other' && note.trim().length < 3)}>
                      {t('fail.submit')}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setFailFor(null)}>
                      {t('fail.cancel')}
                    </Button>
                  </div>
                </form>
              )}
            </section>
          )}

          {pending.length > 1 && (
            <section className="mt-4">
              <h2 className="text-sm font-semibold text-ink-700">{t('upcoming')}</h2>
              <ol className="mt-2 space-y-2">
                {pending.slice(1).map((s) => (
                  <li key={s.id} className="rounded-xl bg-white p-3 text-sm">
                    <span className="font-semibold">{s.sequence}. {s.customer.name}</span>
                    <span className="block text-ink-700">{addressLine(s.customer)}</span>
                    {s.payment?.codAmountPaise > 0 && <span className="block text-red-700">{t('collectCash', { amount: formatPrice(s.payment.codAmountPaise) })}</span>}
                    {s.unreachable && <span className="block text-amber-800">⚠️ {t('unreachable')}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {finished.length > 0 && (
            <section className="mt-4">
              <h2 className="text-sm font-semibold text-ink-700">{t('finished')}</h2>
              <ul className="mt-2 space-y-1 text-sm text-ink-700">
                {finished.map((s) => (
                  <li key={s.id}>
                    {s.sequence}. {s.customer.firstName} — {t(`status.${s.status}`)}
                    {s.failureReason ? ` (${t(`reasons.${s.failureReason}`)})` : ''}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell({ children }) {
  return <main className="mx-auto min-h-screen max-w-lg bg-ink-100/40 px-4 pb-10 pt-4">{children}</main>;
}
