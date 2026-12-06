import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import {
  STORE_DETAILS_DEFAULTS,
  STORE_DETAILS_MIGRATION_KEY,
  syncStoreDetailsOnce,
} from '../src/seed/syncStoreDetails.js';

let app;

beforeAll(async () => {
  app = await setupTestApp();
});

afterAll(async () => {
  await teardown();
});

describe('syncStoreDetails', () => {
  it('fills blank store contact/address fields, adds 495330 once, and preserves existing values', async () => {
    await StoreSettings.updateOne(
      { _id: 'store' },
      {
        $set: {
          contactPhone: '',
          whatsappNumber: '',
          address: '',
          city: '',
          pickupAddress: '',
          deliveryPincodes: [],
          appliedMigrations: [],
        },
      },
    );

    const first = await syncStoreDetailsOnce({ log: () => {} });
    expect(first.skipped).toBe(false);
    expect(first.report.addedPincodes).toEqual(['495330']);
    expect(first.report.updatedFields.sort()).toEqual([
      'address',
      'city',
      'contactPhone',
      'pickupAddress',
      'whatsappNumber',
    ]);

    const res = await request(app).get('/api/v1/delivery/check?pincode=495330').expect(200);
    expect(res.body.data.deliverable).toBe(true);
    expect(res.body.data.pincode).toBe('495330');
    expect(res.body.data.area).toBe(STORE_DETAILS_DEFAULTS.pincode.area);

    const pub = await request(app).get('/api/v1/settings/public').expect(200);
    expect(pub.body.data.contactPhone).toBe('+91 99078 57157');
    expect(pub.body.data.whatsappNumber).toBe('919907857157');
    expect(pub.body.data.address).toBe(STORE_DETAILS_DEFAULTS.address);
    expect(pub.body.data.city).toBe(STORE_DETAILS_DEFAULTS.city);
    expect(pub.body.data.pickupAddress).toBe(STORE_DETAILS_DEFAULTS.pickupAddress);

    const updated = await StoreSettings.get();
    expect(updated.appliedMigrations).toContain(STORE_DETAILS_MIGRATION_KEY);

    // Admin edits must stay intact and migration does not re-run.
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { contactPhone: '+91 99999 88888' } });
    const second = await syncStoreDetailsOnce({ log: () => {} });
    expect(second).toEqual({ skipped: true });
    const after = await StoreSettings.get();
    expect(after.contactPhone).toBe('+91 99999 88888');
  });
});
