import { baseUnitOf, factorOf } from './units.js';
import { isSafeInt } from './limits.js';

const UNIT_ALIASES = {
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', gr: 'g', 'ग्राम': 'g',
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', 'किलो': 'kg',
  ml: 'ml', millilitre: 'ml', milliliter: 'ml', 'मि.ली.': 'ml',
  l: 'l', lt: 'l', ltr: 'l', litre: 'l', liter: 'l', litres: 'l', liters: 'l', 'लीटर': 'l',
  pc: 'piece', pcs: 'piece', piece: 'piece', pieces: 'piece', 'पीस': 'piece',
  packet: 'packet', packets: 'packet', pack: 'pack', packs: 'pack',
  dozen: 'dozen', 'दर्जन': 'dozen',
};

/**
 * Parses "1.5 kg", "750 g", "1 l", "6 pcs" → { base: 1500, baseUnit: 'g', unit: 'kg' }.
 * Decimal handling is string based (no floating point); "1,5 kg" is rejected.
 * Returns { error: 'QTY_PARSE' } or { error: 'QTY_NOT_INTEGER' } when invalid.
 */
export function parseQuantity(input) {
  const m = String(input ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .match(/^\+?(\d{1,7})(?:\.(\d{1,3}))?\s*([a-z.ऀ-ॿ]+)$/u);
  if (!m) return { error: 'QTY_PARSE' };
  const unit = UNIT_ALIASES[m[3]];
  if (!unit) return { error: 'QTY_PARSE' };
  const factor = factorOf(unit);
  const frac = m[2] || '';
  // value = int.frac → base = (int * 10^d + frac) * factor / 10^d, all integers
  const scale = 10 ** frac.length;
  const scaled = Number(m[1]) * scale + (frac ? Number(frac) : 0);
  const numerator = scaled * factor;
  if (numerator % scale !== 0) return { error: 'QTY_NOT_INTEGER' };
  const base = numerator / scale;
  if (!isSafeInt(base) || base <= 0) return { error: 'QTY_PARSE' };
  return { base, baseUnit: baseUnitOf(unit), unit };
}

function decimal(intVal, divisor) {
  const whole = Math.floor(intVal / divisor);
  const rest = intVal % divisor;
  if (!rest) return String(whole);
  const digits = String(divisor).length - 1;
  return `${whole}.${String(rest).padStart(digits, '0').replace(/0+$/, '')}`;
}

/**
 * Splits a base quantity into a readable value + unit: 1500 g → { value: '1.5', unit: 'kg' },
 * 750 g → { value: '750', unit: 'g' }. Pass `unit` to force a display unit.
 */
export function quantityParts(base, baseUnit, unit) {
  if (!isSafeInt(base)) return { value: '0', unit: baseUnit };
  if (unit && baseUnitOf(unit) === baseUnit) return { value: decimal(base, factorOf(unit)), unit };
  if (baseUnit === 'g' && base >= 1000) return { value: decimal(base, 1000), unit: 'kg' };
  if (baseUnit === 'ml' && base >= 1000) return { value: decimal(base, 1000), unit: 'l' };
  return { value: String(base), unit: baseUnit };
}

export const DEFAULT_UNIT_LABELS = { g: 'g', kg: 'kg', ml: 'ml', l: 'L', piece: 'pc', packet: 'packet', pack: 'pack', dozen: 'dozen' };

/** "1.5 kg" (or "1.5 किलो" with Hindi labels). */
export function formatQuantity(base, baseUnit, { unit, labels = DEFAULT_UNIT_LABELS } = {}) {
  const p = quantityParts(base, baseUnit, unit);
  return `${p.value} ${labels[p.unit] ?? p.unit}`;
}
