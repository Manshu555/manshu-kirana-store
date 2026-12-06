import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { north, routeFixtures } from './deliveryRoutes.helpers.js';
import { DeliveryCashAdjustment } from '../src/models/DeliveryCashAdjustment.js';
import { DeliveryCashCollection } from '../src/models/DeliveryCashCollection.js';
import { DeliveryCashSettlement } from '../src/models/DeliveryCashSettlement.js';
import { DeliveryPerson } from '../src/models/DeliveryPerson.js';
import { FinancialAuditLog } from '../src/models/FinancialAuditLog.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { SettlementAllocation } from '../src/models/SettlementAllocation.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import {
  confirmCashSettlement,
  createCashAdjustment,
  toStoreDateString,
} from '../src/services/deliveryCash.service.js';
import { completeStop, failStop, startRoute } from '../src/services/deliveryRoute.service.js';
import { issueDriverToken } from '../src/services/driverSession.service.js';

let app;
let admin;
let makeOrder;
let makeDriver;
let createRoute;

async function makePrepaidOrder(coordinates, prefix) {
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  const attaVid = String(atta.variants[0]._id);
  await setStock(attaVid, 500);
  await StoreSettings.updateOne({ _id: 'store' }, { $set: { upiCheckoutEnabled: true, upiId: 'shop@okaxis' } });

  const c = await registerAgent(app, prefix);
  const addr = await c.agent
    .post('/api/v1/users/me/addresses')
    .set('Origin', ORIGIN)
    .send({
      label: 'Home',
      name: 'Prepaid Priya',
      phone: '9876501235',
      line1: 'Lane 2, Jarhagaon',
      city: 'Jarhagaon',
      pincode: '495330',
      coordinates,
    })
    .expect(201);
  const slotsRes = await c.agent.get('/api/v1/store/slots?method=home_delivery&pincode=495330').expect(200);
  const slot = slotsRes.body.data.slots.find((s) => s.available);

  await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId: attaVid, qty: 4 }).expect(200);
  const ordRes = await c.agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({
      deliveryMethod: 'home_delivery',
      addressId: addr.body.data.address.id,
      slot: { date: slot.date, windowId: slot.windowId },
      paymentMethod: 'upi',
      idempotencyKey: `cash-prepaid-${prefix}-${Math.random()}`,
    })
    .expect(201);
  const orderId = ordRes.body.data.order.orderId;

  await admin.agent.post(`/api/v1/admin/orders/${orderId}/upi/verify`).set('Origin', ORIGIN).send({}).expect(200);
  await admin.agent.patch(`/api/v1/admin/orders/${orderId}/status`).set('Origin', ORIGIN).send({ status: 'Confirmed' }).expect(200);
  await admin.agent.patch(`/api/v1/admin/orders/${orderId}/status`).set('Origin', ORIGIN).send({ status: 'Packed' }).expect(200);
  const doc = await Order.findOne({ orderId }).lean();
  return { id: String(doc._id), orderId, grandTotal: doc.pricing.grandTotal };
}

async function linkAndGetHeaders(driverId, tgId) {
  const doc = await DeliveryPerson.findByIdAndUpdate(
    driverId,
    { $set: { telegramUserId: tgId, telegramChatId: tgId, linkedAt: new Date() } },
    { returnDocument: 'after' },
  );
  const { token } = issueDriverToken(doc);
  return { Authorization: `Bearer ${token}`, Origin: ORIGIN };
}

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  ({ makeOrder, makeDriver, createRoute } = await routeFixtures(app, admin, 'cash'));
}, 120_000);

afterAll(teardown);

describe('Delivery Boy Cash Collection, Daily Reconciliation & Admin Settlement', () => {
  it('1-3: COD creates one collection per order, prepaid creates none, duplicate delivery is idempotent', async () => {
    const drv = await makeDriver('Raju Cash');
    const hdrs = await linkAndGetHeaders(drv.id, '9911001100');

    const codOrder = await makeOrder(north(700));
    const prepaidOrder = await makePrepaidOrder(north(800), 'cashpre1');
    const codDoc = await Order.findById(codOrder.id).lean();
    const expectedCash = codDoc.pricing.grandTotal;

    const rRes = await createRoute([codOrder, prepaidOrder], drv);
    const route = rRes.data.route;
    await request(app).post('/api/v1/driver/route/start').set(hdrs).expect(200);

    const codStop = route.stops.find((s) => s.orderId === codOrder.orderId);
    const prepaidStop = route.stops.find((s) => s.orderId === prepaidOrder.orderId);

    // Deliver COD stop via HTTP endpoint
    await request(app).post(`/api/v1/driver/stops/${codStop.id}/deliver`).set(hdrs).send({}).expect(200);
    // Duplicate tap via HTTP and direct service must not duplicate collection
    const dupRes = await request(app).post(`/api/v1/driver/stops/${codStop.id}/deliver`).set(hdrs).send({}).expect(200);
    expect(dupRes.body.data.alreadyDone).toBe(true);
    await completeStop(route.id, codStop.id, { deliveryPersonId: drv.id });

    // Deliver prepaid online stop -> creates NO cash collection
    await request(app).post(`/api/v1/driver/stops/${prepaidStop.id}/deliver`).set(hdrs).send({}).expect(200);

    const cols = await DeliveryCashCollection.find({ driverId: drv.id }).lean();
    expect(cols).toHaveLength(1);
    expect(cols[0].orderNumber).toBe(codOrder.orderId);
    expect(cols[0].amountPaise).toBe(expectedCash);
    expect(cols[0].status).toBe('unsettled');

    const audit = await FinancialAuditLog.find({ entityId: cols[0]._id }).lean();
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe('collection_recorded');
  });

  it('4-5: Driver accesses only own ledger without customer phone PII, and cannot settle or adjust', async () => {
    const drvA = await makeDriver('Driver Alpha');
    const drvB = await makeDriver('Driver Beta');
    const hdrsA = await linkAndGetHeaders(drvA.id, '9911001101');
    const hdrsB = await linkAndGetHeaders(drvB.id, '9911001102');

    const oA = await makeOrder(north(900));
    const oB = await makeOrder(north(950));
    const rA = (await createRoute([oA], drvA)).data.route;
    const rB = (await createRoute([oB], drvB)).data.route;

    await startRoute(rA.id, { deliveryPersonId: drvA.id });
    await startRoute(rB.id, { deliveryPersonId: drvB.id });
    await completeStop(rA.id, rA.stops[0].id, { deliveryPersonId: drvA.id });
    await completeStop(rB.id, rB.stops[0].id, { deliveryPersonId: drvB.id });

    const sumA = await request(app).get('/api/v1/driver/cash-summary').set(hdrsA).expect(200);
    const sumB = await request(app).get('/api/v1/driver/cash-summary').set(hdrsB).expect(200);

    expect(sumA.body.data.recentCollections.map((c) => c.orderNumber)).toEqual([oA.orderId]);
    expect(sumB.body.data.recentCollections.map((c) => c.orderNumber)).toEqual([oB.orderId]);
    // No customer phone number leaked in driver ledger view
    expect(JSON.stringify(sumA.body.data.recentCollections)).not.toContain('9876501234');

    // Driver, customer, and unauthenticated requests cannot hit admin settlement endpoints
    const cust = await registerAgent(app, 'cash-nonadmin');
    await cust.agent
      .post('/api/v1/admin/cash-collections/settlements')
      .set('Origin', ORIGIN)
      .send({ driverId: drvA.id, amountPaise: 100 })
      .expect(403);
    await request(app)
      .post('/api/v1/admin/cash-collections/settlements')
      .set('Origin', ORIGIN)
      .send({ driverId: drvA.id, amountPaise: 100 })
      .expect(401);

    const drvAttempt = await request(app)
      .post('/api/v1/admin/cash-collections/settlements')
      .set(hdrsA)
      .send({ driverId: drvA.id, amountPaise: 100 });
    expect([401, 403]).toContain(drvAttempt.status);

    await expect(
      confirmCashSettlement({ driverId: drvA.id, amountPaise: 100 }, { _id: drvA.id, role: 'delivery' }),
    ).rejects.toThrow();
  });

  it('6-8 & 13: Partial settlements, multiple same-day deposits, carry-forward across timezone dates', async () => {
    const drv = await makeDriver('CarryForward Driver');
    const o1 = await makeOrder(north(1100));
    const o2 = await makeOrder(north(1150));
    const o1Total = (await Order.findById(o1.id).lean()).pricing.grandTotal;
    const o2Total = (await Order.findById(o2.id).lean()).pricing.grandTotal;

    const r1 = (await createRoute([o1], drv)).data.route;
    await startRoute(r1.id, { deliveryPersonId: drv.id });

    // Timestamp 2026-06-10T18:15:00Z -> 23:45 IST -> collectionDate 2026-06-10
    const day1Late = new Date('2026-06-10T18:15:00.000Z');
    // Timestamp 2026-06-10T19:00:00Z -> 00:30 IST next day -> collectionDate 2026-06-11
    const day2Early = new Date('2026-06-10T19:00:00.000Z');
    expect(toStoreDateString(day1Late, 'Asia/Kolkata')).toBe('2026-06-10');
    expect(toStoreDateString(day2Early, 'Asia/Kolkata')).toBe('2026-06-11');

    await completeStop(r1.id, r1.stops[0].id, { deliveryPersonId: drv.id, now: day1Late });

    const r2 = (await createRoute([o2], drv)).data.route;
    await startRoute(r2.id, { deliveryPersonId: drv.id });
    // Partial cash collected on o2 (collect half)
    const o2Partial = Math.floor(o2Total / 2);
    await completeStop(r2.id, r2.stops[0].id, {
      deliveryPersonId: drv.id,
      collectedAmountPaise: o2Partial,
      now: day2Early,
    });
    const o2After = await Order.findById(o2.id).lean();
    expect(o2After.payment.status).toBe('partially_paid');
    expect(o2After.payment.collectedAmountPaise).toBe(o2Partial);

    // Partial settlement #1 on 2026-06-11 (less than day 1 order total)
    const part1 = Math.floor(o1Total / 2);
    const s1Res = await admin.agent
      .post('/api/v1/admin/cash-collections/settlements')
      .set('Origin', ORIGIN)
      .send({
        driverId: drv.id,
        amountPaise: part1,
        settlementDate: '2026-06-11',
        settlementReference: 'REG-01',
      })
      .expect(201);
    expect(s1Res.body.data.settlement.outstandingAfterPaise).toBe(o1Total + o2Partial - part1);

    // Second deposit on the same date (2026-06-11) finishing Day 1 and part of Day 2
    const remDay1PlusSomeDay2 = o1Total - part1 + 100;
    await admin.agent
      .post('/api/v1/admin/cash-collections/settlements')
      .set('Origin', ORIGIN)
      .send({
        driverId: drv.id,
        amountPaise: remDay1PlusSomeDay2,
        settlementDate: '2026-06-11',
        settlementReference: 'REG-02',
      })
      .expect(201);

    // Both dates preserved accurately in reconciliation report
    const rep = await admin.agent
      .get(`/api/v1/admin/cash-collections?driverId=${drv.id}`)
      .expect(200);
    const day1Row = rep.body.data.rows.find((r) => r.date === '2026-06-10');
    const day2Row = rep.body.data.rows.find((r) => r.date === '2026-06-11');
    expect(day1Row.cashCollectedPaise).toBe(o1Total);
    expect(day1Row.cashDepositedPaise).toBe(0);
    expect(day1Row.pendingAmountPaise).toBe(0);
    expect(day1Row.settlementStatus).toBe('settled');

    expect(day2Row.cashCollectedPaise).toBe(o2Partial);
    expect(day2Row.cashDepositedPaise).toBe(part1 + remDay1PlusSomeDay2);
    expect(day2Row.pendingAmountPaise).toBe(o2Partial - 100);
    expect(day2Row.settlementStatus).toBe('partial');

    // CSV export works cleanly with UTF-8 BOM
    const csvRes = await admin.agent
      .get(`/api/v1/admin/cash-collections/export.csv?driverId=${drv.id}`)
      .expect(200);
    expect(csvRes.text).toContain('2026-06-10');
    expect(csvRes.text).toContain('2026-06-11');

    // Ledger view exposes chronological running balance
    const ledger = await admin.agent.get(`/api/v1/admin/cash-collections/drivers/${drv.id}`).expect(200);
    expect(ledger.body.data.summary.outstandingPaise).toBe(o2Partial - 100);
    expect(ledger.body.data.runningLedger.length).toBeGreaterThanOrEqual(4);
  });

  it('9: Concurrent settlement attempts cannot over-settle', async () => {
    const drv = await makeDriver('Race Driver');
    const o = await makeOrder(north(1250));
    const total = (await Order.findById(o.id).lean()).pricing.grandTotal;
    const r = (await createRoute([o], drv)).data.route;
    await startRoute(r.id, { deliveryPersonId: drv.id });
    await completeStop(r.id, r.stops[0].id, { deliveryPersonId: drv.id });

    const fire = (ref) =>
      admin.agent
        .post('/api/v1/admin/cash-collections/settlements')
        .set('Origin', ORIGIN)
        .send({ driverId: drv.id, amountPaise: total, settlementReference: ref });

    const [a, b] = await Promise.all([fire('RACE-1'), fire('RACE-2')]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(201);
    expect([409]).toContain(statuses[1]);

    const settledDocs = await DeliveryCashSettlement.find({ driverId: drv.id }).lean();
    expect(settledDocs).toHaveLength(1);
    const allocs = await SettlementAllocation.find({ driverId: drv.id }).lean();
    expect(allocs.reduce((s, x) => s + x.allocatedAmountPaise, 0)).toBe(total);
  });

  it('10-12 & 14: Failed/cancelled orders excluded, adjustments audited, settlements immutable', async () => {
    const drv = await makeDriver('Audit Driver');
    const oFail = await makeOrder(north(1300));
    const oCancel = await makeOrder(north(1350));
    const oValid = await makeOrder(north(1400));
    const validTotal = (await Order.findById(oValid.id).lean()).pricing.grandTotal;

    const r = (await createRoute([oFail, oValid], drv)).data.route;
    await startRoute(r.id, { deliveryPersonId: drv.id });

    await failStop(r.id, r.stops[0].id, {
      deliveryPersonId: drv.id,
      reason: 'customer_refused',
    });
    await admin.agent
      .post(`/api/v1/admin/orders/${oCancel.orderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reasonCode: 'customer_unreachable', reasonNote: 'Test' })
      .expect(200);

    await completeStop(r.id, r.stops[1].id, { deliveryPersonId: drv.id });

    const cols = await DeliveryCashCollection.find({ driverId: drv.id }).lean();
    expect(cols).toHaveLength(1);
    expect(cols[0].orderNumber).toBe(oValid.orderId);

    // Adjustment validation: missing/short reason rejected, unauthorized rejected
    await admin.agent
      .post('/api/v1/admin/cash-collections/adjustments')
      .set('Origin', ORIGIN)
      .send({ driverId: drv.id, direction: 'decrease', amountPaise: 500, reason: 'ok' })
      .expect(400);

    await expect(
      createCashAdjustment(
        { driverId: drv.id, direction: 'decrease', amountPaise: 500, reason: 'Driver hack' },
        { _id: drv.id, role: 'delivery' },
      ),
    ).rejects.toThrow();

    await admin.agent
      .post('/api/v1/admin/cash-collections/adjustments')
      .set('Origin', ORIGIN)
      .send({
        driverId: drv.id,
        direction: 'decrease',
        amountPaise: 500,
        reason: 'Customer paid ₹5 coin short approved by admin',
        relatedCollectionId: String(cols[0]._id),
      })
      .expect(201);

    const netSettle = validTotal - 500;
    const setRes = await admin.agent
      .post('/api/v1/admin/cash-collections/settlements')
      .set('Origin', ORIGIN)
      .send({ driverId: drv.id, amountPaise: netSettle })
      .expect(201);
    expect(setRes.body.data.settlement.outstandingAfterPaise).toBe(0);

    // Attempting to silently modify or delete historical settlements / adjustments is blocked
    await expect(
      DeliveryCashSettlement.updateOne({ _id: setRes.body.data.settlement.id }, { $set: { amountPaise: 1 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      DeliveryCashSettlement.deleteOne({ _id: setRes.body.data.settlement.id }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      DeliveryCashAdjustment.deleteMany({ driverId: drv.id }),
    ).rejects.toThrow(/immutable/i);
  });
});
