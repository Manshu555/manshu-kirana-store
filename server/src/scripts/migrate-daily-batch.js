/**
 * Idempotent daily-batch delivery Stage 1 migration.
 * Dry-run by default; pass `--apply` to write changes.
 *
 * Guarantees:
 * - Backfills safe daily-batch defaults ONLY where missing on StoreSettings:
 *   `deliveryRadiusKm` (10), `dailyCutoffTime` ('16:00'), `dailyDeliveryWindow` ('5:00 PM – 8:00 PM', '17:00', '20:00').
 * - Never overwrites existing admin settings.
 * - Leaves `storeCoordinates` unset (`null` / absent) until admin configures the store location.
 * - Never modifies existing `Order` documents, `DeliverySlotBooking` records, or `User` addresses.
 */
import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { DeliverySlotBooking } from '../models/DeliverySlotBooking.js';
import { Order } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import {
  DEFAULT_DAILY_CUTOFF_TIME,
  DEFAULT_DAILY_DELIVERY_WINDOW,
  DEFAULT_DELIVERY_RADIUS_KM,
} from '../models/geoSchema.js';

export async function migrateDailyBatch({ apply = false, quiet = false } = {}) {
  const log = (...a) => !quiet && console.log(...a);

  // Read raw MongoDB document so Mongoose in-memory schema defaults never mask missing DB fields.
  const rawSettings = await StoreSettings.collection.findOne({ _id: 'store' });
  const [orderCount, bookingCount] = await Promise.all([
    Order.collection.countDocuments({}),
    DeliverySlotBooking.collection.countDocuments({}),
  ]);

  const patch = {};
  if (rawSettings) {
    if (rawSettings.deliveryRadiusKm === undefined || rawSettings.deliveryRadiusKm === null) {
      patch.deliveryRadiusKm = DEFAULT_DELIVERY_RADIUS_KM;
    }
    if (!rawSettings.dailyCutoffTime) {
      patch.dailyCutoffTime = DEFAULT_DAILY_CUTOFF_TIME;
    }
    const win = rawSettings.dailyDeliveryWindow;
    if (!win || typeof win !== 'object') {
      patch.dailyDeliveryWindow = { ...DEFAULT_DAILY_DELIVERY_WINDOW };
    } else {
      if (!win.label) patch['dailyDeliveryWindow.label'] = DEFAULT_DAILY_DELIVERY_WINDOW.label;
      if (!win.start) patch['dailyDeliveryWindow.start'] = DEFAULT_DAILY_DELIVERY_WINDOW.start;
      if (!win.end) patch['dailyDeliveryWindow.end'] = DEFAULT_DAILY_DELIVERY_WINDOW.end;
    }
    // Intentionally leave rawSettings.storeCoordinates untouched (unset/null until configured by admin).
  }

  const fieldsToBackfill = Object.keys(patch);
  const needsUpdate = fieldsToBackfill.length > 0;
  let updated = 0;

  if (apply && rawSettings && needsUpdate) {
    const res = await StoreSettings.collection.updateOne({ _id: rawSettings._id }, { $set: patch });
    updated = res.modifiedCount;
  }

  if (!rawSettings) {
    log('No existing StoreSettings ("store") document found. New documents will receive schema defaults.');
  } else if (!needsUpdate) {
    log('StoreSettings already has daily-batch defaults; nothing to update.');
  } else {
    log(
      `${apply ? 'Applied' : 'Dry-run'}: StoreSettings backfill fields = [${fieldsToBackfill.join(', ')}] (storeCoordinates left ${rawSettings.storeCoordinates ? 'preserved' : 'unset'}).`,
    );
  }
  log(`Preserved ${orderCount} existing order(s) and ${bookingCount} DeliverySlotBooking record(s) untouched.`);

  return {
    applied: Boolean(apply),
    storeSettingsFound: Boolean(rawSettings),
    storeSettingsNeedsUpdate: needsUpdate,
    fieldsToBackfill,
    updated,
    ordersUntouched: orderCount,
    slotBookingsUntouched: bookingCount,
  };
}

const isCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  const apply = process.argv.includes('--apply');
  if (!env.MONGODB_URI) {
    console.error('MONGODB_URI is required to run migrate-daily-batch against a persistent database.');
    process.exit(1);
  }
  await connectDB();
  try {
    await migrateDailyBatch({ apply });
  } finally {
    await disconnectDB();
    await mongoose.disconnect().catch(() => {});
  }
}
