/**
 * Address search and reverse geocoding with OpenStreetMap Nominatim (free, no API key).
 * Usage policy: at most 1 request per second, no search-as-you-type, attribution shown on the map.
 * https://operations.osmfoundation.org/policies/nominatim/
 * Results only pre-fill the form; the customer can edit every field, and delivery is decided by the server.
 */
const BASE = 'https://nominatim.openstreetmap.org';
let last = 0;

async function politeFetch(url) {
  const wait = Math.max(0, last + 1100 - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`geocoder ${res.status}`);
  return res.json();
}

function detailsOf(r) {
  const a = r.address || {};
  const road = [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(' ');
  const area = a.neighbourhood || a.suburb || a.hamlet || a.village || '';
  return {
    formattedAddress: String(r.display_name || '').slice(0, 300),
    pincode: /^\d{6}$/.test(a.postcode || '') ? a.postcode : '',
    city: a.city || a.town || a.village || a.county || a.state_district || '',
    line1: [road, area].filter(Boolean).join(', '),
  };
}

export async function searchPlaces(q, { near = null, lang = 'en' } = {}) {
  const params = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '6', countrycodes: 'in', 'accept-language': lang });
  if (near) {
    const d = 0.5; // prefer results within ~50 km of the store, without excluding others
    params.set('viewbox', `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const list = await politeFetch(`${BASE}/search?${params}`);
  return list
    .map((r) => ({ id: String(r.place_id), label: r.display_name, coords: { lat: Number(r.lat), lng: Number(r.lon) }, details: detailsOf(r) }))
    .filter((r) => Number.isFinite(r.coords.lat) && Number.isFinite(r.coords.lng));
}

export async function reverseGeocode({ lat, lng }, lang = 'en') {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'jsonv2', addressdetails: '1', zoom: '18', 'accept-language': lang });
  const r = await politeFetch(`${BASE}/reverse?${params}`);
  return r && !r.error ? detailsOf(r) : null;
}
