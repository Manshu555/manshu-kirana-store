import { describe, expect, it } from 'vitest';
import { driverOptions, locationAgeMinutes, selectAll, selectionSummary, toggleSelection } from './routeAdmin.js';

describe('admin route helpers', () => {
  it('selection never exceeds the stop limit', () => {
    let s = new Set();
    s = toggleSelection(s, 'a', 2);
    s = toggleSelection(s, 'b', 2);
    s = toggleSelection(s, 'c', 2);
    expect([...s]).toEqual(['a', 'b']);
    s = toggleSelection(s, 'a', 2);
    expect([...s]).toEqual(['b']);
    expect([...selectAll(new Set(['z']), ['a', 'b', 'c'], 3)]).toEqual(['z', 'a', 'b']);
  });

  it('sums cash to collect in integer paise, only for unpaid COD', () => {
    const orders = [
      { id: 'a', payment: { method: 'cod', status: 'pending' }, grandTotalPaise: 12345 },
      { id: 'b', payment: { method: 'razorpay', status: 'paid' }, grandTotalPaise: 50000 },
      { id: 'c', payment: { method: 'cod', status: 'pending' }, grandTotalPaise: 5, lastDeliveryFailure: { reason: 'customer_unreachable' } },
    ];
    expect(selectionSummary(orders, new Set(['a', 'b', 'c']))).toEqual({ count: 3, codPaise: 12350, failedBefore: 1 });
  });

  it('lists free, linked drivers first and blocks busy ones', () => {
    const opts = driverOptions([
      { id: '1', name: 'Zed', active: true, telegramLinked: true, activeRoute: { routeId: 'ROUTE-0001' } },
      { id: '2', name: 'Amit', active: true, telegramLinked: false, activeRoute: null },
      { id: '3', name: 'Bina', active: true, telegramLinked: true, activeRoute: null },
      { id: '4', name: 'Old', active: false, telegramLinked: true, activeRoute: null },
    ]);
    expect(opts.map((o) => o.id)).toEqual(['3', '2', '1']);
    expect(opts.find((o) => o.id === '1').disabled).toBe(true);
  });

  it('reports location age in minutes', () => {
    expect(locationAgeMinutes({ location: { at: new Date(1_000_000).toISOString() } }, 1_000_000 + 5 * 60000)).toBe(5);
    expect(locationAgeMinutes({ location: { at: null } })).toBeNull();
  });
});
