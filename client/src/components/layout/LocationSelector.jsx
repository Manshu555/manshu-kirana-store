import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ChevronDown, CircleCheck, Loader2, MapPin, Store, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { get } from '../../api/client.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { Modal } from '../ui/Modal.jsx';
import { Button } from '../ui/Button.jsx';
import { checkPincode, clearLocationCheck, setPickedLocation } from '../../features/store/storeSlice.js';
import { cn } from '../../utils/format.js';

const LocationPicker = lazy(() => import('../location/LocationPicker.jsx'));

export function LocationSelector({ compact = false }) {
  const dispatch = useDispatch();
  const { t } = useTranslation('location');
  const errorText = useErrorText();
  const location = useSelector((s) => s.store.location);
  const settings = useSelector((s) => s.store.settings);
  const check = useSelector((s) => s.store.locationCheck);

  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState(location?.pincode || '');
  const [draftCoords, setDraftCoords] = useState(location?.coordinates || null);
  const [draftDetails, setDraftDetails] = useState(null);
  const [pinStatus, setPinStatus] = useState(null); // { deliverable, area, pincode, distanceKm, radiusKm, code }

  const valid = /^\d{6}$/.test(pin);
  const geofence = settings?.geofence || null;

  useEffect(() => {
    if (!open) return;
    dispatch(clearLocationCheck());
    setPin(location?.pincode || '');
    setDraftCoords(location?.coordinates || null);
    setDraftDetails(
      location?.coordinates
        ? {
            formattedAddress: location.formattedAddress || '',
            pincode: location.pincode || '',
            city: location.city || '',
            line1: location.line1 || '',
          }
        : null,
    );
    setPinStatus(null);
  }, [open, dispatch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatically check delivery availability when user drops/moves the map pin
  useEffect(() => {
    if (!open || !draftCoords) {
      setPinStatus(null);
      return undefined;
    }
    let alive = true;
    if (geofence?.active) {
      get('/delivery/check-location', { params: { lat: draftCoords.lat, lng: draftCoords.lng } })
        .then((res) => {
          if (alive) setPinStatus(res);
        })
        .catch(() => {
          if (alive) setPinStatus(null);
        });
    } else if (/^\d{6}$/.test(draftDetails?.pincode || '')) {
      get('/delivery/check', { params: { pincode: draftDetails.pincode } })
        .then((res) => {
          if (alive) setPinStatus(res);
        })
        .catch(() => {
          if (alive) setPinStatus(null);
        });
    } else {
      setPinStatus(null);
    }
    return () => {
      alive = false;
    };
  }, [open, draftCoords?.lat, draftCoords?.lng, draftDetails?.pincode, geofence?.active]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMapChange = useCallback((coords, details) => {
    setDraftCoords(coords);
    if (details) {
      setDraftDetails(details);
      if (details.pincode) setPin(details.pincode);
    } else {
      setDraftDetails((prev) => (prev ? null : prev));
    }
  }, []);

  const confirmPinnedLocation = () => {
    if (!draftCoords) return;
    const resolvedPin = draftDetails?.pincode || pinStatus?.pincode || (valid ? pin : '') || '';
    const areaLabel =
      draftDetails?.line1 ||
      draftDetails?.city ||
      pinStatus?.area ||
      resolvedPin ||
      t('map.pinnedSpot');
    const deliverable =
      pinStatus?.deliverable != null
        ? pinStatus.deliverable
        : !geofence?.active && settings?.deliveryAreas?.some((a) => a.pincode === resolvedPin);

    dispatch(
      setPickedLocation({
        pincode: resolvedPin,
        area: areaLabel,
        deliverable: Boolean(deliverable),
        coordinates: draftCoords,
        formattedAddress: draftDetails?.formattedAddress || '',
        line1: draftDetails?.line1 || '',
        city: draftDetails?.city || '',
        distanceKm: pinStatus?.distanceKm ?? null,
      }),
    );
    setOpen(false);
  };

  const shortLabel = location
    ? compact
      ? location.pincode || location.area
      : location.deliverable
        ? location.area || location.pincode
        : location.pincode
          ? t('nav:pickupOnly', { pincode: location.pincode })
          : location.area || t('nav:selectPincode')
    : t('nav:selectPincode');

  const draftHeadline =
    draftDetails?.line1 || draftDetails?.city || draftDetails?.pincode || t('map.pinnedSpot');

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'group flex min-w-0 items-center gap-2 rounded-xl text-left transition hover:bg-ink-100/70',
          compact ? 'min-h-11 px-1.5 py-1' : 'min-h-12 px-2.5 py-1.5',
        )}
      >
        <MapPin className={cn('shrink-0 text-brand-700', compact ? 'h-4 w-4' : 'h-5 w-5')} aria-hidden="true" />
        <span className="min-w-0">
          <span className={compact ? 'sr-only' : 'block text-xs font-medium leading-tight text-ink-600'}>{t('nav:deliverTo')} </span>
          <span className="flex items-center gap-0.5 text-sm font-bold leading-tight text-ink-900">
            <span className="max-w-[96px] truncate sm:max-w-[140px] lg:max-w-[180px]">{shortLabel}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 group-hover:text-ink-700" aria-hidden="true" />
            <span className="sr-only">, {t('nav:change')}</span>
          </span>
        </span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={t('title')} className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <p className="text-sm text-ink-600">{t('intro')}</p>

        <div className="mt-4">
          <Suspense
            fallback={
              <div className="grid h-56 place-items-center rounded-2xl border border-ink-200 bg-ink-50">
                <Loader2 className="h-6 w-6 animate-spin text-brand-700" aria-label={t('map.locating')} />
              </div>
            }
          >
            <LocationPicker
              value={draftCoords}
              onChange={handleMapChange}
              geofence={geofence}
              pinMode="center"
              mapHeightClass="h-56 sm:h-64"
            />
          </Suspense>
        </div>

        {draftCoords && (
          <div className="mt-4 space-y-3 rounded-2xl border border-ink-200 bg-ink-50/70 p-3.5">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ink-900">{draftHeadline}</p>
                <p className="mt-0.5 text-xs text-ink-600">
                  {draftDetails?.formattedAddress || t('map.findingAddress')}
                </p>
              </div>
            </div>

            {pinStatus && (
              <p
                role="status"
                className={cn(
                  'flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-semibold',
                  pinStatus.deliverable ? 'bg-brand-50 text-brand-800' : 'bg-saffron-50 text-ink-900',
                )}
              >
                {pinStatus.deliverable ? (
                  <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {pinStatus.distanceKm != null
                    ? t(pinStatus.deliverable ? 'map.deliverableCoordsRadius' : 'map.outsideCoords', {
                        distance: pinStatus.distanceKm,
                        radius: pinStatus.radiusKm ?? geofence?.radiusKm ?? 10,
                      })
                    : t(pinStatus.code || (pinStatus.deliverable ? 'DELIVERABLE' : 'NOT_SERVED'), {
                        area: pinStatus.area,
                        pincode: pinStatus.pincode,
                        radiusKm: pinStatus.radiusKm,
                        defaultValue: pinStatus.message,
                      })}
                </span>
              </p>
            )}

            <Button type="button" size="lg" className="w-full" onClick={confirmPinnedLocation}>
              {t('map.confirmLocation')}
            </Button>
          </div>
        )}

        <div className="mt-5 border-t border-ink-200 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{t('orCheckPincode')}</p>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) dispatch(checkPincode(pin));
            }}
          >
            <input
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder={t('placeholder')}
              aria-label={t('pincode')}
              className="h-12 min-w-0 flex-1 rounded-xl border border-ink-300 px-3.5 text-base tracking-widest tabular focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
            />
            <Button type="submit" size="lg" disabled={!valid} loading={check.status === 'loading'}>
              {t('check')}
            </Button>
          </form>

          {check.status === 'failed' && <p className="mt-3 text-sm text-red-700" role="alert">{errorText(check.error)}</p>}
          {check.result && (
            <div
              className={cn(
                'mt-3 flex gap-3 rounded-2xl p-3.5 text-sm',
                check.result.deliverable ? 'bg-brand-50 text-brand-800' : 'bg-saffron-50 text-ink-900',
              )}
              role="status"
            >
              {check.result.deliverable ? (
                <CircleCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold">
                  {t(check.result.code || (check.result.deliverable ? 'DELIVERABLE' : 'NOT_SERVED'), {
                    area: check.result.area,
                    pincode: check.result.pincode,
                    radiusKm: check.result.radiusKm,
                    defaultValue: check.result.message,
                  })}
                </p>
                {check.result.deliverable && (
                  <Button size="sm" className="mt-3" onClick={() => setOpen(false)}>
                    {t('common:startShopping')}
                  </Button>
                )}
              </div>
            </div>
          )}

          {settings?.deliveryAreas?.length > 0 && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-ink-500">{t('areas')}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {settings.deliveryAreas.map((a) => (
                  <button
                    key={a.pincode}
                    type="button"
                    onClick={() => {
                      setPin(a.pincode);
                      dispatch(checkPincode(a.pincode));
                    }}
                    className="min-h-11 rounded-full border border-ink-200 px-4 text-sm font-medium text-ink-700 hover:border-brand-400 hover:bg-brand-50"
                  >
                    {a.pincode}
                  </button>
                ))}
              </div>
            </div>
          )}

          {settings?.pickupEnabled && (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-ink-100/60 p-3 text-sm text-ink-700">
              <Store className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
              {t('pickupHint')}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
