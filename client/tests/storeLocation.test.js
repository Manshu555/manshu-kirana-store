import { describe, expect, it } from 'vitest';
import reducer, { setPickedLocation } from '../src/features/store/storeSlice.js';

describe('storeSlice map pin location', () => {
  it('stores picked map coordinates, formatted address, and area summary', () => {
    let state = reducer(undefined, { type: 'init' });
    state = reducer(
      state,
      setPickedLocation({
        pincode: '495330',
        area: 'Bus Stand, Jarhagaon',
        deliverable: true,
        coordinates: { lat: 22.088123, lng: 81.946456 },
        formattedAddress: 'Bus Stand, Jarhagaon, Mungeli, Chhattisgarh 495330',
        line1: 'Bus Stand, Jarhagaon',
        city: 'Jarhagaon',
        distanceKm: 0.4,
      }),
    );

    expect(state.location).toEqual({
      pincode: '495330',
      area: 'Bus Stand, Jarhagaon',
      deliverable: true,
      coordinates: { lat: 22.088123, lng: 81.946456 },
      formattedAddress: 'Bus Stand, Jarhagaon, Mungeli, Chhattisgarh 495330',
      line1: 'Bus Stand, Jarhagaon',
      city: 'Jarhagaon',
      distanceKm: 0.4,
    });
  });

  it('derives display area from city or coordinates fallback when street line1 is missing', () => {
    let state = reducer(undefined, { type: 'init' });
    state = reducer(
      state,
      setPickedLocation({
        pincode: '',
        city: 'Jarhagaon',
        deliverable: false,
        coordinates: { lat: 22.09, lng: 81.95 },
      }),
    );

    expect(state.location.area).toBe('Jarhagaon');
    expect(state.location.deliverable).toBe(false);
    expect(state.location.coordinates).toEqual({ lat: 22.09, lng: 81.95 });
  });
});
