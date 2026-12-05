import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  PriceError,
  computeLineBreakdown,
  formatQuantity,
  lineMrp,
  linePrice,
  parseQuantity,
  parseRupees,
  pricePerDisplayUnit,
  rateAmount,
  resolvePackagedUnitPrice,
  sumPaise,
  validateBulkPricingTiers,
  validateLooseConfig,
  validateLooseQty,
  validatePackQty,
  validateQty,
  validateWholesalePackQty,
} from '../index.js';

const toor = {
  kind: 'loose',
  loose: {
    baseUnit: 'g',
    displayUnit: 'kg',
    rate: { pricePaise: 12000, perQty: 1000 },
    mrpRate: { pricePaise: 14000, perQty: 1000 },
    minQty: 250,
    stepQty: 50,
    maxQty: 10000,
    presetQtys: [250, 500, 1000, 2000],
    allowCustomQty: true,
  },
};
const codeOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e instanceof PriceError ? e.code : `unexpected ${e}`;
  }
  return null;
};

describe('loose price calculation', () => {
  it('prices the worked examples at ₹120/kg', () => {
    expect([250, 500, 750, 1000, 2500].map((q) => linePrice(toor, q))).toEqual([3000, 6000, 9000, 12000, 30000]);
  });
  it('prices the sugar ₹50/kg example accurately in paise', () => {
    const sugar = { ...toor, loose: { ...toor.loose, rate: { pricePaise: 5000, perQty: 1000 } } };
    expect([250, 500, 750, 1000, 2000, 5000].map((q) => linePrice(sugar, q))).toEqual([1250, 2500, 3750, 5000, 10000, 25000]);
  });
  it('rounds half-up once per line', () => {
    expect(rateAmount({ pricePaise: 12345, perQty: 1000 }, 250)).toBe(3086); // 3086.25
    expect(rateAmount({ pricePaise: 1, perQty: 2 }, 1)).toBe(1); // 0.5 → 1
    expect(rateAmount({ pricePaise: 1, perQty: 3 }, 1)).toBe(0); // 0.33 → 0
  });
  it('computes MRP lines and per-display-unit prices', () => {
    expect(lineMrp(toor, 500)).toBe(7000);
    expect(lineMrp({ ...toor, loose: { ...toor.loose, mrpRate: undefined } }, 500)).toBeNull();
    expect(pricePerDisplayUnit(toor.loose)).toBe(12000);
  });
  it('keeps packaged pricing unchanged', () => {
    expect(linePrice({ price: 5900 }, 3)).toBe(17700);
    expect(lineMrp({ mrp: 6500 }, 2)).toBe(13000);
  });
});

describe('overflow and invalid inputs', () => {
  const bad = [0, -1, 12.5, '500', NaN, Infinity, -0, Number.MAX_SAFE_INTEGER + 1, 1e20, '1e3'];
  it.each(bad)('rejects quantity %s', (q) => {
    expect(codeOf(() => linePrice(toor, q))).toBe('QTY_NOT_INTEGER');
  });
  it.each([Number.MAX_SAFE_INTEGER, 1e20, Infinity, '1e3', 0, 10_000_001])('rejects rate %s', (p) => {
    expect(codeOf(() => rateAmount({ pricePaise: p, perQty: 1000 }, 500))).toBe('INVALID_RATE');
  });
  it('accepts the maximum rate × 50 kg only within the line cap', () => {
    // ₹1,00,000 per kg × 1 kg = 1e7 paise: fine
    expect(rateAmount({ pricePaise: 10_000_000, perQty: 1000 }, 1000)).toBe(10_000_000);
    // ₹1,00,000 per gram × 50 kg = 5e11 paise: above the line cap
    expect(codeOf(() => rateAmount({ pricePaise: 10_000_000, perQty: 1 }, 50_000))).toBe('LINE_TOTAL_TOO_LARGE');
  });
  it('rejects packaged lines above the pack cap and invalid prices', () => {
    expect(codeOf(() => linePrice({ price: 100 }, 51))).toBe('QTY_ABOVE_MAX');
    expect(codeOf(() => linePrice({ price: 1e20 }, 1))).toBe('INVALID_PRICE');
    expect(codeOf(() => linePrice({ price: -5 }, 1))).toBe('INVALID_PRICE');
  });
  it('rejects order totals above the cap without wrapping', () => {
    const lines = Array(100).fill(LIMITS.LINE_TOTAL_MAX);
    expect(codeOf(() => sumPaise(lines))).toBe('ORDER_TOTAL_TOO_LARGE');
    expect(sumPaise([LIMITS.ORDER_TOTAL_MAX])).toBe(LIMITS.ORDER_TOTAL_MAX);
  });
  it('BigInt and Number arithmetic agree on 10,000 random in-range cases', () => {
    let seed = 42;
    const rnd = (n) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return 1 + (seed % n);
    };
    for (let i = 0; i < 10_000; i += 1) {
      const rate = { pricePaise: rnd(100_000), perQty: rnd(5000) };
      const qty = rnd(50_000);
      const expected = Math.floor((2 * qty * rate.pricePaise + rate.perQty) / (2 * rate.perQty));
      if (expected > LIMITS.LINE_TOTAL_MAX) expect(codeOf(() => rateAmount(rate, qty))).toBe('LINE_TOTAL_TOO_LARGE');
      else expect(rateAmount(rate, qty)).toBe(expected);
    }
  });
  it('parses rupee strings without floating point', () => {
    expect(parseRupees('52.50')).toBe(5250);
    expect(parseRupees('52.5')).toBe(5250);
    expect(parseRupees('0.07')).toBe(7);
    expect(parseRupees('52')).toBe(5200);
    for (const s of ['52.505', '1,000', '1e3', '-5', '', 'abc', '.5']) expect(parseRupees(s)).toBeNull();
  });
});

describe('quantity rules', () => {
  it('validates minimum, step, maximum and presets', () => {
    expect(validateLooseQty(toor.loose, 200)).toEqual({ code: 'QTY_BELOW_MIN', params: { min: 250 } });
    expect(validateLooseQty(toor.loose, 275).code).toBe('QTY_BAD_STEP');
    expect(validateLooseQty(toor.loose, 10050).code).toBe('QTY_ABOVE_MAX');
    expect(validateLooseQty(toor.loose, 12.5).code).toBe('QTY_NOT_INTEGER');
    expect(validateLooseQty(toor.loose, 750)).toBeNull();
    const presetsOnly = { ...toor.loose, allowCustomQty: false };
    expect(validateLooseQty(presetsOnly, 750).code).toBe('QTY_NOT_PRESET');
    for (const q of presetsOnly.presetQtys) expect(validateLooseQty(presetsOnly, q)).toBeNull();
  });
  it('applies the global ceiling even when maxQty is higher', () => {
    expect(validateLooseQty({ ...toor.loose, maxQty: 999_999 }, 50_050).code).toBe('QTY_ABOVE_MAX');
  });
  it('validates pack counts', () => {
    expect(validatePackQty(1)).toBeNull();
    expect(validatePackQty(0).code).toBe('QTY_NOT_INTEGER');
    expect(validatePackQty(51).code).toBe('QTY_ABOVE_MAX');
  });
  it('validates loose configurations', () => {
    expect(validateLooseConfig(toor.loose)).toEqual([]);
    const fields = (cfg) => validateLooseConfig({ ...toor.loose, ...cfg }).map((e) => `${e.field}:${e.code}`);
    expect(fields({ displayUnit: 'l' })).toContain('displayUnit:UNIT_MEASURE_MISMATCH');
    expect(fields({ mrpRate: { pricePaise: 10000, perQty: 1000 } })).toContain('mrpRate:MRP_BELOW_PRICE');
    expect(fields({ minQty: 275 })).toContain('minQty:QTY_BAD_STEP');
    expect(fields({ maxQty: 100 })).toContain('maxQty:MAX_BELOW_MIN');
    expect(fields({ presetQtys: [500, 250] })).toContain('presetQtys:PRESETS_ORDER');
    expect(fields({ presetQtys: [260] })).toContain('presetQtys:PRESET_INVALID');
    expect(fields({ rate: { pricePaise: 0, perQty: 1000 } })).toContain('rate:INVALID_RATE');
  });
});

describe('quantities', () => {
  it('parses quantity strings into base units', () => {
    expect(parseQuantity('1.5 kg')).toEqual({ base: 1500, baseUnit: 'g', unit: 'kg' });
    expect(parseQuantity('750 g')).toMatchObject({ base: 750, baseUnit: 'g' });
    expect(parseQuantity('1 l')).toMatchObject({ base: 1000, baseUnit: 'ml' });
    expect(parseQuantity('2 dozen')).toMatchObject({ base: 24, baseUnit: 'piece' });
    expect(parseQuantity('1.5 किलो')).toMatchObject({ base: 1500, baseUnit: 'g' });
    expect(parseQuantity('1,5 kg').error).toBe('QTY_PARSE');
    expect(parseQuantity('1.5 g').error).toBe('QTY_NOT_INTEGER');
    expect(parseQuantity('5 bananas').error).toBe('QTY_PARSE');
    expect(parseQuantity('-1 kg').error).toBe('QTY_PARSE');
  });
  it('formats base quantities for display', () => {
    expect(formatQuantity(1500, 'g')).toBe('1.5 kg');
    expect(formatQuantity(750, 'g')).toBe('750 g');
    expect(formatQuantity(1250, 'ml')).toBe('1.25 L');
    expect(formatQuantity(1000, 'g')).toBe('1 kg');
    expect(formatQuantity(750, 'g', { unit: 'kg' })).toBe('0.75 kg');
    expect(formatQuantity(1500, 'g', { labels: { kg: 'किलो', g: 'ग्राम' } })).toBe('1.5 किलो');
  });
});

describe('wholesale packaging rules & tiered pricing', () => {
  const crate = {
    kind: 'packaged',
    price: 48000,
    mrp: 52000,
    wholesaleEnabled: true,
    minimumOrderQuantity: 2,
    quantityIncrement: 2,
    wholesalePrice: 44000,
    bulkPricingTiers: [
      { minQty: 5, pricePaise: 42000 },
      { minQty: 10, pricePaise: 40000 },
    ],
    returnablePackagingEnabled: true,
    crateDeposit: 5000,
  };

  it('enforces MOQ, increment, and bulk line limits only in wholesale mode', () => {
    expect(validateWholesalePackQty(crate, 1)).toEqual({ code: 'QTY_BELOW_MIN', params: { min: 2 } });
    expect(validateWholesalePackQty(crate, 3)).toEqual({ code: 'QTY_BAD_STEP', params: { step: 2, min: 2 } });
    expect(validateWholesalePackQty(crate, 4)).toBeNull();
    expect(validateWholesalePackQty(crate, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX + 1).code).toBe('QTY_ABOVE_MAX');
    expect(validateQty(crate, 60, { allowWholesale: true })).toBeNull();
    expect(validateQty(crate, 60, { allowWholesale: false }).code).toBe('QTY_ABOVE_MAX');
  });

  it('computes retail, base wholesale, and bulk tier unit prices + optional crate deposit accurately', () => {
    expect(resolvePackagedUnitPrice(crate, 10, { allowWholesale: false })).toEqual({
      unitPrice: 48000,
      priceMode: 'retail',
      tierMinQty: null,
    });
    expect(resolvePackagedUnitPrice(crate, 2, { allowWholesale: true })).toEqual({
      unitPrice: 44000,
      priceMode: 'wholesale',
      tierMinQty: null,
    });
    expect(resolvePackagedUnitPrice(crate, 6, { allowWholesale: true })).toEqual({
      unitPrice: 42000,
      priceMode: 'tier',
      tierMinQty: 5,
    });
    expect(resolvePackagedUnitPrice(crate, 12, { allowWholesale: true })).toEqual({
      unitPrice: 40000,
      priceMode: 'tier',
      tierMinQty: 10,
    });

    const b = computeLineBreakdown(crate, 6, { allowWholesale: true });
    expect(b).toEqual({
      unitPrice: 42000,
      lineTotal: 252000,
      lineMrp: 312000,
      priceMode: 'tier',
      tierMinQty: 5,
      crateDepositPerUnit: 5000,
      crateDepositTotal: 30000,
    });

    // Disabled returnable packaging must never charge crateDeposit
    const nonReturnable = { ...crate, returnablePackagingEnabled: false };
    expect(computeLineBreakdown(nonReturnable, 4, { allowWholesale: true }).crateDepositTotal).toBe(0);
  });

  it('validates ascending unique bulkPricingTiers', () => {
    expect(validateBulkPricingTiers(crate.bulkPricingTiers)).toEqual([]);
    expect(
      validateBulkPricingTiers([
        { minQty: 5, pricePaise: 42000 },
        { minQty: 5, pricePaise: 40000 },
      ])[0].code,
    ).toBe('TIERS_NOT_ASCENDING');
  });
});
