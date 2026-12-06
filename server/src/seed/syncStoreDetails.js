import { StoreSettings } from '../models/StoreSettings.js';

export const STORE_DETAILS_MIGRATION_KEY = 'store-details-jarhagaon-495330-2026-12';

export const STORE_DETAILS_DEFAULTS = Object.freeze({
  contactPhone: '+91 99078 57157',
  whatsappNumber: '919907857157',
  address: 'Shop No. 05, Bus Stand, Jarhagaon, Pendridih',
  city: 'Mungeli District, Chhattisgarh 495330',
  pickupAddress: 'Shop No. 05, Bus Stand, Jarhagaon, Pendridih, Mungeli District, Chhattisgarh 495330',
  pincode: {
    pincode: '495330',
    area: 'Jarhagaon, Pendridih (Mungeli)',
    fee: null,
    isActive: true,
  },
});

const FILL_IF_BLANK_FIELDS = ['contactPhone', 'whatsappNumber', 'address', 'city', 'pickupAddress'];

/**
 * Fills blank store contact/address fields and ensures Jarhagaon pincode 495330
 * is active in `StoreSettings.deliveryPincodes` without overwriting existing admin edits.
 */
export async function syncStoreDetails({ apply = true, log = () => {} } = {}) {
  const settings = await StoreSettings.get();
  const report = { updatedFields: [], addedPincodes: [], activatedPincodes: [] };
  const set = {};

  for (const field of FILL_IF_BLANK_FIELDS) {
    if (!String(settings[field] || '').trim()) {
      set[field] = STORE_DETAILS_DEFAULTS[field];
      report.updatedFields.push(field);
    }
  }

  const existingPincodes = Array.isArray(settings.deliveryPincodes)
    ? settings.deliveryPincodes.map((p) => (p.toObject ? p.toObject() : { ...p }))
    : [];
  const targetIdx = existingPincodes.findIndex((p) => p.pincode === STORE_DETAILS_DEFAULTS.pincode.pincode);
  let nextPincodes = null;

  if (targetIdx === -1) {
    nextPincodes = [...existingPincodes, { ...STORE_DETAILS_DEFAULTS.pincode }];
    report.addedPincodes.push(STORE_DETAILS_DEFAULTS.pincode.pincode);
  } else if (existingPincodes[targetIdx].isActive === false) {
    nextPincodes = existingPincodes.map((p, i) => (i === targetIdx ? { ...p, isActive: true } : p));
    report.activatedPincodes.push(STORE_DETAILS_DEFAULTS.pincode.pincode);
  }

  if (nextPincodes) {
    set.deliveryPincodes = nextPincodes;
  }

  if (apply && Object.keys(set).length > 0) {
    await StoreSettings.updateOne({ _id: 'store' }, { $set: set });
    log(`updated StoreSettings fields: ${Object.keys(set).join(', ')}`);
  }

  return report;
}

/** Runs once on persistent DB boot if not yet marked applied in StoreSettings. */
export async function syncStoreDetailsOnce({ log = console.log } = {}) {
  const settings = await StoreSettings.get();
  if ((settings.appliedMigrations || []).includes(STORE_DETAILS_MIGRATION_KEY)) {
    return { skipped: true };
  }
  const report = await syncStoreDetails({ apply: true, log });
  await StoreSettings.updateOne(
    { _id: 'store' },
    { $addToSet: { appliedMigrations: STORE_DETAILS_MIGRATION_KEY } },
  );
  return { skipped: false, report };
}
