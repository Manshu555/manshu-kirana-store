import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { DeliverySlotBooking } from '../src/models/DeliverySlotBooking.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { User } from '../src/models/User.js';
import { migrateDailyBatch } from '../src/scripts/migrate-daily-batch.js';

let productDoc;

beforeAll(async () => {
  await setupTestApp();
  productDoc = await Product.findOne().lean();
});

afterAll(teardown);

function makeOrderPayload(userId, overrides = {}) {
  const variant = productDoc.variants[0];
  return {
    orderId: `MKS-261205-${Math.floor(1000 + Math.random() * 9000)}`,
    user: userId,
    items: [
      {
        product: productDoc._id,
        variantId: variant._id,
        sku: variant.sku,
        name: productDoc.name,
        variantLabel: variant.label,
        kind: variant.kind || 'packaged',
        stockUnit: variant.kind === 'loose' ? variant.loose?.baseUnit || 'g' : 'pack',
        qty: 1,
        price: variant.price,
        mrp: variant.mrp,
        lineTotal: variant.price,
        lineMrp: variant.mrp,
      },
    ],
    shippingAddress: {
      label: 'Home',
      name: 'Stage One Tester',
      phone: '9876543210',
      line1: '12 Market Road',
      city: 'Delhi',
      pincode: '110001',
    },
    deliveryMethod: 'home_delivery',
    deliverySlot: {
      date: '2026-12-06',
      windowId: 'evening',
      label: '5:00 PM – 8:30 PM',
      start: '17:00',
      end: '20:30',
    },
    pricing: {
      itemsTotal: variant.price,
      mrpTotal: variant.mrp,
      couponDiscount: 0,
      deliveryFee: 3000,
      grandTotal: variant.price + 3000,
    },
    payment: { method: 'cod', status: 'pending' },
    status: 'Confirmed',
    idempotencyKey: `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

describe('Stage 1 — Daily batch schema additions, validation & migration', () => {
  it('StoreSettings provides safe defaults and leaves storeCoordinates unset until configured', async () => {
    const s = await StoreSettings.get();
    expect(s.storeCoordinates).toBeNull();
    expect(s.deliveryRadiusKm).toBe(10);
    expect(s.dailyCutoffTime).toBe('17:00');
    expect(s.dailyDeliveryWindow).toMatchObject({
      label: 'After 5:00 PM Daily Batch',
      start: '17:00',
      end: '21:00',
    });
    // Legacy fields preserved
    expect(Array.isArray(s.deliveryPincodes)).toBe(true);
    expect(Array.isArray(s.deliveryWindows)).toBe(true);
    expect(Array.isArray(s.pickupWindows)).toBe(true);
    expect(typeof s.maxDaysAhead).toBe('number');
  });

  it('rejects invalid coordinates, partial coordinates, and invalid radius/times on StoreSettings', async () => {
    const s = await StoreSettings.get();

    const invalidCases = [
      { storeCoordinates: { lat: 90.1, lng: 77.2 } },
      { storeCoordinates: { lat: -91, lng: 77.2 } },
      { storeCoordinates: { lat: 28.6, lng: 180.5 } },
      { storeCoordinates: { lat: 28.6, lng: -181 } },
      { storeCoordinates: { lat: Number.NaN, lng: 77.2 } },
      { storeCoordinates: { lat: 28.6 } },
      { storeCoordinates: { lng: 77.2 } },
      { storeCoordinates: {} },
      { deliveryRadiusKm: 0 },
      { deliveryRadiusKm: -5 },
      { deliveryRadiusKm: 101 },
      { deliveryRadiusKm: Number.POSITIVE_INFINITY },
      { dailyCutoffTime: '25:00' },
      { dailyCutoffTime: '9:00' },
      { dailyDeliveryWindow: { label: 'Bad', start: '20:00', end: '17:00' } },
    ];

    for (const patch of invalidCases) {
      const probe = new StoreSettings({ ...s.toObject(), _id: 'probe', ...patch });
      await expect(probe.validate()).rejects.toThrow();
    }

    // Valid coordinates & radius boundaries pass cleanly
    const validProbe = new StoreSettings({
      ...s.toObject(),
      _id: 'valid-probe',
      storeCoordinates: { lat: -90, lng: 180 },
      deliveryRadiusKm: 0.5,
      dailyCutoffTime: '00:00',
      dailyDeliveryWindow: { label: 'Morning Batch', start: '07:00', end: '10:00' },
    });
    await expect(validProbe.validate()).resolves.toBeUndefined();
  });

  it('supports optional coordinates on User addresses and rejects invalid coordinates', async () => {
    const userWithoutCoords = await User.create({
      name: 'No Coords User',
      email: 'nocoords@example.com',
      password: 'Password123',
      addresses: [
        {
          name: 'Amit Sharma',
          phone: '9876543210',
          line1: '14 Main Street',
          city: 'Delhi',
          pincode: '110001',
        },
      ],
    });
    expect(userWithoutCoords.addresses[0].coordinates).toBeNull();

    // Reject out-of-range latitude on address update
    userWithoutCoords.addresses[0].coordinates = { lat: 95, lng: 77.2 };
    await expect(userWithoutCoords.save()).rejects.toThrow();

    // Valid coordinates save cleanly
    userWithoutCoords.addresses[0].coordinates = { lat: 28.6139, lng: 77.209 };
    await userWithoutCoords.save();
    const reloaded = await User.findById(userWithoutCoords._id).lean();
    expect(reloaded.addresses[0].coordinates).toEqual({ lat: 28.6139, lng: 77.209 });
  });

  it('reads historical Orders without new fields and accepts additive coordinates, distanceKm, and deliveryBatch', async () => {
    const user = await User.findOne({ email: 'nocoords@example.com' }).lean();
    const legacyId = new mongoose.Types.ObjectId();
    const legacyOrderRaw = {
      _id: legacyId,
      ...makeOrderPayload(user._id, { orderId: 'MKS-261205-0001' }),
    };
    await Order.collection.insertOne(legacyOrderRaw);

    const legacyRead = await Order.findById(legacyId);
    expect(legacyRead.orderId).toBe('MKS-261205-0001');
    expect(legacyRead.deliverySlot.windowId).toBe('evening');
    expect(legacyRead.deliveryBatch).toBeNull();
    expect(legacyRead.shippingAddress.coordinates).toBeNull();
    expect(legacyRead.shippingAddress.distanceKm).toBeNull();
    await expect(legacyRead.validate()).resolves.toBeUndefined();

    // Additive Order fields validate cleanly
    const batchOrder = await Order.create(
      makeOrderPayload(user._id, {
        orderId: 'MKS-261205-0002',
        shippingAddress: {
          label: 'Home',
          name: 'Stage One Tester',
          phone: '9876543210',
          line1: '12 Market Road',
          city: 'Delhi',
          pincode: '110001',
          coordinates: { lat: 28.62, lng: 77.21 },
          distanceKm: 3.4,
        },
        deliveryBatch: {
          date: '2026-12-06',
          cutoffTime: '16:00',
          label: '5:00 PM – 8:00 PM',
          start: '17:00',
          end: '20:00',
          placedAfterCutoff: true,
        },
      }),
    );
    expect(batchOrder.shippingAddress.distanceKm).toBe(3.4);
    expect(batchOrder.deliveryBatch.placedAfterCutoff).toBe(true);
    expect(batchOrder.deliverySlot.windowId).toBe('evening');

    // Negative distanceKm rejected
    batchOrder.shippingAddress.distanceKm = -1;
    await expect(batchOrder.validate()).rejects.toThrow();
  });

  it('migrates legacy StoreSettings cleanly in dry-run & idempotent --apply without touching orders or bookings', async () => {
    // Seed a legacy StoreSettings doc lacking Stage 1 fields, plus an old DeliverySlotBooking
    await StoreSettings.collection.deleteMany({});
    await StoreSettings.collection.insertOne({
      _id: 'store',
      storeName: 'Legacy Kirana',
      deliveryFee: 4500,
      deliveryDays: ['mon', 'wed', 'fri'],
      deliveryPincodes: [{ pincode: '110001', area: 'Old Area', isActive: true }],
      deliveryWindows: [{ id: 'morning', label: '8–10 AM', start: '08:00', end: '10:00' }],
    });

    await DeliverySlotBooking.create({
      date: '2026-12-06',
      windowId: 'evening',
      method: 'home_delivery',
      count: 4,
    });

    const beforeOrder = await Order.collection.findOne({ orderId: 'MKS-261205-0001' });
    const beforeBooking = await DeliverySlotBooking.collection.findOne({ date: '2026-12-06', windowId: 'evening' });

    // 1. Legacy StoreSettings remains readable through Mongoose before migration
    const readableBefore = await StoreSettings.get();
    expect(readableBefore.storeName).toBe('Legacy Kirana');
    expect(readableBefore.deliveryFee).toBe(4500);
    expect(readableBefore.storeCoordinates).toBeNull();

    // 2. Dry-run performs zero writes
    const dryRun = await migrateDailyBatch({ apply: false, quiet: true });
    expect(dryRun.applied).toBe(false);
    expect(dryRun.storeSettingsFound).toBe(true);
    expect(dryRun.storeSettingsNeedsUpdate).toBe(true);
    expect(dryRun.updated).toBe(0);
    const rawAfterDry = await StoreSettings.collection.findOne({ _id: 'store' });
    expect(rawAfterDry.deliveryRadiusKm).toBeUndefined();
    expect(rawAfterDry.dailyCutoffTime).toBeUndefined();
    expect(rawAfterDry.dailyDeliveryWindow).toBeUndefined();

    // 3. Apply backfills missing defaults, leaves storeCoordinates unset, preserves admin settings
    const applied1 = await migrateDailyBatch({ apply: true, quiet: true });
    expect(applied1.applied).toBe(true);
    expect(applied1.updated).toBe(1);
    const rawAfterApply = await StoreSettings.collection.findOne({ _id: 'store' });
    expect(rawAfterApply.deliveryRadiusKm).toBe(10);
    expect(rawAfterApply.dailyCutoffTime).toBe('17:00');
    expect(rawAfterApply.dailyDeliveryWindow).toEqual({
      label: 'After 5:00 PM Daily Batch',
      start: '17:00',
      end: '21:00',
    });
    expect(rawAfterApply.storeCoordinates).toBeUndefined();
    // Preserved legacy settings
    expect(rawAfterApply.deliveryFee).toBe(4500);
    expect(rawAfterApply.deliveryDays).toEqual(['mon', 'wed', 'fri']);
    expect(rawAfterApply.deliveryPincodes).toHaveLength(1);
    expect(rawAfterApply.deliveryWindows).toHaveLength(1);

    // 4. Customize admin settings and verify re-running --apply is idempotent and never overwrites admin values
    await StoreSettings.collection.updateOne(
      { _id: 'store' },
      { $set: { deliveryRadiusKm: 7.5, dailyCutoffTime: '14:30' } },
    );
    const applied2 = await migrateDailyBatch({ apply: true, quiet: true });
    expect(applied2.storeSettingsNeedsUpdate).toBe(false);
    expect(applied2.updated).toBe(0);
    const rawAfterSecond = await StoreSettings.collection.findOne({ _id: 'store' });
    expect(rawAfterSecond.deliveryRadiusKm).toBe(7.5);
    expect(rawAfterSecond.dailyCutoffTime).toBe('14:30');
    expect(rawAfterSecond.storeCoordinates).toBeUndefined();

    // 5. Existing Orders and DeliverySlotBooking records are completely untouched
    const afterOrder = await Order.collection.findOne({ orderId: 'MKS-261205-0001' });
    const afterBooking = await DeliverySlotBooking.collection.findOne({ date: '2026-12-06', windowId: 'evening' });
    expect(afterOrder).toEqual(beforeOrder);
    expect(afterBooking).toEqual(beforeBooking);
  });
});
