import { LIMITS, inRange, isSafeInt } from './limits.js';
import { BASE_UNITS, DISPLAY_UNITS, baseUnitOf, factorOf } from './units.js';

/**
 * Checks a customer quantity for a loose variant. Returns null when valid, otherwise
 * { code, params } with a stable code: QTY_NOT_INTEGER, QTY_BELOW_MIN, QTY_ABOVE_MAX,
 * QTY_BAD_STEP, QTY_NOT_PRESET.
 */
export function validateLooseQty(loose, qty) {
  if (!isSafeInt(qty) || qty <= 0) return { code: 'QTY_NOT_INTEGER', params: {} };
  const ceiling = Math.min(loose.maxQty, LIMITS.LOOSE_QTY_MAX[loose.baseUnit] ?? 0);
  if (qty < loose.minQty) return { code: 'QTY_BELOW_MIN', params: { min: loose.minQty } };
  if (qty > ceiling) return { code: 'QTY_ABOVE_MAX', params: { max: ceiling } };
  if (qty % loose.stepQty !== 0) return { code: 'QTY_BAD_STEP', params: { step: loose.stepQty } };
  if (!loose.allowCustomQty && !(loose.presetQtys || []).includes(qty)) {
    return { code: 'QTY_NOT_PRESET', params: { presets: loose.presetQtys } };
  }
  return null;
}

/** Number of packs for a retail packaged variant. */
export function validatePackQty(qty) {
  if (!isSafeInt(qty) || qty <= 0) return { code: 'QTY_NOT_INTEGER', params: {} };
  if (qty > LIMITS.PACKS_PER_LINE_MAX) return { code: 'QTY_ABOVE_MAX', params: { max: LIMITS.PACKS_PER_LINE_MAX } };
  return null;
}

/** Validates wholesale packaged quantity against MOQ, increment, and bulk line ceiling. */
export function validateWholesalePackQty(variant, qty) {
  if (!isSafeInt(qty) || qty <= 0) return { code: 'QTY_NOT_INTEGER', params: {} };
  const minQty = Math.max(1, isSafeInt(variant?.minimumOrderQuantity) ? variant.minimumOrderQuantity : 1);
  const step = Math.max(1, isSafeInt(variant?.quantityIncrement) ? variant.quantityIncrement : 1);
  if (qty < minQty) return { code: 'QTY_BELOW_MIN', params: { min: minQty } };
  if (qty > LIMITS.WHOLESALE_PACKS_PER_LINE_MAX) {
    return { code: 'QTY_ABOVE_MAX', params: { max: LIMITS.WHOLESALE_PACKS_PER_LINE_MAX } };
  }
  if ((qty - minQty) % step !== 0) {
    return { code: 'QTY_BAD_STEP', params: { step, min: minQty } };
  }
  return null;
}

/** Validates any variant quantity (enforcing wholesale rules only when wholesale ordering is permitted). */
export function validateQty(variant, qty, { allowWholesale = false } = {}) {
  if ((variant?.kind || 'packaged') === 'loose') return validateLooseQty(variant.loose, qty);
  if (allowWholesale && variant?.wholesaleEnabled) return validateWholesalePackQty(variant, qty);
  return validatePackQty(qty);
}

/** Validates bulk pricing tiers (unique strictly ascending minQty, integer paise prices). */
export function validateBulkPricingTiers(tiers = []) {
  const errors = [];
  if (!Array.isArray(tiers)) return [{ field: 'bulkPricingTiers', code: 'INVALID_TIERS' }];
  if (tiers.length > LIMITS.WHOLESALE_TIERS_MAX) {
    errors.push({ field: 'bulkPricingTiers', code: 'TOO_MANY_TIERS' });
  }
  let prevMin = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    const t = tiers[i];
    if (!t || !inRange(t.minQty, 1, LIMITS.WHOLESALE_PACKS_PER_LINE_MAX)) {
      errors.push({ field: `bulkPricingTiers.${i}.minQty`, code: 'INVALID_MIN_QTY' });
    } else if (t.minQty <= prevMin) {
      errors.push({ field: `bulkPricingTiers.${i}.minQty`, code: 'TIERS_NOT_ASCENDING' });
    } else {
      prevMin = t.minQty;
    }
    if (!t || !inRange(t.pricePaise, 0, LIMITS.PACK_PRICE_MAX)) {
      errors.push({ field: `bulkPricingTiers.${i}.pricePaise`, code: 'INVALID_PRICE' });
    }
  }
  return errors;
}

/**
 * Validates a loose configuration (admin form, import, Mongoose). Returns a list of
 * { field, code } — empty when valid.
 */
export function validateLooseConfig(loose) {
  const errors = [];
  const err = (field, code) => errors.push({ field, code });
  if (!loose || typeof loose !== 'object') return [{ field: 'loose', code: 'REQUIRED' }];
  const { baseUnit, displayUnit, rate, mrpRate, minQty, stepQty, maxQty, presetQtys = [] } = loose;

  if (!BASE_UNITS.includes(baseUnit)) err('baseUnit', 'INVALID_UNIT');
  if (!DISPLAY_UNITS.includes(displayUnit) || baseUnitOf(displayUnit) !== baseUnit) err('displayUnit', 'UNIT_MEASURE_MISMATCH');

  const rateOk = (r) =>
    r && inRange(r.pricePaise, LIMITS.RATE_PRICE_MIN, LIMITS.RATE_PRICE_MAX) && inRange(r.perQty, 1, LIMITS.RATE_PER_QTY_MAX);
  if (!rateOk(rate)) err('rate', 'INVALID_RATE');
  if (mrpRate != null) {
    if (!rateOk(mrpRate)) err('mrpRate', 'INVALID_RATE');
    // mrpRate ≥ rate when normalised: mrp.p / mrp.per ≥ rate.p / rate.per
    else if (rateOk(rate) && BigInt(mrpRate.pricePaise) * BigInt(rate.perQty) < BigInt(rate.pricePaise) * BigInt(mrpRate.perQty)) {
      err('mrpRate', 'MRP_BELOW_PRICE');
    }
  }

  const ceiling = LIMITS.LOOSE_QTY_MAX[baseUnit] ?? 0;
  if (!inRange(stepQty, 1, ceiling)) err('stepQty', 'INVALID_STEP');
  if (!inRange(minQty, 1, ceiling)) err('minQty', 'INVALID_MIN');
  if (!inRange(maxQty, 1, ceiling)) err('maxQty', 'INVALID_MAX');
  if (!errors.some((e) => ['stepQty', 'minQty', 'maxQty'].includes(e.field))) {
    if (minQty % stepQty) err('minQty', 'QTY_BAD_STEP');
    if (maxQty < minQty) err('maxQty', 'MAX_BELOW_MIN');
    else if (maxQty % stepQty) err('maxQty', 'QTY_BAD_STEP');
  }

  if (!Array.isArray(presetQtys) || presetQtys.length < 1 || presetQtys.length > LIMITS.PRESETS_MAX) {
    err('presetQtys', 'PRESETS_COUNT');
  } else {
    const sorted = presetQtys.every((q, i) => i === 0 || q > presetQtys[i - 1]);
    if (!sorted) err('presetQtys', 'PRESETS_ORDER');
    if (!errors.length && presetQtys.some((q) => validateLooseQty({ ...loose, allowCustomQty: true }, q))) {
      err('presetQtys', 'PRESET_INVALID');
    }
  }
  return errors;
}

/** Display label for a loose rate, e.g. { per: 'kg', factor: 1000 }. */
export const displayFactor = (loose) => factorOf(loose.displayUnit);
