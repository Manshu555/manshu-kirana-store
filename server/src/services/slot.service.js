import { DeliverySlotBooking } from '../models/DeliverySlotBooking.js';
import { StoreSettings, effectiveWindows } from '../models/StoreSettings.js';
import { computeStoreStatus, zonedNow } from './storeStatus.service.js';
import { ApiError } from '../utils/ApiError.js';
import { geofenceActive } from './serviceability.service.js';

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
};

export function evaluateDelivery(settings, method = 'home_delivery', pincode = null) {
  if (method === 'store_pickup') {
    if (!settings.pickupEnabled) {
      return {
        ok: false,
        method,
        code: 'PICKUP_DISABLED',
        deliveryFee: 0,
        freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
        area: null,
      };
    }
    return {
      ok: true,
      method,
      code: 'PICKUP_AVAILABLE',
      deliveryFee: 0,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
      area: null,
      pickupAddress: settings.pickupAddress || settings.address || '',
      pickupInstructions: settings.pickupInstructions || '',
      pickupInstructionsHi: settings.pickupInstructionsHi || '',
    };
  }

  if (!settings.deliveryEnabled) {
    return {
      ok: false,
      method,
      code: 'DELIVERY_DISABLED',
      deliveryFee: settings.deliveryFee ?? 0,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
      area: null,
    };
  }

  if (!pincode) {
    return {
      ok: true,
      method,
      code: 'DELIVERY_AVAILABLE',
      deliveryFee: settings.deliveryFee ?? 0,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
      area: null,
    };
  }

  const area = settings.deliveryPincodes.find((p) => p.pincode === pincode && p.isActive);
  // With the geofence on, distance (checked against the saved address pin) decides; the pincode list only sets fees.
  if (!area && geofenceActive(settings)) {
    return {
      ok: true,
      method,
      code: 'DELIVERY_AVAILABLE',
      deliveryFee: settings.deliveryFee ?? 0,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
      area: null,
    };
  }
  if (!area) {
    return {
      ok: false,
      method,
      code: 'PINCODE_NOT_SERVED',
      deliveryFee: settings.deliveryFee ?? 0,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
      area: null,
    };
  }

  return {
    ok: true,
    method,
    code: 'DELIVERABLE',
    deliveryFee: area.fee ?? settings.deliveryFee ?? 0,
    freeDeliveryAbove: settings.freeDeliveryAbove ?? 0,
    area: area.area || null,
  };
}

/**
 * Computes delivery/pickup windows across today..today+maxDaysAhead using store timezone,
 * cutoffMinutes, blackout/closed dates, delivery days, and existing DeliverySlotBooking counts.
 */
export async function listAvailableSlots({ method = 'home_delivery', pincode = null, now = new Date() } = {}) {
  const settings = await StoreSettings.get();
  const status = computeStoreStatus(settings, now);
  const delivery = evaluateDelivery(settings, method, pincode);
  const today = zonedNow(settings.timezone, now);

  const windows = effectiveWindows(settings, method);
  const activeWindows = windows.filter((w) => w.isActive !== false);
  const maxDaysAhead = Math.max(0, Math.min(settings.maxDaysAhead ?? 2, 7));

  const dates = [];
  for (let offset = 0; offset <= maxDaysAhead; offset += 1) {
    const dObj = new Date(now.getTime() + offset * 86400000);
    dates.push({ offset, ...zonedNow(settings.timezone, dObj) });
  }

  const bookings = await DeliverySlotBooking.find({
    method,
    date: { $in: dates.map((d) => d.date) },
  }).lean();
  const bookedMap = new Map(bookings.map((b) => [`${b.date}|${b.windowId}`, b.count || 0]));

  const closedSet = new Set((settings.closedDates || []).map((c) => c.date));
  const blackoutSet = new Set(settings.deliveryBlackoutDates || []);
  const deliveryDaysSet = new Set(settings.deliveryDays || []);

  const slots = [];
  for (const { offset, date, day } of dates) {
    const hours = settings.businessHours.find((h) => h.day === day);
    if (!hours || hours.closed || closedSet.has(date)) continue;
    if (method === 'home_delivery') {
      if (deliveryDaysSet.size > 0 && !deliveryDaysSet.has(day)) continue;
      if (blackoutSet.has(date)) continue;
    }

    for (const w of activeWindows) {
      if (Array.isArray(w.days) && w.days.length > 0 && !w.days.includes(day)) continue;

      const startMin = toMinutes(w.start);
      const cutoffMin = startMin - (w.cutoffMinutes ?? 60);
      const pastCutoff = offset === 0 && today.minutes >= cutoffMin;
      const capacity = w.capacity || 0;
      const bookedCount = bookedMap.get(`${date}|${w.id}`) || 0;
      const full = capacity > 0 && bookedCount >= capacity;

      let reason = null;
      if (!status.acceptingOrders) {
        reason = status.ordersPaused ? 'STORE_PAUSED' : 'STORE_CLOSED';
      } else if (!delivery.ok) {
        reason = delivery.code;
      } else if (pastCutoff) {
        reason = 'SLOT_PAST_CUTOFF';
      } else if (full) {
        reason = 'SLOT_FULL';
      }

      slots.push({
        date,
        day,
        dayOffset: offset,
        windowId: w.id,
        label: w.label,
        start: w.start,
        end: w.end,
        capacity,
        bookedCount,
        remaining: capacity > 0 ? Math.max(0, capacity - bookedCount) : null,
        available: reason === null,
        reason,
      });
    }
  }

  return {
    method,
    pincode: pincode || null,
    storeStatus: status,
    delivery,
    slots,
  };
}

/** Validates the selected method/pincode/slot and returns canonical snapshot fields. */
export async function validateSlotSelection({ method, pincode = null, date, windowId, now = new Date() }) {
  const data = await listAvailableSlots({ method, pincode, now });

  if (!data.storeStatus.acceptingOrders) {
    if (data.storeStatus.ordersPaused) {
      throw ApiError.coded(409, 'STORE_PAUSED', data.storeStatus.pauseMessage || 'Store is paused for orders');
    }
    throw ApiError.coded(409, 'STORE_CLOSED', 'Store is currently closed for orders');
  }

  if (!data.delivery.ok) {
    const code = data.delivery.code;
    throw ApiError.coded(code === 'PINCODE_NOT_SERVED' ? 400 : 409, code, 'Delivery option unavailable', {
      pincode,
    });
  }

  const slot = data.slots.find((s) => s.date === date && s.windowId === windowId);
  if (!slot) {
    throw ApiError.coded(400, 'SLOT_INVALID', 'Selected time window is not available');
  }
  if (!slot.available) {
    throw ApiError.coded(409, slot.reason || 'SLOT_UNAVAILABLE', 'Selected time slot cannot accept orders');
  }

  return {
    date: slot.date,
    windowId: slot.windowId,
    label: slot.label,
    start: slot.start,
    end: slot.end,
    capacity: slot.capacity,
  };
}

export async function ensureSlotDoc({ date, windowId, method }) {
  try {
    await DeliverySlotBooking.updateOne(
      { date, windowId, method },
      { $setOnInsert: { date, windowId, method, count: 0 } },
      { upsert: true },
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

export async function bookSlotInTxn({ date, windowId, method, capacity, session }) {
  const filter = capacity > 0 ? { date, windowId, method, count: { $lt: capacity } } : { date, windowId, method };
  const booked = await DeliverySlotBooking.findOneAndUpdate(
    filter,
    { $inc: { count: 1 } },
    { returnDocument: 'after', session },
  );
  if (!booked) {
    throw ApiError.coded(409, 'SLOT_FULL', 'Selected delivery slot is full. Please choose another.');
  }
  return booked;
}

export async function releaseSlotInTxn({ date, windowId, method, session }) {
  if (!date || !windowId || !method) return null;
  return DeliverySlotBooking.findOneAndUpdate(
    { date, windowId, method, count: { $gt: 0 } },
    { $inc: { count: -1 } },
    { returnDocument: 'after', session },
  );
}
