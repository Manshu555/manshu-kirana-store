import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { get } from '../../api/client.js';
import { load, save } from '../../utils/storage.js';

export const fetchSettings = createAsyncThunk('store/fetchSettings', () => get('/settings/public'));
export const checkPincode = createAsyncThunk('store/checkPincode', (pincode) =>
  get('/delivery/check', { params: { pincode } }),
);

const slice = createSlice({
  name: 'store',
  initialState: {
    settings: null,
    status: 'idle',
    error: null,
    serverWaking: false,
    location: load('mks.location', null), // { pincode, area, deliverable }
    locationCheck: { status: 'idle', error: null, result: null },
  },
  reducers: {
    setServerWaking(state, action) {
      state.serverWaking = action.payload;
    },
    clearLocationCheck(state) {
      state.locationCheck = { status: 'idle', error: null, result: null };
    },
    setPickedLocation(state, action) {
      const p = action.payload || {};
      state.location = {
        pincode: p.pincode || '',
        area: p.area || p.city || p.line1 || p.pincode || '',
        deliverable: p.deliverable !== false,
        ...(p.coordinates ? { coordinates: p.coordinates } : {}),
        ...(p.formattedAddress ? { formattedAddress: p.formattedAddress } : {}),
        ...(p.line1 ? { line1: p.line1 } : {}),
        ...(p.city ? { city: p.city } : {}),
        ...(p.distanceKm != null ? { distanceKm: p.distanceKm } : {}),
      };
      save('mks.location', state.location);
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchSettings.pending, (s) => {
      s.status = 'loading';
      s.error = null;
    })
      .addCase(fetchSettings.fulfilled, (s, a) => {
        s.status = 'succeeded';
        s.settings = a.payload;
      })
      .addCase(fetchSettings.rejected, (s, a) => {
        s.status = 'failed';
        s.error = a.error;
      })
      .addCase(checkPincode.pending, (s) => {
        s.locationCheck = { status: 'loading', error: null, result: null };
      })
      .addCase(checkPincode.fulfilled, (s, a) => {
        s.locationCheck = { status: 'succeeded', error: null, result: a.payload };
        s.location = { pincode: a.payload.pincode, area: a.payload.area, deliverable: a.payload.deliverable };
        save('mks.location', s.location);
      })
      .addCase(checkPincode.rejected, (s, a) => {
        s.locationCheck = { status: 'failed', error: a.error, result: null };
      });
  },
});

export const { setServerWaking, clearLocationCheck, setPickedLocation } = slice.actions;
export default slice.reducer;
