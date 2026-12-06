import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PauseCircle, PlayCircle, Plus, Save, Trash2 } from 'lucide-react';
import { get, post, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useAdminToast } from './AdminToast.jsx';
import { paiseToRupeeStr, parseRupees } from './rupees.js';
import { LocationPicker } from '../../components/location/LocationPicker.jsx';

export default function SettingsPage() {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();

  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [s, setS] = useState(null);
  const [pincodesText, setPincodesText] = useState('');
  const [feeStr, setFeeStr] = useState('0');
  const [freeAboveStr, setFreeAboveStr] = useState('0');
  const [minOrderStr, setMinOrderStr] = useState('0');
  const [codMaxStr, setCodMaxStr] = useState('0');
  const [kmRateStr, setKmRateStr] = useState('5');
  const [hourRateStr, setHourRateStr] = useState('0');
  const [saving, setSaving] = useState(false);

  const applyLoaded = (data) => {
    setS(data);
    setFeeStr(paiseToRupeeStr(data.deliveryFee));
    setFreeAboveStr(paiseToRupeeStr(data.freeDeliveryAbove));
    setMinOrderStr(paiseToRupeeStr(data.minOrderAmount));
    setCodMaxStr(paiseToRupeeStr(data.codMaxAmount));
    setKmRateStr(paiseToRupeeStr(data.routing?.costPerKmPaise ?? 500));
    setHourRateStr(paiseToRupeeStr(data.routing?.costPerHourPaise ?? 0));
    setPincodesText(
      (data.deliveryPincodes || [])
        .map((p) => `${p.pincode}${p.area ? `, ${p.area}` : ''}${p.fee != null ? `, ${paiseToRupeeStr(p.fee)}` : ''}`)
        .join('\n'),
    );
  };

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const res = await get('/admin/settings');
      applyLoaded(res.settings);
      setStatus('ready');
    } catch (err) {
      setError(err);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('settings.title') });
    load();
  }, [t, load]);

  const togglePause = async () => {
    try {
      const res = s.ordersPaused
        ? await post('/admin/store/resume', {})
        : await post('/admin/store/pause', { message: s.pauseMessage, messageHi: s.pauseMessageHi });
      applyLoaded(res.settings);
      toast(t(s.ordersPaused ? 'settings.toastResumed' : 'settings.toastPaused'));
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const changeMode = async (mode) => {
    try {
      const res = await put('/admin/store/mode', { mode });
      applyLoaded(res.settings);
      toast(t('settings.toastMode'));
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const deliveryFee = parseRupees(feeStr || '0');
    const freeDeliveryAbove = parseRupees(freeAboveStr || '0');
    const minOrderAmount = parseRupees(minOrderStr || '0');
    const codMaxAmount = parseRupees(codMaxStr || '0');
    const costPerKmPaise = parseRupees(kmRateStr || '0');
    const costPerHourPaise = parseRupees(hourRateStr || '0');
    if ([deliveryFee, freeDeliveryAbove, minOrderAmount, codMaxAmount, costPerKmPaise, costPerHourPaise].some((x) => x === null)) {
      toast(t('errors:VALIDATION_FAILED'), 'error');
      return;
    }

    const deliveryPincodes = pincodesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [pin, area = '', feeRaw = ''] = line.split(',').map((x) => x.trim());
        return {
          pincode: pin,
          area,
          fee: feeRaw ? parseRupees(feeRaw) : null,
          isActive: true,
        };
      });

    setSaving(true);
    try {
      const payload = {
        storeName: s.storeName,
        tagline: s.tagline,
        storeNameHi: s.storeNameHi,
        taglineHi: s.taglineHi,
        defaultLanguage: s.defaultLanguage,
        showFirstVisitLanguagePrompt: s.showFirstVisitLanguagePrompt,
        showSecondLanguageOnTiles: s.showSecondLanguageOnTiles,
        contactPhone: s.contactPhone,
        whatsappNumber: s.whatsappNumber,
        email: s.email,
        address: s.address,
        city: s.city,
        mapLink: s.mapLink,
        mode: s.mode,
        ordersPaused: s.ordersPaused,
        pauseMessage: s.pauseMessage,
        pauseMessageHi: s.pauseMessageHi,
        businessHours: s.businessHours,
        deliveryEnabled: s.deliveryEnabled,
        storeCoordinates: s.storeCoordinates || null,
        deliveryRadiusKm: Number(s.deliveryRadiusKm) || 10,
        geofenceEnabled: s.geofenceEnabled !== false,
        acceptOrdersWhenClosed: s.acceptOrdersWhenClosed,
        deliveryWindows: s.deliveryWindows,
        maxDaysAhead: Number(s.maxDaysAhead) || 2,
        deliveryFee,
        freeDeliveryAbove,
        minOrderAmount,
        deliveryPincodes,
        pickupEnabled: s.pickupEnabled,
        pickupAddress: s.pickupAddress,
        pickupInstructions: s.pickupInstructions,
        pickupInstructionsHi: s.pickupInstructionsHi,
        pickupWindows: s.pickupWindows,
        codEnabled: s.codEnabled,
        codMaxAmount,
        onlinePaymentEnabled: s.onlinePaymentEnabled,
        paymentTimeoutMinutes: Number(s.paymentTimeoutMinutes) || 30,
        upiId: s.upiId || '',
        upiPayeeName: s.upiPayeeName || '',
        upiQrUrl: s.upiQrUrl || '',
        defaultLowStockThreshold: Number(s.defaultLowStockThreshold) || 5,
        hindiFuzzySearchEnabled: s.hindiFuzzySearchEnabled,
        routing: {
          objective: s.routing?.objective || 'duration',
          costPerKmPaise,
          costPerHourPaise,
          staleLocationMinutes: Math.min(120, Math.max(1, Math.round(Number(s.routing?.staleLocationMinutes) || 10))),
        },
      };
      const res = await put('/admin/settings', payload);
      applyLoaded(res.settings);
      toast(t('settings.toastSaved'));
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') return <Skeleton className="h-48 rounded-2xl" />;
  if (status === 'error') return <ErrorState message={`${t('settings.loadFailed')} ${errorText(error)}`} onRetry={load} />;
  if (!s) return null;

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('settings.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('settings.subtitle')}</p>
        </div>
        <Button type="submit" loading={saving}>
          <Save className="h-5 w-5" aria-hidden="true" />
          {t('settings.save')}
        </Button>
      </div>

      {/* Live Operations */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.opsTitle')}</h2>
        {s.ordersPaused && (
          <p className="rounded-xl bg-saffron-100 px-3 py-2 text-sm font-bold text-ink-900">{t('settings.pausedBanner')}</p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.modeLabel')}</span>
            <select
              value={s.mode}
              onChange={(e) => changeMode(e.target.value)}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
            >
              <option value="auto">{t('settings.modes.auto')}</option>
              <option value="force_open">{t('settings.modes.force_open')}</option>
              <option value="force_closed">{t('settings.modes.force_closed')}</option>
            </select>
          </label>
          <Button type="button" variant="secondary" onClick={togglePause}>
            {s.ordersPaused ? <PlayCircle className="h-5 w-5 text-brand-700" /> : <PauseCircle className="h-5 w-5 text-saffron-700" />}
            {t(s.ordersPaused ? 'settings.resumeBtn' : 'settings.pauseBtn')}
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pauseMessageEn')}</span>
            <input
              type="text"
              value={s.pauseMessage}
              onChange={(e) => setS({ ...s, pauseMessage: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pauseMessageHi')}</span>
            <input
              type="text"
              value={s.pauseMessageHi}
              onChange={(e) => setS({ ...s, pauseMessageHi: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
        </div>
      </section>

      {/* Identity */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.identityTitle')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['storeName', s.storeName],
            ['storeNameHi', s.storeNameHi],
            ['contactPhone', s.contactPhone],
            ['whatsappNumber', s.whatsappNumber],
            ['email', s.email],
            ['city', s.city],
            ['address', s.address],
          ].map(([field, val]) => (
            <label key={field} className="block">
              <span className="mb-1 block text-xs font-semibold text-ink-700">{t(`settings.${field}`)}</span>
              <input
                type="text"
                value={val || ''}
                onChange={(e) => setS({ ...s, [field]: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
              />
            </label>
          ))}
        </div>
      </section>

      {/* Delivery area (geofence) — saved through the admin-only settings API */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.geo.title')}</h2>
        <p className="text-sm text-ink-600">{t('settings.geo.intro')}</p>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={s.geofenceEnabled !== false}
            onChange={(e) => setS({ ...s, geofenceEnabled: e.target.checked })}
            className="h-5 w-5 accent-brand-700"
          />
          {t('settings.geo.enabled')}
        </label>
        <label className="block max-w-xs">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.geo.radius')}</span>
          <input
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            value={s.deliveryRadiusKm ?? 10}
            onChange={(e) => setS({ ...s, deliveryRadiusKm: e.target.value })}
            className="h-11 w-full rounded-xl border border-ink-300 px-3 text-base"
          />
        </label>
        <LocationPicker
          mode="store"
          value={s.storeCoordinates}
          radiusKm={Number(s.deliveryRadiusKm) || 10}
          onChange={(coords) => setS((prev) => ({ ...prev, storeCoordinates: coords }))}
          geofence={null}
        />
        {s.storeCoordinates ? (
          <p className="text-sm text-ink-700">
            {t('settings.geo.pinned', { lat: s.storeCoordinates.lat, lng: s.storeCoordinates.lng })}{' '}
            <a
              className="font-semibold text-brand-800 underline"
              href={`https://www.openstreetmap.org/?mlat=${s.storeCoordinates.lat}&mlon=${s.storeCoordinates.lng}#map=18/${s.storeCoordinates.lat}/${s.storeCoordinates.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              {t('settings.geo.check')}
            </a>
          </p>
        ) : (
          <p className="text-sm font-semibold text-saffron-900">{t('settings.geo.notSet')}</p>
        )}
      </section>

      {/* Delivery routes (route planning and driver tracking) */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4" aria-labelledby="settings-routing">
        <h2 id="settings-routing" className="text-lg font-extrabold text-ink-900">{t('settings.routing.title')}</h2>
        <p className="text-sm text-ink-600">{t('settings.routing.hint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.routing.objective')}</span>
            <select
              value={s.routing?.objective || 'duration'}
              onChange={(e) => setS({ ...s, routing: { ...s.routing, objective: e.target.value } })}
              className="h-11 w-full rounded-xl border border-ink-300 bg-white px-3 text-base"
            >
              {['duration', 'distance', 'cost'].map((o) => (
                <option key={o} value={o}>
                  {t(`routes.objectives.${o}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.routing.staleMinutes')}</span>
            <input
              type="number"
              min={1}
              max={120}
              step={1}
              value={s.routing?.staleLocationMinutes ?? 10}
              onChange={(e) => setS({ ...s, routing: { ...s.routing, staleLocationMinutes: e.target.value } })}
              className="h-11 w-full rounded-xl border border-ink-300 px-3 text-base"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.routing.costPerKm')}</span>
            <input inputMode="decimal" value={kmRateStr} onChange={(e) => setKmRateStr(e.target.value)} className="h-11 w-full rounded-xl border border-ink-300 px-3 text-base" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.routing.costPerHour')}</span>
            <input inputMode="decimal" value={hourRateStr} onChange={(e) => setHourRateStr(e.target.value)} className="h-11 w-full rounded-xl border border-ink-300 px-3 text-base" />
          </label>
        </div>
      </section>

      {/* Delivery & Charges */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.chargesTitle')}</h2>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={s.deliveryEnabled}
              onChange={(e) => setS({ ...s, deliveryEnabled: e.target.checked })}
              className="h-5 w-5 accent-brand-700"
            />
            {t('settings.deliveryEnabled')}
          </label>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={s.acceptOrdersWhenClosed}
              onChange={(e) => setS({ ...s, acceptOrdersWhenClosed: e.target.checked })}
              className="h-5 w-5 accent-brand-700"
            />
            {t('settings.acceptOrdersWhenClosed')}
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.deliveryFee')}</span>
            <input type="text" value={feeStr} onChange={(e) => setFeeStr(e.target.value)} className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.freeDeliveryAbove')}</span>
            <input type="text" value={freeAboveStr} onChange={(e) => setFreeAboveStr(e.target.value)} className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.minOrderAmount')}</span>
            <input type="text" value={minOrderStr} onChange={(e) => setMinOrderStr(e.target.value)} className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.maxDaysAhead')}</span>
            <input
              type="number"
              min="0"
              max="7"
              value={s.maxDaysAhead}
              onChange={(e) => setS({ ...s, maxDaysAhead: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pincodesLabel')}</span>
          <textarea
            rows={3}
            value={pincodesText}
            onChange={(e) => setPincodesText(e.target.value)}
            className="w-full rounded-xl border border-ink-200 p-3 text-sm font-mono"
          />
        </label>
      </section>

      {/* Delivery Windows */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-ink-900">{t('settings.windowsTitle')}</h2>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              setS({
                ...s,
                deliveryWindows: [
                  ...(s.deliveryWindows || []),
                  {
                    id: `win-${Date.now().toString(36)}`,
                    label: '5:00–8:00 PM',
                    start: '17:00',
                    end: '20:00',
                    days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
                    cutoffMinutes: 60,
                    capacity: 30,
                    isActive: true,
                  },
                ],
              })
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('settings.addWindow')}
          </Button>
        </div>
        {(s.deliveryWindows || []).map((w, idx) => (
          <div key={w.id || idx} className="grid gap-2 rounded-xl border border-ink-200 p-3 sm:grid-cols-5">
            <input
              type="text"
              value={w.label}
              onChange={(e) =>
                setS({
                  ...s,
                  deliveryWindows: s.deliveryWindows.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                })
              }
              className="min-h-11 rounded-xl border border-ink-200 px-3 text-sm sm:col-span-2"
            />
            <input
              type="time"
              value={w.start}
              onChange={(e) =>
                setS({
                  ...s,
                  deliveryWindows: s.deliveryWindows.map((x, i) => (i === idx ? { ...x, start: e.target.value } : x)),
                })
              }
              className="min-h-11 rounded-xl border border-ink-200 px-2 text-sm"
            />
            <input
              type="time"
              value={w.end}
              onChange={(e) =>
                setS({
                  ...s,
                  deliveryWindows: s.deliveryWindows.map((x, i) => (i === idx ? { ...x, end: e.target.value } : x)),
                })
              }
              className="min-h-11 rounded-xl border border-ink-200 px-2 text-sm"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setS({ ...s, deliveryWindows: s.deliveryWindows.filter((_, i) => i !== idx) })}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('settings.remove')}
            </Button>
          </div>
        ))}
      </section>

      {/* Pickup & Payments */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.pickupTitle')}</h2>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={s.pickupEnabled}
              onChange={(e) => setS({ ...s, pickupEnabled: e.target.checked })}
              className="h-5 w-5 accent-brand-700"
            />
            {t('settings.pickupEnabled')}
          </label>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={s.codEnabled}
              onChange={(e) => setS({ ...s, codEnabled: e.target.checked })}
              className="h-5 w-5 accent-brand-700"
            />
            {t('settings.codEnabled')}
          </label>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={s.onlinePaymentEnabled}
              onChange={(e) => setS({ ...s, onlinePaymentEnabled: e.target.checked })}
              className="h-5 w-5 accent-brand-700"
            />
            {t('settings.onlinePaymentEnabled')}
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pickupAddress')}</span>
            <input
              type="text"
              value={s.pickupAddress || ''}
              onChange={(e) => setS({ ...s, pickupAddress: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.codMaxAmount')}</span>
            <input type="text" value={codMaxStr} onChange={(e) => setCodMaxStr(e.target.value)} className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pickupInstructions')}</span>
            <input
              type="text"
              value={s.pickupInstructions || ''}
              onChange={(e) => setS({ ...s, pickupInstructions: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.pickupInstructionsHi')}</span>
            <input
              type="text"
              value={s.pickupInstructionsHi || ''}
              onChange={(e) => setS({ ...s, pickupInstructionsHi: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.upiId')}</span>
            <input
              type="text"
              placeholder="e.g. 9907857157@ybl"
              value={s.upiId || ''}
              onChange={(e) => setS({ ...s, upiId: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.upiPayeeName')}</span>
            <input
              type="text"
              value={s.upiPayeeName || ''}
              onChange={(e) => setS({ ...s, upiPayeeName: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.upiQrUrl')}</span>
            <input
              type="text"
              placeholder="https://..."
              value={s.upiQrUrl || ''}
              onChange={(e) => setS({ ...s, upiQrUrl: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
        </div>
      </section>

      {/* Weekly Hours */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('settings.hoursTitle')}</h2>
        <div className="space-y-2">
          {(s.businessHours || []).map((h, idx) => (
            <div key={h.day} className="flex flex-wrap items-center gap-3">
              <span className="w-12 text-sm font-bold uppercase text-ink-700">{h.day}</span>
              <input
                type="time"
                value={h.open}
                disabled={h.closed}
                onChange={(e) =>
                  setS({
                    ...s,
                    businessHours: s.businessHours.map((x, i) => (i === idx ? { ...x, open: e.target.value } : x)),
                  })
                }
                className="min-h-11 rounded-xl border border-ink-200 px-2 text-sm"
              />
              <input
                type="time"
                value={h.close}
                disabled={h.closed}
                onChange={(e) =>
                  setS({
                    ...s,
                    businessHours: s.businessHours.map((x, i) => (i === idx ? { ...x, close: e.target.value } : x)),
                  })
                }
                className="min-h-11 rounded-xl border border-ink-200 px-2 text-sm"
              />
              <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={h.closed}
                  onChange={(e) =>
                    setS({
                      ...s,
                      businessHours: s.businessHours.map((x, i) => (i === idx ? { ...x, closed: e.target.checked } : x)),
                    })
                  }
                  className="h-5 w-5 accent-brand-700"
                />
                {t('settings.closed')}
              </label>
            </div>
          ))}
        </div>
      </section>
    </form>
  );
}
