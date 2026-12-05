/**
 * Delivery geofence: home delivery is allowed only when the customer's saved address location is within
 * `deliveryRadiusKm` of the store (inclusive). The server always recomputes the distance from stored
 * coordinates; a distance or eligibility sent by the browser is never used.
 *
 * The geofence is active when `geofenceEnabled` is on AND the admin has saved the store location. Until the
 * store pin is set, delivery falls back to the older pincode list so the live store keeps working.
 */
import { distanceMeters, isValidCoordinates, isWithinRadius, metersToKm } from '@mks/shared/geo';
import { DEFAULT_DELIVERY_RADIUS_KM } from '../models/geoSchema.js';
import { ApiError } from '../utils/ApiError.js';

export function geofenceActive(settings) {
  return settings?.geofenceEnabled !== false && isValidCoordinates(settings?.storeCoordinates);
}

export const radiusKmOf = (settings) => settings?.deliveryRadiusKm ?? DEFAULT_DELIVERY_RADIUS_KM;

/**
 * @returns {{ active: boolean, deliverable: boolean|null, code: string, distanceKm: number|null, distanceM: number|null, radiusKm: number }}
 *   code: GEOFENCE_OFF | LOCATION_REQUIRED | INSIDE_DELIVERY_AREA | OUTSIDE_DELIVERY_AREA | DELIVERY_DISABLED
 */
export function checkServiceability(settings, coordinates) {
  const radiusKm = radiusKmOf(settings);
  if (!geofenceActive(settings)) {
    return { active: false, deliverable: null, code: 'GEOFENCE_OFF', distanceKm: null, distanceM: null, radiusKm };
  }
  const point = coordinates ? { lat: Number(coordinates.lat), lng: Number(coordinates.lng) } : null;
  if (!isValidCoordinates(point)) {
    return { active: true, deliverable: false, code: 'LOCATION_REQUIRED', distanceKm: null, distanceM: null, radiusKm };
  }
  const distanceM = distanceMeters(settings.storeCoordinates, point);
  const inside = isWithinRadius(distanceM, radiusKm);
  const deliveryOn = settings.deliveryEnabled !== false;
  return {
    active: true,
    deliverable: inside && deliveryOn,
    code: !deliveryOn ? 'DELIVERY_DISABLED' : inside ? 'INSIDE_DELIVERY_AREA' : 'OUTSIDE_DELIVERY_AREA',
    distanceKm: metersToKm(distanceM),
    distanceM,
    radiusKm,
  };
}

/** Throws unless home delivery to these coordinates is allowed (no-op when the geofence is off). */
export function assertDeliverableLocation(settings, coordinates) {
  const res = checkServiceability(settings, coordinates);
  if (!res.active) return res;
  if (res.code === 'LOCATION_REQUIRED') {
    throw ApiError.coded(
      400,
      'ADDRESS_LOCATION_REQUIRED',
      'Pin this address on the map so we can check it is within our delivery area',
      { radiusKm: res.radiusKm },
    );
  }
  if (res.code === 'OUTSIDE_DELIVERY_AREA') {
    throw ApiError.coded(
      400,
      'OUTSIDE_DELIVERY_AREA',
      `This address is ${res.distanceKm} km from the store. We deliver within ${res.radiusKm} km; choose Store Pickup instead.`,
      { distanceKm: res.distanceKm, radiusKm: res.radiusKm },
    );
  }
  return res;
}

/** Public, non-secret geofence description for the map. */
export function publicGeofence(settings) {
  const active = geofenceActive(settings);
  return {
    active,
    radiusKm: radiusKmOf(settings),
    store: active ? { lat: settings.storeCoordinates.lat, lng: settings.storeCoordinates.lng } : null,
  };
}
