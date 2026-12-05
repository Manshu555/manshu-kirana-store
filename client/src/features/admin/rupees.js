import { parseRupees } from '@mks/shared/pricing';
import { formatQuantity, parseQuantity } from '@mks/shared/quantity';
import { baseUnitOf, sameMeasure } from '@mks/shared/units';

/** Converts integer paise to a clean rupee string without floating-point arithmetic. */
export function paiseToRupeeStr(paise) {
  const n = Number(paise);
  if (!Number.isSafeInteger(n) || n < 0) return '';
  const whole = Math.floor(n / 100);
  const rem = n % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

export { parseRupees };

/** Parses a quantity input (e.g. "250 g", "1.5 kg", or plain number in fallbackUnit) into base units. */
export function parseAdminQty(input, expectedBaseUnit) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  // Plain positive number -> interpret in expectedBaseUnit
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    try {
      const p = parseQuantity(`${raw} ${expectedBaseUnit}`);
      return p.base;
    } catch {
      return null;
    }
  }
  try {
    const p = parseQuantity(raw);
    if (p.baseUnit !== expectedBaseUnit && !sameMeasure(p.baseUnit, expectedBaseUnit)) return null;
    return baseUnitOf(p.baseUnit) === expectedBaseUnit ? p.base : null;
  } catch {
    return null;
  }
}

export function formatAdminStock(stock, stockUnit) {
  if (stockUnit === 'pack') return String(stock);
  return formatQuantity(stock, stockUnit);
}
