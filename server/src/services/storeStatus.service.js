import { DAY_KEYS } from '../models/StoreSettings.js';

/** Returns {date:"YYYY-MM-DD", day:"mon", minutes: minutes since midnight} in the store timezone. */
export function zonedNow(timezone = 'Asia/Kolkata', now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    day: parts.weekday.toLowerCase().slice(0, 3),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const fmt12 = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`;
};

function hoursFor(settings, day) {
  return settings.businessHours.find((h) => h.day === day);
}

function isClosedDate(settings, date) {
  return settings.closedDates?.find((d) => d.date === date);
}

/** Finds the next time the store opens (within 7 days), as a human label. */
function nextOpening(settings, now) {
  const base = zonedNow(settings.timezone, now);
  const todayIdx = DAY_KEYS.indexOf(base.day);
  for (let offset = 0; offset < 8; offset += 1) {
    const day = DAY_KEYS[(todayIdx + offset) % 7];
    const dateObj = new Date(now.getTime() + offset * 86400000);
    const { date } = zonedNow(settings.timezone, dateObj);
    const hours = hoursFor(settings, day);
    if (!hours || hours.closed || isClosedDate(settings, date)) continue;
    if (offset === 0 && base.minutes >= toMinutes(hours.open)) continue;
    const when = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : 'day';
    const label = when === 'day' ? day[0].toUpperCase() + day.slice(1) : when;
    return { label: `${label} at ${fmt12(hours.open)}`, parts: { when, day, time: hours.open } };
  }
  return null;
}

/**
 * Computes whether the store is open and whether it is accepting orders.
 * Enforced by the API (checkout) and displayed in the storefront banner.
 */
export function computeStoreStatus(settings, now = new Date()) {
  const { date, day, minutes } = zonedNow(settings.timezone, now);
  const hours = hoursFor(settings, day);
  const holiday = isClosedDate(settings, date);

  let isOpen;
  let reason = null;
  if (settings.mode === 'force_open') isOpen = true;
  else if (settings.mode === 'force_closed') {
    isOpen = false;
    reason = 'closed_by_store';
  } else if (holiday) {
    isOpen = false;
    reason = 'holiday';
  } else if (!hours || hours.closed) {
    isOpen = false;
    reason = 'closed_today';
  } else {
    isOpen = minutes >= toMinutes(hours.open) && minutes < toMinutes(hours.close);
    if (!isOpen) reason = 'outside_hours';
  }

  const pausedActive =
    settings.ordersPaused && (!settings.pausedUntil || new Date(settings.pausedUntil) > now);

  const next = isOpen ? null : nextOpening(settings, now);
  const acceptingOrders =
    !pausedActive && settings.mode !== 'force_closed' && (isOpen || settings.acceptOrdersWhenClosed);

  return {
    isOpen,
    reason,
    holidayReason: holiday?.reason || null,
    todayHours: hours && !hours.closed ? { open: fmt12(hours.open), close: fmt12(hours.close) } : null,
    nextOpening: isOpen ? null : (next?.label ?? null),
    // structured form for translated labels (Rev 3): { when: today|tomorrow|day, day: mon…, time: "07:00" }
    nextOpeningParts: isOpen ? null : (next?.parts ?? null),
    todayHoursRaw: hours && !hours.closed ? { open: hours.open, close: hours.close } : null,
    ordersPaused: Boolean(pausedActive),
    pauseMessage: pausedActive ? settings.pauseMessage || 'We are not taking orders right now.' : null,
    pauseMessageHi: pausedActive ? settings.pauseMessageHi || null : null,
    pausedUntil: pausedActive ? settings.pausedUntil : null,
    acceptingOrders,
    schedulesForLater: acceptingOrders && !isOpen,
  };
}
