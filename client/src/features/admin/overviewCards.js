import { formatPrice } from '../../utils/format.js';

/**
 * Turns GET /admin/stats into the overview's sections and cards. Pure (no React) so it is unit-tested.
 * `kind` decides formatting: 'count' is a plain number, 'money' is integer paise shown in rupees.
 * Order counts and money are never mixed in one card (Phase 6.1: order count ≠ revenue).
 */
export function overviewSections(stats) {
  const o = stats.orders;
  const r = stats.revenue;
  const q = stats.queue;
  const p = stats.products;
  const c = stats.customers;
  return [
    {
      key: 'orders',
      scope: 'range',
      cards: [
        { key: 'placed', kind: 'count', value: o.placed, emphasis: true },
        { key: 'cancelled', kind: 'count', value: o.cancelled },
        { key: 'awaitingOnlinePayment', kind: 'count', value: o.awaitingOnlinePayment },
        { key: 'paymentNotCompleted', kind: 'count', value: o.paymentNotCompleted },
      ],
    },
    {
      key: 'revenue',
      scope: 'range',
      cards: [
        { key: 'netRevenue', kind: 'money', value: r.netPaise, emphasis: true, ordersHint: r.orderCount },
        { key: 'grossRevenue', kind: 'money', value: r.grossPaise },
        { key: 'refunded', kind: 'money', value: r.refundedPaise },
        { key: 'revenueOrders', kind: 'count', value: r.orderCount },
      ],
    },
    {
      key: 'queue',
      scope: 'current',
      cards: [
        { key: 'toConfirm', kind: 'count', value: q.toConfirm, attention: q.toConfirm > 0, to: '/admin/orders' },
        { key: 'toPack', kind: 'count', value: q.toPack, attention: q.toPack > 0, to: '/admin/packing' },
        { key: 'packed', kind: 'count', value: q.packed, to: '/admin/orders' },
        { key: 'outForDelivery', kind: 'count', value: q.outForDelivery, to: '/admin/orders' },
        {
          key: 'refundsNeedingAttention',
          kind: 'count',
          value: q.refundsNeedingAttention,
          attention: q.refundsNeedingAttention > 0,
          to: '/admin/orders',
        },
      ],
    },
    {
      key: 'catalogue',
      scope: 'current',
      cards: [
        { key: 'activeProducts', kind: 'count', value: p.active, to: '/admin/products' },
        { key: 'inactiveProducts', kind: 'count', value: p.inactive, to: '/admin/products' },
        { key: 'outOfStock', kind: 'count', value: p.outOfStockVariants, attention: p.outOfStockVariants > 0, variantsHint: true, to: '/admin/inventory' },
        { key: 'lowStock', kind: 'count', value: p.lowStockVariants, attention: p.lowStockVariants > 0, variantsHint: true, to: '/admin/inventory' },
        { key: 'missingHindi', kind: 'count', value: p.missingHindi, to: '/admin/products' },
        { key: 'missingImage', kind: 'count', value: p.missingImage, to: '/admin/products' },
      ],
    },
    {
      key: 'customers',
      scope: 'mixed',
      cards: [
        { key: 'customersTotal', kind: 'count', value: c.total, to: '/admin/customers' },
        { key: 'customersNew', kind: 'count', value: c.newInRange, to: '/admin/customers' },
      ],
    },
  ];
}

const countFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Card value as display text. Digits stay Western in Hindi too (ARCHITECTURE.md §22.1). */
export function formatStatValue(card) {
  const n = Number.isSafeInteger(card.value) ? card.value : 0;
  return card.kind === 'money' ? formatPrice(n) : countFormat.format(n);
}

/** True when the chosen period had any order activity worth showing in the orders/revenue sections. */
export function hasOrderActivity(stats) {
  const o = stats.orders;
  return o.placed + o.awaitingOnlinePayment + o.paymentNotCompleted > 0 || stats.revenue.orderCount > 0;
}
