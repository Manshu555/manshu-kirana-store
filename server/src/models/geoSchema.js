import mongoose from 'mongoose';

export const DEFAULT_DELIVERY_RADIUS_KM = 10;
export const MIN_DELIVERY_RADIUS_KM = 0.5;
export const MAX_DELIVERY_RADIUS_KM = 100;

export const DEFAULT_DAILY_CUTOFF_TIME = '17:00';
export const DEFAULT_DAILY_DELIVERY_WINDOW = Object.freeze({
  label: 'After 5:00 PM Daily Batch',
  start: '17:00',
  end: '21:00',
});

export const coordinatesSchema = new mongoose.Schema(
  {
    lat: {
      type: Number,
      required: [true, 'Latitude is required when coordinates are provided'],
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
      validate: {
        validator: (v) => typeof v === 'number' && Number.isFinite(v),
        message: 'Latitude must be a finite number between -90 and 90',
      },
    },
    lng: {
      type: Number,
      required: [true, 'Longitude is required when coordinates are provided'],
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
      validate: {
        validator: (v) => typeof v === 'number' && Number.isFinite(v),
        message: 'Longitude must be a finite number between -180 and 180',
      },
    },
  },
  { _id: false },
);
