/**
 * Every numeric limit in one place (ARCHITECTURE.md §5.7). Used by zod request
 * schemas, Mongoose validators and the arithmetic below — defence in depth.
 * Money is integer paise; quantities are integer packs or base units (g, ml, piece).
 */
export const LIMITS = Object.freeze({
  PACK_PRICE_MAX: 10_000_000, // ₹1,00,000 per pack
  RATE_PRICE_MIN: 1,
  RATE_PRICE_MAX: 10_000_000,
  RATE_PER_QTY_MAX: 100_000, // base units
  LOOSE_QTY_MAX: Object.freeze({ g: 50_000, ml: 50_000, piece: 500 }),
  PACKS_PER_LINE_MAX: 50,
  WHOLESALE_PACKS_PER_LINE_MAX: 5_000,
  WHOLESALE_TIERS_MAX: 10,
  UNITS_PER_PACK_MAX: 10_000,
  STOCK_MAX: 10_000_000,
  LINES_MAX: 100,
  LINE_TOTAL_MAX: 100_000_000, // ₹10,00,000
  ORDER_TOTAL_MAX: 100_000_000,
  FEE_MAX: 10_000_000,
  PRESETS_MAX: 6,
});

export const isSafeInt = (n) => typeof n === 'number' && Number.isSafeInteger(n) && !Object.is(n, -0);
export const inRange = (n, min, max) => isSafeInt(n) && n >= min && n <= max;
