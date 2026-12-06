import mongoose from 'mongoose';
import { cleanText } from '../utils/textSanitize.js';

/**
 * A delivery person managed by the admin. Drivers have no website login: they are identified by
 * their verified Telegram account, linked once through a one-time code (Phase 2).
 * Only the hash of a link code is stored.
 */
const deliveryPersonSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60, set: cleanText },
    phone: { type: String, trim: true, default: '', match: [/^$|^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'] },
    active: { type: Boolean, default: true },
    // Telegram identity (numeric ids kept as strings: they can exceed 2^31)
    telegramUserId: { type: String, default: null },
    telegramChatId: { type: String, default: null },
    telegramUsername: { type: String, default: '', maxlength: 64 },
    linkedAt: { type: Date, default: null },
    language: { type: String, enum: ['en', 'hi'], default: 'hi' },
    // A question the bot is waiting for an answer to (e.g. the note for a failed delivery). Short-lived.
    pendingAction: {
      type: { type: String, enum: ['fail_note', null], default: null },
      routeId: { type: String, default: null },
      stopId: { type: String, default: null },
      expiresAt: { type: Date, default: null },
    },
    linkCodeHash: { type: String, default: null, select: false },
    linkCodeExpiresAt: { type: Date, default: null, select: false },
    cashLedgerVersion: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

deliveryPersonSchema.index(
  { telegramUserId: 1 },
  { unique: true, partialFilterExpression: { telegramUserId: { $type: 'string' } } },
);
deliveryPersonSchema.index({ linkCodeHash: 1 }, { partialFilterExpression: { linkCodeHash: { $type: 'string' } } });
deliveryPersonSchema.index({ active: 1, name: 1 });

export const DeliveryPerson = mongoose.model('DeliveryPerson', deliveryPersonSchema);
