import mongoose from 'mongoose';

const deliverySlotBookingSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    windowId: { type: String, required: true, trim: true },
    method: { type: String, enum: ['home_delivery', 'store_pickup'], required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

deliverySlotBookingSchema.index({ date: 1, windowId: 1, method: 1 }, { unique: true });

export const DeliverySlotBooking = mongoose.model('DeliverySlotBooking', deliverySlotBookingSchema);
