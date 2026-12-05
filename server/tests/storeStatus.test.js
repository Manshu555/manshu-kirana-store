import { describe, expect, it } from 'vitest';
import { computeStoreStatus } from '../src/services/storeStatus.service.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const base = (over = {}) => ({
  timezone: 'Asia/Kolkata',
  mode: 'auto',
  ordersPaused: false,
  pausedUntil: null,
  pauseMessage: '',
  acceptOrdersWhenClosed: true,
  closedDates: [],
  businessHours: DAYS.map((day) => ({ day, open: '07:00', close: '22:00', closed: false })),
  ...over,
});
// 2026-12-07 is a Monday. 10:00 IST = 04:30 UTC; 23:00 IST = 17:30 UTC.
const monMorning = new Date('2026-12-07T04:30:00Z');
const monNight = new Date('2026-12-07T17:30:00Z');

describe('computeStoreStatus', () => {
  it('is open within business hours (IST)', () => {
    expect(computeStoreStatus(base(), monMorning)).toMatchObject({ isOpen: true, acceptingOrders: true });
  });

  it('is closed after hours, with next opening tomorrow, still scheduling orders', () => {
    const s = computeStoreStatus(base(), monNight);
    expect(s).toMatchObject({ isOpen: false, reason: 'outside_hours', acceptingOrders: true, schedulesForLater: true });
    expect(s.nextOpening).toBe('tomorrow at 7 AM');
  });

  it('respects force_closed', () => {
    expect(computeStoreStatus(base({ mode: 'force_closed' }), monMorning)).toMatchObject({ isOpen: false, acceptingOrders: false });
  });

  it('pausing orders stops ordering but not browsing status', () => {
    const s = computeStoreStatus(base({ ordersPaused: true, pauseMessage: 'Stock taking' }), monMorning);
    expect(s).toMatchObject({ isOpen: true, ordersPaused: true, acceptingOrders: false, pauseMessage: 'Stock taking' });
  });

  it('an expired pause auto-resumes', () => {
    const s = computeStoreStatus(base({ ordersPaused: true, pausedUntil: new Date('2026-12-07T04:00:00Z') }), monMorning);
    expect(s.ordersPaused).toBe(false);
  });

  it('holidays close the store', () => {
    const s = computeStoreStatus(base({ closedDates: [{ date: '2026-12-07', reason: 'Festival' }] }), monMorning);
    expect(s).toMatchObject({ isOpen: false, reason: 'holiday', holidayReason: 'Festival' });
  });

  it('does not accept orders when closed if scheduling is disabled', () => {
    expect(computeStoreStatus(base({ acceptOrdersWhenClosed: false }), monNight).acceptingOrders).toBe(false);
  });
});
