import mongoose from 'mongoose';
import { coordinatesSchema } from './geoSchema.js';

export const ROUTE_STATUSES = ['assigned', 'in_progress', 'completed', 'cancelled'];
export const ACTIVE_ROUTE_STATUSES = ['assigned', 'in_progress'];
export const STOP_STATUSES = ['pending', 'delivered', 'failed', 'cancelled'];
export const ROUTE_OBJECTIVES = ['distance', 'duration', 'cost'];
export const DELIVERY_FAILURE_REASONS = [
  'customer_unreachable',
  'customer_not_home',
  'address_not_found',
  'customer_refused',
  'payment_issue',
  'vehicle_problem',
  'other',
];
export const LOCATION_SOURCES = ['telegram_once', 'telegram_live', 'mini_app', 'none'];

const nonNegInt = { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Must be a whole number' } };

/**
 * One delivery stop. Holds only what routing needs: the order reference and its map pin.
 * Customer names, phones and addresses stay on the order and are read when needed.
 */
const stopSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
  orderId: { type: String, required: true },
  coordinates: { type: coordinatesSchema, required: true },
  sequence: { type: Number, required: true, min: 1 },
  status: { type: String, enum: STOP_STATUSES, default: 'pending' },
  completedAt: { type: Date, default: null },
  failureReason: { type: String, enum: [...DELIVERY_FAILURE_REASONS, null], default: null },
  failureNote: { type: String, default: '', maxlength: 300 },
  unreachable: { type: Boolean, default: false },
  legDistanceMeters: nonNegInt,
  legDurationSeconds: nonNegInt,
});

const deliveryRouteSchema = new mongoose.Schema(
  {
    routeId: { type: String, required: true, unique: true },
    deliveryPerson: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPerson', required: true },
    // Set to the driver's id while the route is active, so one driver cannot hold two active routes.
    activeDriverKey: { type: String, default: null },
    status: { type: String, enum: ROUTE_STATUSES, default: 'assigned' },
    objective: { type: String, enum: ROUTE_OBJECTIVES, default: 'duration' },
    depot: { type: coordinatesSchema, default: null },
    stops: { type: [stopSchema], default: [] },

    // Latest shared location only (no history). Cleared when the route ends.
    currentLocation: { type: coordinatesSchema, default: null },
    locationAccuracyMeters: { type: Number, default: null, min: 0 },
    lastLocationAt: { type: Date, default: null },
    locationSource: { type: String, enum: LOCATION_SOURCES, default: 'none' },
    liveLocationUntil: { type: Date, default: null },

    totalDistanceMeters: nonNegInt,
    estimatedDurationSeconds: nonNegInt,
    remainingDistanceMeters: nonNegInt,
    remainingDurationSeconds: nonNegInt,
    totalCostPaise: nonNegInt,
    remainingCostPaise: nonNegInt,
    optimizedAt: { type: Date, default: null },
    lastOptimizationError: { type: String, default: '', maxlength: 200 },

    routeVersion: { type: Number, default: 1, min: 1 },
    telegramMessage: {
      chatId: { type: String, default: null },
      messageId: { type: Number, default: null },
      version: { type: Number, default: 0 },
    },

    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

deliveryRouteSchema.index(
  { activeDriverKey: 1 },
  { unique: true, partialFilterExpression: { activeDriverKey: { $type: 'string' } } },
);
deliveryRouteSchema.index({ deliveryPerson: 1, status: 1 });
deliveryRouteSchema.index({ status: 1, createdAt: -1 });
deliveryRouteSchema.index({ 'stops.order': 1 });

export const DeliveryRoute = mongoose.model('DeliveryRoute', deliveryRouteSchema);
