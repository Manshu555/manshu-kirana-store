/**
 * Unit table. Every unit belongs to one measure with one integer base unit:
 * weight → g, volume → ml, count → piece. A dozen is 12 pieces.
 */
export const MEASURES = Object.freeze({
  weight: Object.freeze({ base: 'g', units: Object.freeze({ g: 1, kg: 1000 }) }),
  volume: Object.freeze({ base: 'ml', units: Object.freeze({ ml: 1, l: 1000 }) }),
  count: Object.freeze({ base: 'piece', units: Object.freeze({ piece: 1, packet: 1, pack: 1, dozen: 12 }) }),
});

export const BASE_UNITS = Object.freeze(['g', 'ml', 'piece']);
export const ALL_UNITS = Object.freeze(Object.values(MEASURES).flatMap((m) => Object.keys(m.units)));
/** Units a loose variant may be shown in. */
export const DISPLAY_UNITS = Object.freeze(['kg', 'g', 'l', 'ml', 'piece', 'packet']);

export function measureOf(unit) {
  for (const [name, m] of Object.entries(MEASURES)) if (unit in m.units) return name;
  return null;
}

export function baseUnitOf(unit) {
  const m = measureOf(unit);
  return m ? MEASURES[m].base : null;
}

/** How many base units one `unit` is (kg → 1000). */
export function factorOf(unit) {
  const m = measureOf(unit);
  return m ? MEASURES[m].units[unit] : null;
}

export const sameMeasure = (a, b) => measureOf(a) !== null && measureOf(a) === measureOf(b);
