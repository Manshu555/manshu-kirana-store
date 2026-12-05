import { formatQuantity } from '@mks/shared/quantity';

export function formatRupeesEn(paise) {
  const n = Number(paise) || 0;
  const whole = Math.floor(n / 100);
  const rem = n % 100;
  return `₹${rem === 0 ? whole.toLocaleString('en-IN') : `${whole.toLocaleString('en-IN')}.${String(rem).padStart(2, '0')}`}`;
}

export function formatOrderItemLineEn(item) {
  const qtyText =
    item.kind === 'loose'
      ? formatQuantity(item.qty, item.stockUnit)
      : `${item.qty} × ${item.variantLabel || 'pack'}`;
  return `• ${item.name} — ${qtyText} — ${formatRupeesEn(item.lineTotal)}`;
}

export const MESSAGES_EN = {
  whatsapp: {
    Confirmed: ({ orderId, slotLabel, storeName }) =>
      `Namaste! Your order ${orderId} at ${storeName} is confirmed. Slot: ${slotLabel}. We will update you when it is packed.`,
    Packed: ({ orderId, deliveryMethod, slotLabel, storeName, codAmount }) =>
      `Your order ${orderId} at ${storeName} is packed and ready (${deliveryMethod === 'store_pickup' ? 'Store pickup' : 'Home delivery'}, ${slotLabel}).${codAmount > 0 ? ` Amount to pay: ${formatRupeesEn(codAmount)}.` : ''}`,
    'Out for Delivery': ({ orderId, storeName, codAmount }) =>
      `Your order ${orderId} from ${storeName} is out for delivery.${codAmount > 0 ? ` Please keep ${formatRupeesEn(codAmount)} ready for cash on delivery.` : ''}`,
    Delivered: ({ orderId, storeName }) =>
      `Your order ${orderId} from ${storeName} has been delivered. Thank you for shopping with us!`,
    Cancelled: ({ orderId, storeName, reason, refundLine }) =>
      `Your order ${orderId} at ${storeName} was cancelled${reason ? ` (${reason})` : ''}.${refundLine ? ` ${refundLine}` : ''}`,
    refundLines: {
      initiated: (amount) => `Refund of ${formatRupeesEn(amount)} has been initiated to your payment method.`,
      processed: (amount) => `Refund of ${formatRupeesEn(amount)} has been completed.`,
      pending: (amount) => `Refund of ${formatRupeesEn(amount)} is being processed.`,
      failed: (amount) => `Refund of ${formatRupeesEn(amount)} needs attention; please contact the shop.`,
    },
  },
  packingSlip: {
    title: 'Packing Slip',
    orderId: 'Order ID',
    customer: 'Customer',
    slot: 'Slot',
    pickup: 'Store Pickup',
    delivery: 'Home Delivery',
    codCollect: 'Collect Cash (COD)',
    paidOnline: 'Paid Online',
    items: 'Items',
  },
};
