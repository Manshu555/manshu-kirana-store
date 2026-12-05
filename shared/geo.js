/**
 * Distance arithmetic shared by client (display only) and server (authoritative).
 * Distances are whole metres so the "exactly on the boundary" case is deterministic: a customer at
 * 10.000 km from the store with a 10 km radius is inside.
 */
export const EARTH_RADIUS_M = 6_371_008.8; // IUGG mean Earth radius

/** True for finite lat/lng inside the valid ranges. (0, 0) is rejected: it is what a broken GPS reports. */
export function isValidCoordinates(c) {
  if (!c || typeof c !== 'object') return false;
  const { lat, lng } = c;
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return !(lat === 0 && lng === 0);
}

const rad = (deg) => (deg * Math.PI) / 180;

/** Great-circle (haversine) distance in whole metres. */
export function distanceMeters(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** Inclusive boundary: distance ≤ radius. */
export const isWithinRadius = (meters, radiusKm) => meters <= Math.round(radiusKm * 1000);

/** 12345 m -> 12.3 (km, one decimal) for display. */
export const metersToKm = (m) => Math.round(m / 100) / 10;
