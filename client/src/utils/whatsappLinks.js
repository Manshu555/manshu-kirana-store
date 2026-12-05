import { formatQuantity } from '@mks/shared/quantity';
import { formatPrice } from './format.js';

function normalizeIndianPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits.length >= 10 ? digits : '';
}

function capMessage(text, maxEncoded = 1800) {
  let s = String(text || '').trim();
  while (encodeURIComponent(s).length > maxEncoded && s.length > 20) {
    s = `${s.slice(0, Math.max(10, s.length - 20)).trimEnd()}…`;
  }
  return s;
}

export function buildCartWhatsappUrl({ storeWhatsapp, items, grandTotal, language = 'en' }) {
  const phone = normalizeIndianPhone(storeWhatsapp);
  if (!phone || !items?.length) return null;
  const isHi = language === 'hi';
  const lines = items
    .filter((i) => !i.unavailable)
    .map((i) => {
      const name = isHi && i.nameHi ? i.nameHi : i.name;
      const qtyText =
        i.kind === 'loose' && i.loose
          ? formatQuantity(i.qty, i.loose.baseUnit)
          : `${i.qty} × ${i.label || 'pack'}`;
      return `• ${name} (${qtyText})`;
    });
  if (!lines.length) return null;
  const header = isHi ? 'नमस्ते! मुझे ये सामान चाहिए:' : 'Namaste! I would like to order:';
  const totalLine = isHi ? `अनुमानित कुल: ${formatPrice(grandTotal)}` : `Estimated total: ${formatPrice(grandTotal)}`;
  const msg = capMessage(`${header}\n${lines.join('\n')}\n${totalLine}`);
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

export function buildOrderWhatsappUrl({ storeWhatsapp, order, language = 'en' }) {
  const phone = normalizeIndianPhone(storeWhatsapp);
  if (!phone || !order) return null;
  const isHi = language === 'hi';
  const lines = (order.items || []).map((i) => {
    const name = isHi && i.nameHi ? i.nameHi : i.name;
    const qtyText =
      i.kind === 'loose'
        ? formatQuantity(i.qty, i.stockUnit)
        : `${i.qty} × ${i.variantLabel || 'pack'}`;
    return `• ${name} — ${qtyText} — ${formatPrice(i.lineTotal)}`;
  });
  const header = isHi ? `ऑर्डर विवरण (${order.orderId}):` : `Order details (${order.orderId}):`;
  const slotLine = isHi
    ? `समय: ${order.deliverySlot?.date || ''} (${order.deliverySlot?.label || ''})`
    : `Slot: ${order.deliverySlot?.date || ''} (${order.deliverySlot?.label || ''})`;
  const totalLine = isHi ? `कुल राशि: ${formatPrice(order.pricing?.grandTotal)}` : `Total: ${formatPrice(order.pricing?.grandTotal)}`;
  const msg = capMessage(`${header}\n${lines.join('\n')}\n${slotLine}\n${totalLine}`);
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}
