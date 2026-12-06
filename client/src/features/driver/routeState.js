/**
 * Pure helpers for the driver Mini App's route state (no React, no network).
 */

/**
 * Keeps the newest route. Responses can arrive out of order (a slow poll after a tap), so a route
 * with a lower version than the one on screen is ignored. `null` (no active route) always wins
 * when it comes from a fresh fetch, because the route has ended.
 */
export function mergeRoute(current, incoming) {
  if (incoming === undefined) return current;
  if (incoming === null) return null;
  if (!current || current.id !== incoming.id) return incoming;
  return incoming.version >= current.version ? incoming : current;
}

export const pendingStops = (route) => (route?.stops || []).filter((s) => s.status === 'pending').sort((a, b) => a.sequence - b.sequence);
export const finishedStops = (route) => (route?.stops || []).filter((s) => s.status !== 'pending').sort((a, b) => a.sequence - b.sequence);
export const nextStop = (route) => pendingStops(route)[0] || null;

/** Google Maps turn-by-turn to a stop. Google gives the directions; the store's plan gives the stop order. */
export function navigateUrl(coords) {
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}&travelmode=driving`;
}

export function formatKm(m) {
  if (m == null) return null;
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

export function formatMinutes(s) {
  if (s == null) return null;
  const min = Math.max(1, Math.round(s / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Single-line address from the full customer block (pending stops only carry it). */
export function addressLine(c) {
  if (!c) return '';
  return [c.line1, c.line2, c.landmark, [c.city, c.pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/**
 * Decides whether a new GPS fix is worth sending: the first one, after `minMs`, or after moving
 * `minMeters`. Keeps data use and server load low while live sharing is on.
 */
export function shouldSendLocation(last, fix, { minMs = 30_000, minMeters = 50, now = Date.now() } = {}) {
  if (!last) return true;
  if (now - last.at >= minMs) return true;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(fix.lat - last.lat);
  const dLng = toRad(fix.lng - last.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(last.lat)) * Math.cos(toRad(fix.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a)) >= minMeters;
}
