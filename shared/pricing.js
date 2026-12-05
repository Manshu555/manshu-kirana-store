import { LIMITS, inRange, isSafeInt } from './limits.js';
import { factorOf } from './units.js';

/** Thrown for any price/quantity input outside the limits in §5.7. `code` is stable for translation. */
export class PriceError extends Error {
  constructor(code, params = {}) {
    super(code);
    this.name = 'PriceError';
    this.code = code;
    this.params = params;
  }
}

function need(cond, code, params) {
  if (!cond) throw new PriceError(code, params);
}

function capped(big, cap, code) {
  if (big > BigInt(cap)) throw new PriceError(code, { max: cap });
  return Number(big);
}

/** Exact half-up rounding of qty × pricePaise / perQty, in BigInt. */
export function rateAmount(rate, qty) {
  need(rate && inRange(rate.pricePaise, LIMITS.RATE_PRICE_MIN, LIMITS.RATE_PRICE_MAX), 'INVALID_RATE');
  need(inRange(rate.perQty, 1, LIMITS.RATE_PER_QTY_MAX), 'INVALID_RATE');
  need(isSafeInt(qty) && qty > 0, 'QTY_NOT_INTEGER');
  const q = BigInt(qty);
  const p = BigInt(rate.pricePaise);
  const per = BigInt(rate.perQty);
  const big = (2n * q * p + per) / (2n * per);
  return capped(big, LIMITS.LINE_TOTAL_MAX, 'LINE_TOTAL_TOO_LARGE');
}

const kindOf = (variant) => variant?.kind || 'packaged';

/** Line total in paise for a variant and an integer quantity (packs, or base units for loose). */
export function linePrice(variant, qty) {
  if (kindOf(variant) === 'loose') {
    need(isSafeInt(qty) && qty > 0, 'QTY_NOT_INTEGER');
    return rateAmount(variant.loose.rate, qty);
  }
  need(inRange(variant?.price, 0, LIMITS.PACK_PRICE_MAX), 'INVALID_PRICE');
  need(isSafeInt(qty) && qty > 0, 'QTY_NOT_INTEGER');
  need(qty <= LIMITS.PACKS_PER_LINE_MAX, 'QTY_ABOVE_MAX', { max: LIMITS.PACKS_PER_LINE_MAX });
  return capped(BigInt(variant.price) * BigInt(qty), LIMITS.LINE_TOTAL_MAX, 'LINE_TOTAL_TOO_LARGE');
}

/** Line MRP in paise, or null when the loose variant has no MRP rate. */
export function lineMrp(variant, qty) {
  if (kindOf(variant) === 'loose') {
    return variant.loose.mrpRate ? rateAmount(variant.loose.mrpRate, qty) : null;
  }
  need(inRange(variant?.mrp, 0, LIMITS.PACK_PRICE_MAX), 'INVALID_PRICE');
  return capped(BigInt(variant.mrp) * BigInt(qty), LIMITS.LINE_TOTAL_MAX, 'LINE_TOTAL_TOO_LARGE');
}

/** Sums paise amounts in BigInt and checks the order cap once. */
export function sumPaise(amounts, cap = LIMITS.ORDER_TOTAL_MAX, code = 'ORDER_TOTAL_TOO_LARGE') {
  let total = 0n;
  for (const a of amounts) {
    need(isSafeInt(a) && a >= 0, 'INVALID_PRICE');
    total += BigInt(a);
  }
  return capped(total, cap, code);
}

/** Price for one display unit of a loose variant (₹120 per kg) — for labels and filters. */
export function pricePerDisplayUnit(loose, which = 'rate') {
  const rate = loose?.[which === 'mrp' ? 'mrpRate' : 'rate'];
  if (!rate) return null;
  return rateAmount(rate, factorOf(loose.displayUnit));
}

/**
 * Converts a rupee string ("52.50", "52.5", "52") to paise without floating point.
 * Returns null for anything else (3+ decimals, commas, exponents, negatives).
 */
export function parseRupees(input) {
  const m = String(input ?? '').trim().match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  return isSafeInt(paise) ? paise : null;
}
