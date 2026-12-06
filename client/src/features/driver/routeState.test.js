import { describe, expect, it } from 'vitest';
import { addressLine, formatKm, formatMinutes, mergeRoute, navigateUrl, nextStop, pendingStops, shouldSendLocation } from './routeState.js';

const route = (version, id = 'r1') => ({
  id,
  version,
  stops: [
    { id: 'a', sequence: 2, status: 'pending' },
    { id: 'b', sequence: 1, status: 'delivered' },
    { id: 'c', sequence: 3, status: 'pending' },
  ],
});

describe('driver route state', () => {
  it('keeps the newest version and ignores late, older responses', () => {
    const v3 = route(3);
    expect(mergeRoute(v3, route(2))).toBe(v3);
    const v4 = route(4);
    expect(mergeRoute(v3, v4)).toBe(v4);
    expect(mergeRoute(null, v3)).toBe(v3);
    expect(mergeRoute(v3, route(1, 'r2')).id).toBe('r2'); // a new route replaces the old one
    expect(mergeRoute(v3, null)).toBeNull(); // route ended
    expect(mergeRoute(v3, undefined)).toBe(v3); // "unchanged" poll
  });

  it('finds the next stop in sequence', () => {
    expect(pendingStops(route(1)).map((s) => s.id)).toEqual(['a', 'c']);
    expect(nextStop(route(1)).id).toBe('a');
    expect(nextStop({ stops: [] })).toBeNull();
  });

  it('builds navigation links and labels', () => {
    expect(navigateUrl({ lat: 22.1, lng: 81.8 })).toBe('https://www.google.com/maps/dir/?api=1&destination=22.100000,81.800000&travelmode=driving');
    expect(navigateUrl(null)).toBeNull();
    expect(formatKm(950)).toBe('950 m');
    expect(formatKm(12345)).toBe('12.3 km');
    expect(formatKm(null)).toBeNull();
    expect(formatMinutes(30)).toBe('1 min');
    expect(formatMinutes(3900)).toBe('1 h 5 min');
    expect(addressLine({ line1: 'House 4', landmark: 'Bus stand', city: 'Jarhagaon', pincode: '495330' })).toBe('House 4, Bus stand, Jarhagaon 495330');
  });

  it('throttles live location: first fix, then every 30 s or 50 m', () => {
    const last = { lat: 22.1, lng: 81.8, at: 1_000_000 };
    expect(shouldSendLocation(null, { lat: 22.1, lng: 81.8 })).toBe(true);
    expect(shouldSendLocation(last, { lat: 22.1, lng: 81.8 }, { now: 1_010_000 })).toBe(false);
    expect(shouldSendLocation(last, { lat: 22.1, lng: 81.8 }, { now: 1_031_000 })).toBe(true);
    expect(shouldSendLocation(last, { lat: 22.1006, lng: 81.8 }, { now: 1_005_000 })).toBe(true); // ~67 m
  });
});
