import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['razorpay', 'telegram'], default: 'razorpay' },
    eventId: { type: String, required: true, unique: true, trim: true },
    event: { type: String, required: true, trim: true },
    payloadHash: { type: String, required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    paymentId: { type: String, default: null },
    status: { type: String, enum: ['received', 'processed', 'ignored', 'failed'], default: 'received' },
    attempts: { type: Number, default: 1, min: 1 },
    receivedAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null },
    result: { type: String, default: '' },
    failureReason: { type: String, default: '' },
  },
  { timestamps: false },
);

webhookEventSchema.index({ order: 1 });
// TTL 90 days (ARCHITECTURE.md §4)
webhookEventSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

export const WebhookEvent = mongoose.model('WebhookEvent', webhookEventSchema);
