import { formatQuantity } from '@mks/shared/quantity';
import { formatRupeesEn } from './messages.en.js';

const HI_UNITS = { g: 'ग्राम', kg: 'किलो', ml: 'मि.ली.', l: 'लीटर', piece: 'पीस', packet: 'पैकेट', pack: 'पैक', dozen: 'दर्जन' };

export function formatQtyHi(qty, stockUnit) {
  const en = formatQuantity(qty, stockUnit);
  return en.replace(/\b(kg|g|ml|l|piece|packet|pack|dozen)\b/g, (u) => HI_UNITS[u] || u);
}

export function formatOrderItemLineHi(item) {
  const name = item.nameHi || item.name;
  const qtyText =
    item.kind === 'loose'
      ? formatQtyHi(item.qty, item.stockUnit)
      : `${item.qty} × ${item.variantLabel || 'पैक'}`;
  return `• ${name} — ${qtyText} — ${formatRupeesEn(item.lineTotal)}`;
}

export const MESSAGES_HI = {
  whatsapp: {
    Confirmed: ({ orderId, slotLabel, storeNameHi }) =>
      `नमस्ते! ${storeNameHi} पर आपका ऑर्डर ${orderId} पक्का हो गया है। समय: ${slotLabel}। पैक होने पर हम आपको बताएँगे।`,
    Packed: ({ orderId, deliveryMethod, slotLabel, storeNameHi, codAmount }) =>
      `${storeNameHi} पर आपका ऑर्डर ${orderId} पैक होकर तैयार है (${deliveryMethod === 'store_pickup' ? 'दुकान से लें' : 'होम डिलीवरी'}, ${slotLabel})।${codAmount > 0 ? ` देय राशि: ${formatRupeesEn(codAmount)}।` : ''}`,
    'Out for Delivery': ({ orderId, storeNameHi, codAmount }) =>
      `${storeNameHi} से आपका ऑर्डर ${orderId} डिलीवरी के लिए निकल चुका है।${codAmount > 0 ? ` कृपया ${formatRupeesEn(codAmount)} तैयार रखें।` : ''}`,
    Delivered: ({ orderId, storeNameHi }) =>
      `${storeNameHi} से आपका ऑर्डर ${orderId} पहुँच गया है। खरीदारी के लिए धन्यवाद!`,
    Cancelled: ({ orderId, storeNameHi, reason, refundLine }) =>
      `${storeNameHi} पर आपका ऑर्डर ${orderId} रद्द हो गया है${reason ? ` (${reason})` : ''}।${refundLine ? ` ${refundLine}` : ''}`,
    refundLines: {
      initiated: (amount) => `${formatRupeesEn(amount)} का रिफ़ंड शुरू कर दिया गया है।`,
      processed: (amount) => `${formatRupeesEn(amount)} का रिफ़ंड पूरा हो गया है।`,
      pending: (amount) => `${formatRupeesEn(amount)} का रिफ़ंड प्रक्रिया में है।`,
      failed: (amount) => `${formatRupeesEn(amount)} के रिफ़ंड के लिए कृपया दुकान से संपर्क करें।`,
    },
  },
  packingSlip: {
    title: 'पैकिंग पर्ची',
    orderId: 'ऑर्डर नंबर',
    customer: 'ग्राहक',
    slot: 'समय',
    pickup: 'दुकान से लें',
    delivery: 'घर पर डिलीवरी',
    codCollect: 'नकद लेना है (COD)',
    paidOnline: 'ऑनलाइन भुगतान हो चुका',
    items: 'सामान',
  },
};
