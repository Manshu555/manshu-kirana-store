import { describe, expect, it } from 'vitest';
import en from '../../i18n/locales/en/driver.json';
import hi from '../../i18n/locales/hi/driver.json';

const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

describe('driver app translations', () => {
  it('Hindi and English have the same keys, and every failure reason is labelled', () => {
    expect(keys(hi).sort()).toEqual(keys(en).sort());
    for (const r of ['customer_unreachable', 'customer_not_home', 'address_not_found', 'customer_refused', 'payment_issue', 'vehicle_problem', 'other']) {
      expect(en.reasons[r]).toBeTruthy();
      expect(hi.reasons[r]).toBeTruthy();
    }
  });
});
