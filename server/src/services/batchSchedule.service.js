import { DAY_KEYS, StoreSettings } from '../models/StoreSettings.js';
import { evaluateDelivery } from './slot.service.js';
import { computeStoreStatus, zonedNow } from './storeStatus.service.js';
import { ApiError } from '../utils/ApiError.js';

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '17:00').split(':').map(Number);
  return h * 60 + m;
};

/**
 * Computes the next eligible daily delivery batch date and window in IST (or settings.timezone).
 * Rule:
 * - Orders placed at or before `cutoffTime` (default 17:00 IST) target same-day batch if eligible.
 * - Orders placed strictly after `cutoffTime` move to the next eligible delivery day.
 * - Closed dates, blackout dates, and non-delivery weekdays are skipped.
 */
export function computeDailyBatchSchedule(settings, { method = 'home_delivery', now = new Date() } = {}) {
  const tz = settings.timezone || 'Asia/Kolkata';
  const cutoffTime = settings.dailyCutoffTime || '17:00';
  const cutoffMinutes = toMinutes(cutoffTime);
  const current = zonedNow(tz, now);
  const afterCutoff = current.minutes > cutoffMinutes;

  const closedSet = new Set((settings.closedDates || []).map((c) => c.date));
  const blackoutSet = new Set(settings.deliveryBlackoutDates || []);
  const deliveryDaysSet = new Set(settings.deliveryDays?.length ? settings.deliveryDays : DAY_KEYS);

  const win = settings.dailyDeliveryWindow || {};
  const label = win.label || 'After 5:00 PM Daily Batch';
  const start = win.start || '17:00';
  const end = win.end || '21:00';

  const startOffset = afterCutoff ? 1 : 0;
  let chosen = null;
  for (let offset = startOffset; offset <= 14; offset += 1) {
    const dObj = new Date(now.getTime() + offset * 86400000);
    const { date, day } = zonedNow(tz, dObj);
    const hours = (settings.businessHours || []).find((h) => h.day === day);
    if (!hours || hours.closed || closedSet.has(date)) continue;
    if (method === 'home_delivery') {
      if (!deliveryDaysSet.has(day) || blackoutSet.has(date)) continue;
    }
    chosen = { offset, date, day };
    break;
  }

  if (!chosen) {
    throw ApiError.coded(409, 'BATCH_UNAVAILABLE', 'No upcoming delivery batch is available on the schedule');
  }

  return {
    date: chosen.date,
    day: chosen.day,
    dayOffset: chosen.offset,
    cutoffTime,
    placedAfterCutoff: afterCutoff,
    label,
    start,
    end,
    isSameDay: chosen.offset === 0,
  };
}

/** Validates delivery/store availability + computes canonical daily batch snapshot (never trusted from client). */
export async function resolveDailyBatchForOrder({ method = 'home_delivery', pincode = null, now = new Date() } = {}) {
  const settings = await StoreSettings.get();
  const status = computeStoreStatus(settings, now);
  const delivery = evaluateDelivery(settings, method, pincode);

  if (!status.acceptingOrders) {
    if (status.ordersPaused) {
      throw ApiError.coded(409, 'STORE_PAUSED', status.pauseMessage || 'Store is paused for orders');
    }
    throw ApiError.coded(409, 'STORE_CLOSED', 'Store is currently closed for orders');
  }

  if (!delivery.ok) {
    const code = delivery.code;
    throw ApiError.coded(code === 'PINCODE_NOT_SERVED' ? 400 : 409, code, 'Delivery option unavailable', { pincode });
  }

  const batch = computeDailyBatchSchedule(settings, { method, now });
  return {
    settings,
    storeStatus: status,
    delivery,
    batch,
  };
}
