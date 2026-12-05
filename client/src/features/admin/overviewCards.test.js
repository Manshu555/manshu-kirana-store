import { describe, expect, it } from 'vitest';
import { formatStatValue, hasOrderActivity, overviewSections } from './overviewCards.js';

const stats = {
  orders: { placed: 7, cancelled: 2, awaitingOnlinePayment: 1, paymentNotCompleted: 1 },
  revenue: { orderCount: 6, grossPaise: 161050, refundedPaise: 30000, netPaise: 131050 },
  queue: { toConfirm: 2, toPack: 1, packed: 0, outForDelivery: 1, refundsNeedingAttention: 1 },
  products: { active: 120, inactive: 3, outOfStockVariants: 4, lowStockVariants: 9, missingHindi: 2, missingImage: 0 },
  customers: { total: 1250, newInRange: 5 },
};
const zero = {
  orders: { placed: 0, cancelled: 0, awaitingOnlinePayment: 0, paymentNotCompleted: 0 },
  revenue: { orderCount: 0, grossPaise: 0, refundedPaise: 0, netPaise: 0 },
  queue: { toConfirm: 0, toPack: 0, packed: 0, outForDelivery: 0, refundsNeedingAttention: 0 },
  products: { active: 0, inactive: 0, outOfStockVariants: 0, lowStockVariants: 0, missingHindi: 0, missingImage: 0 },
  customers: { total: 0, newInRange: 0 },
};
const cardsOf = (s) => Object.fromEntries(overviewSections(s).flatMap((sec) => sec.cards.map((c) => [c.key, c])));

describe('overview cards', () => {
  it('shows paise as rupees and counts as plain numbers', () => {
    const c = cardsOf(stats);
    expect(formatStatValue(c.netRevenue)).toBe('₹1,310.50');
    expect(formatStatValue(c.grossRevenue)).toBe('₹1,610.50');
    expect(formatStatValue(c.refunded)).toBe('₹300');
    expect(formatStatValue(c.placed)).toBe('7');
    expect(formatStatValue(c.customersTotal)).toBe('1,250');
  });

  it('never mixes order counts and money: every orders card is a count, every money card is paise', () => {
    const sections = Object.fromEntries(overviewSections(stats).map((s) => [s.key, s]));
    expect(sections.orders.cards.every((c) => c.kind === 'count')).toBe(true);
    const revenueKinds = Object.fromEntries(sections.revenue.cards.map((c) => [c.key, c.kind]));
    expect(revenueKinds).toEqual({ netRevenue: 'money', grossRevenue: 'money', refunded: 'money', revenueOrders: 'count' });
    for (const s of ['queue', 'catalogue', 'customers']) expect(sections[s].cards.every((c) => c.kind === 'count')).toBe(true);
    // counts never get a currency sign
    for (const card of overviewSections(stats).flatMap((s) => s.cards)) {
      expect(formatStatValue(card).startsWith('₹')).toBe(card.kind === 'money');
    }
  });

  it('orders placed and revenue orders are separate numbers', () => {
    const c = cardsOf(stats);
    expect(c.placed.value).toBe(7);
    expect(c.revenueOrders.value).toBe(6);
  });

  it('flags work that needs attention only when there is some', () => {
    expect(cardsOf(stats).toConfirm.attention).toBe(true);
    expect(cardsOf(zero).toConfirm.attention).toBe(false);
    expect(cardsOf(zero).lowStock.attention).toBe(false);
  });

  it('zeros render as 0 / ₹0, and an empty period has no order activity', () => {
    const c = cardsOf(zero);
    expect(formatStatValue(c.netRevenue)).toBe('₹0');
    expect(formatStatValue(c.placed)).toBe('0');
    expect(hasOrderActivity(zero)).toBe(false);
    expect(hasOrderActivity(stats)).toBe(true);
    expect(hasOrderActivity({ ...zero, orders: { ...zero.orders, awaitingOnlinePayment: 1 } })).toBe(true);
  });

  it('a malformed value shows 0, never NaN', () => {
    expect(formatStatValue({ kind: 'money', value: undefined })).toBe('₹0');
    expect(formatStatValue({ kind: 'count', value: 1.5 })).toBe('0');
  });
});
