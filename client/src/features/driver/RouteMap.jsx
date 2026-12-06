import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const COLORS = { pending: '#176B2E', next: '#C2410C', delivered: '#64748B', failed: '#B91C1C', cancelled: '#94A3B8' };

function numberIcon(n, color, big) {
  const size = big ? 34 : 28;
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};color:#fff;font:700 ${big ? 15 : 13}px/1 system-ui;display:grid;place-items:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${Number(n) || ''}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}
const dotIcon = (color) =>
  L.divIcon({ className: '', html: `<div style="width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 2px ${color}55"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });

/**
 * Route overview: store, driver, numbered stops. The dashed line shows the visiting order only,
 * not the road (turn-by-turn comes from Google Maps).
 */
export function RouteMap({ route, labels }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef(null);

  useEffect(() => {
    if (!el.current || map.current) return undefined;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !route) return;
    const g = layer.current;
    g.clearLayers();
    const points = [];
    const pending = route.stops.filter((s) => s.status === 'pending').sort((a, b) => a.sequence - b.sequence);
    const nextId = pending[0]?.id;
    if (route.depot) {
      L.marker([route.depot.lat, route.depot.lng], { icon: dotIcon('#1D4ED8'), title: labels.store }).addTo(g);
      points.push([route.depot.lat, route.depot.lng]);
    }
    const here = route.location?.coordinates;
    if (here) {
      L.marker([here.lat, here.lng], { icon: dotIcon(route.location.fresh ? '#C2410C' : '#94A3B8'), title: labels.you, zIndexOffset: 1000 }).addTo(g);
      points.push([here.lat, here.lng]);
    }
    for (const s of route.stops) {
      if (!s.coordinates) continue;
      const color = s.id === nextId ? COLORS.next : COLORS[s.status] || COLORS.pending;
      L.marker([s.coordinates.lat, s.coordinates.lng], { icon: numberIcon(s.sequence, color, s.id === nextId), title: `${s.sequence}` }).addTo(g);
      points.push([s.coordinates.lat, s.coordinates.lng]);
    }
    const start = here && route.location.fresh ? [here.lat, here.lng] : route.depot ? [route.depot.lat, route.depot.lng] : null;
    const line = [start, ...pending.filter((s) => s.coordinates).map((s) => [s.coordinates.lat, s.coordinates.lng])].filter(Boolean);
    if (line.length > 1) L.polyline(line, { color: '#176B2E', weight: 3, dashArray: '6 8', opacity: 0.8 }).addTo(g);
    // Fit once per route, so the map doesn't jump while the driver is looking at it.
    if (points.length && fitted.current !== route.id) {
      map.current.fitBounds(points, { padding: [30, 30], maxZoom: 16 });
      fitted.current = route.id;
    }
  }, [route, labels]);

  return <div ref={el} className="h-64 w-full overflow-hidden rounded-2xl border border-ink-200" role="img" aria-label={labels.map} />;
}
