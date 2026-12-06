import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Crosshair, Loader2, MapPin, Search, Store, TriangleAlert } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { distanceMeters, isValidCoordinates, isWithinRadius, metersToKm } from '@mks/shared/geo';
import { get } from '../../api/client.js';
import { Button } from '../ui/Button.jsx';
import { cn } from '../../utils/format.js';
import { reverseGeocode, searchPlaces } from './geocode.js';

const GPS_TIMEOUT_MS = 15_000;
const POOR_ACCURACY_M = 150;
const DEFAULT_CENTER = { lat: 22.088, lng: 81.946 }; // Jarhagaon, Mungeli District, Chhattisgarh (until a store pin exists)
const round6 = (n) => Math.round(n * 1e6) / 1e6;

const pinIcon = (color, label) =>
  L.divIcon({
    className: '',
    html: `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;background:${color};transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div><span class="sr-only">${label}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });

/**
 * Map for choosing a delivery (or store) location: GPS, address search, tap or drag the pin.
 *
 * Customer mode shows the store, the delivery circle and a live in/out check. The check shown here is a
 * preview: the server recomputes the distance from the saved pin when the order is placed.
 *
 * @param {{lat:number,lng:number}|null} value
 * @param {(coords, details) => void} onChange  details: { formattedAddress, pincode, city, line1 } from reverse geocoding
 * @param {{active:boolean, radiusKm:number, store:{lat,lng}|null}} geofence
 * @param {'customer'|'store'} mode
 * @param {'marker'|'center'} pinMode  'center' shows a Swiggy-style fixed center pin and updates when panning or tapping
 * @param {string} mapHeightClass
 */
export function LocationPicker({
  value,
  onChange,
  geofence,
  mode = 'customer',
  radiusKm: radiusOverride,
  pinMode = 'marker',
  mapHeightClass = 'h-72 sm:h-80',
}) {
  const { t, i18n } = useTranslation('location');
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const pinRef = useRef(null);
  const circleRef = useRef(null);
  const storeRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [gps, setGps] = useState({ status: 'idle', accuracy: null, error: null });
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [check, setCheck] = useState(null);

  const store = geofence?.store && isValidCoordinates(geofence.store) ? geofence.store : null;
  const radiusKm = radiusOverride ?? geofence?.radiusKm ?? 10;
  const circleCenter = mode === 'store' ? value : store;

  const setPoint = useCallback(
    async (coords, { pan = true, details = null } = {}) => {
      const c = { lat: round6(coords.lat), lng: round6(coords.lng) };
      if (pan && mapRef.current) mapRef.current.setView([c.lat, c.lng], Math.max(mapRef.current.getZoom(), 16));
      onChangeRef.current(c, details);
      if (details) return;
      const found = await reverseGeocode(c, i18n.language).catch(() => null);
      if (found) onChangeRef.current(c, found);
    },
    [i18n.language],
  );

  // Create the map once
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return undefined;
    const start = value || store || DEFAULT_CENTER;
    const initialZoom = value ? 16 : store ? 13 : pinMode === 'center' ? 13 : 7;
    const map = L.map(mapEl.current, { zoomControl: true, attributionControl: true }).setView([start.lat, start.lng], initialZoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('click', (e) => setPoint({ lat: e.latlng.lat, lng: e.latlng.lng }, { pan: pinMode === 'center' }));
    if (pinMode === 'center') {
      map.on('dragstart', () => setDragging(true));
      map.on('dragend', () => {
        setDragging(false);
        const center = map.getCenter();
        setPoint({ lat: center.lat, lng: center.lng }, { pan: false });
      });
    }
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      pinRef.current = null;
      circleRef.current = null;
      storeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Store marker + delivery circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (mode === 'customer') {
      if (store && !storeRef.current) {
        storeRef.current = L.marker([store.lat, store.lng], { icon: pinIcon('#b45309', t('map.store')), keyboard: false })
          .addTo(map)
          .bindTooltip(t('map.store'));
      } else if (store) storeRef.current.setLatLng([store.lat, store.lng]);
    }
    if (circleCenter && (mode === 'store' || geofence?.active)) {
      const opts = { radius: radiusKm * 1000, color: '#15803d', weight: 2, fillColor: '#22c55e', fillOpacity: 0.08 };
      if (!circleRef.current) circleRef.current = L.circle([circleCenter.lat, circleCenter.lng], opts).addTo(map);
      else {
        circleRef.current.setLatLng([circleCenter.lat, circleCenter.lng]);
        circleRef.current.setRadius(radiusKm * 1000);
      }
    } else if (circleRef.current) {
      circleRef.current.remove();
      circleRef.current = null;
    }
  }, [store?.lat, store?.lng, circleCenter?.lat, circleCenter?.lng, radiusKm, geofence?.active, mode, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draggable pin for the chosen location (skipped in fixed center-pin mode)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pinMode === 'center' || !value) {
      if (pinRef.current) {
        pinRef.current.remove();
        pinRef.current = null;
      }
      return;
    }
    const label = mode === 'store' ? t('map.store') : t('map.you');
    if (!pinRef.current) {
      pinRef.current = L.marker([value.lat, value.lng], {
        icon: pinIcon(mode === 'store' ? '#b45309' : '#1d4ed8', label),
        draggable: true,
        autoPan: true,
        title: label,
      }).addTo(map);
      pinRef.current.on('dragend', () => {
        const p = pinRef.current.getLatLng();
        setPoint({ lat: p.lat, lng: p.lng }, { pan: false });
      });
    } else {
      pinRef.current.setLatLng([value.lat, value.lng]);
    }
  }, [value?.lat, value?.lng, mode, pinMode, setPoint, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Server preview of the delivery check (the order is checked again on the server)
  useEffect(() => {
    if (mode !== 'customer' || !value || !geofence?.active) {
      setCheck(null);
      return undefined;
    }
    let alive = true;
    const id = setTimeout(() => {
      get('/delivery/check-location', { params: { lat: value.lat, lng: value.lng } })
        .then((d) => alive && setCheck(d))
        .catch(() => alive && setCheck(null));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [value?.lat, value?.lng, geofence?.active, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const useGps = () => {
    if (!('geolocation' in navigator)) {
      setGps({ status: 'error', accuracy: null, error: 'unsupported' });
      return;
    }
    if (!window.isSecureContext) {
      setGps({ status: 'error', accuracy: null, error: 'insecure' });
      return;
    }
    setGps({ status: 'locating', accuracy: null, error: null });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const c = { lat: latitude, lng: longitude };
        if (!isValidCoordinates(c)) {
          setGps({ status: 'error', accuracy: null, error: 'unavailable' });
          return;
        }
        setGps({ status: 'done', accuracy: Math.round(accuracy), error: null });
        setPoint(c);
      },
      (err) => {
        const error = err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable';
        setGps({ status: 'error', accuracy: null, error });
      },
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 30_000 },
    );
  };

  const runSearch = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (q.length < 3) return;
    setSearching(true);
    setSearchError(null);
    try {
      const list = await searchPlaces(q, { near: store || value, lang: i18n.language });
      setResults(list);
    } catch {
      setSearchError('failed');
      setResults(null);
    } finally {
      setSearching(false);
    }
  };

  // Local estimate used only while the server preview loads
  const localM = value && store ? distanceMeters(store, value) : null;
  const shown = check?.distanceKm ?? (localM != null ? metersToKm(localM) : null);
  const inside = check ? check.deliverable : localM != null ? isWithinRadius(localM, radiusKm) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={useGps} disabled={gps.status === 'locating'}>
          {gps.status === 'locating' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Crosshair className="h-4 w-4" aria-hidden="true" />
          )}
          {gps.status === 'locating' ? t('map.locating') : mode === 'store' ? t('map.useShopGps') : t('map.useGps')}
        </Button>
        {pinMode === 'center' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              const center = mapRef.current?.getCenter();
              if (center) setPoint({ lat: center.lat, lng: center.lng }, { pan: false });
            }}
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {t('map.useCenterPin')}
          </Button>
        )}
      </div>

      {gps.status === 'error' && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-saffron-50 px-3 py-2 text-sm font-medium text-saffron-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t(`map.gpsError.${gps.error}`)}</span>
        </p>
      )}
      {gps.status === 'done' && gps.accuracy > POOR_ACCURACY_M && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-saffron-50 px-3 py-2 text-sm font-medium text-saffron-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('map.lowAccuracy', { meters: gps.accuracy })}</span>
        </p>
      )}

      <div className="flex gap-2" role="search">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Inside the address <form>: Enter must search, not submit the address
            if (e.key === 'Enter') runSearch(e);
          }}
          placeholder={t('map.searchPlaceholder')}
          aria-label={t('map.search')}
          className="h-11 min-w-0 flex-1 rounded-xl border border-ink-300 px-3.5 text-base focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        <Button type="button" variant="secondary" size="sm" onClick={runSearch} loading={searching} disabled={query.trim().length < 3}>
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">{t('map.search')}</span>
        </Button>
      </div>
      {searchError && <p className="text-sm text-red-700" role="alert">{t('map.searchFailed')}</p>}
      {results && (
        <ul className="max-h-48 divide-y divide-ink-100 overflow-auto rounded-xl border border-ink-200 bg-white text-sm" aria-label={t('map.results')}>
          {results.length === 0 && <li className="px-3 py-2 text-ink-600">{t('map.noResults')}</li>}
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-ink-50 focus:bg-ink-50 focus:outline-none"
                onClick={() => {
                  setResults(null);
                  setPoint(r.coords, { details: r.details });
                }}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="relative">
        <div
          ref={mapEl}
          className={cn('z-0 w-full overflow-hidden rounded-2xl border border-ink-200', mapHeightClass)}
          role="application"
          aria-label={mode === 'store' ? t('map.storeMapLabel') : t('map.mapLabel')}
        />
        {pinMode === 'center' && (
          <div className="pointer-events-none absolute inset-0 z-[400] grid place-items-center">
            <div className="relative h-0 w-0">
              <span className="absolute bottom-11 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-900/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-md">
                {dragging ? t('map.locating') : value ? t('map.dragToAdjust') : t('map.moveMapToPin')}
              </span>
              <div
                className={cn(
                  'absolute bottom-0 left-1/2 -translate-x-1/2 transition-transform duration-150',
                  dragging ? '-translate-y-2.5 scale-110' : 'translate-y-0',
                )}
              >
                <MapPin className="h-10 w-10 fill-brand-700 text-white drop-shadow-[0_4px_6px_rgba(0,0,0,0.4)]" aria-hidden="true" />
              </div>
              <span
                className={cn(
                  'absolute left-1/2 top-0 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-900/40 blur-[1px] transition-all duration-150',
                  dragging ? 'w-3.5 opacity-60' : 'w-2.5 opacity-95',
                )}
              />
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-ink-500">{mode === 'store' ? t('map.storeHint') : t('map.hint')}</p>

      {mode === 'customer' && value && geofence?.active && shown != null && (
        <p
          role="status"
          className={cn(
            'flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-semibold',
            inside ? 'bg-brand-50 text-brand-800' : 'bg-red-50 text-red-800',
          )}
        >
          {inside ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {inside
              ? t('map.inside', { distance: shown, radius: radiusKm })
              : t('map.outside', { distance: shown, radius: radiusKm })}
          </span>
        </p>
      )}
      {mode === 'customer' && !geofence?.active && (
        <p className="flex items-start gap-2 text-xs text-ink-500">
          <Store className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('map.noStorePin')}</span>
        </p>
      )}
    </div>
  );
}

export default LocationPicker;
