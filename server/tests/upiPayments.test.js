import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, currentStock, pickPackaged, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { Order } from '../src/models/Order.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { sweepExpiredPendingOrders } from '../src/services/expirySweep.service.js';

// Direct UPI: no gateway and no network. The shop's UPI ID is a made-up test value.
const UPI_ID = 'teststore@okaxis';

let app;
let admin;
let variantId;
let pickupSlot;
let keySeq = 0;
let utrSeq = 100000000000;
const nextUtr = () => String(++utrSeq);

async function placeUpiOrder(agent, { expectStatus = 201 } = {}) {
  await agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId, qty: 2 }).expect(200);
  const res = await agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({
      deliveryMethod: 'store_pickup',
      slot: { date: pickupSlot.date, windowId: pickupSlot.windowId },
      paymentMethod: 'upi',
      idempotencyKey: `upi-test-${++keySeq}`,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(expectStatus);
  return res.body.data?.order;
}
const sendUtr = (agent, orderId, utr) =>
  agent.post(`/api/v1/payments/upi/${orderId}/utr`).set('Origin', ORIGIN).send({ utr });
const adminPost = (path, body = {}) => admin.agent.post(`/api/v1/admin${path}`).set('Origin', ORIGIN).send(body);

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  const pick = await pickPackaged(0);
  variantId = pick.variantId;
  await setStock(variantId, 500);
  await StoreSettings.updateOne({ _id: 'store' }, { $set: { minOrderAmount: 0 } }, { upsert: true });
  const slots = await request(app).get('/api/v1/store/slots?method=store_pickup').expect(200);
  pickupSlot = slots.body.data.slots.find((s) => s.available);
});
afterAll(teardown);

describe('direct UPI checkout', () => {
  it('is off until the shop saves a UPI ID', async () => {
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { upiId: '', upiCheckoutEnabled: true } });
    const cfg = await request(app).get('/api/v1/payments/config').expect(200);
    expect(cfg.body.data.upi).toEqual({ enabled: false, upiId: null, payeeName: null, qrUrl: null });
    const c = await registerAgent(app, 'upi-off');
    const res = await c.agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId, qty: 1 }).expect(200);
    expect(res.status).toBe(200);
    const order = await c.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({ deliveryMethod: 'store_pickup', slot: { date: pickupSlot.date, windowId: pickupSlot.windowId }, paymentMethod: 'upi', idempotencyKey: 'upi-off-1' });
    expect(order.status).toBe(503);

    await StoreSettings.updateOne({ _id: 'store' }, { $set: { upiId: UPI_ID, upiCheckoutEnabled: false } });
    expect((await request(app).get('/api/v1/payments/config')).body.data.upi.enabled).toBe(false);
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { upiCheckoutEnabled: true, upiPayeeName: 'Test Store' } });
    const on = await request(app).get('/api/v1/payments/config').expect(200);
    expect(on.body.data.upi).toMatchObject({ enabled: true, upiId: UPI_ID, payeeName: 'Test Store' });
  });

  it('holds the order until the customer reports a UTR, then hands it to the shop to verify', async () => {
    const c = await registerAgent(app, 'upi-pay');
    const before = await currentStock(variantId);
    const order = await placeUpiOrder(c.agent);
    expect(order.status).toBe('pending_payment');
    expect(order.payment).toMatchObject({ method: 'upi', status: 'pending', upi: { verification: 'awaiting_utr', utr: null } });
    expect(await currentStock(variantId)).toBe(before - 2); // stock reserved

    const details = await c.agent.get(`/api/v1/payments/upi/${order.orderId}`).expect(200);
    const link = new URL(details.body.data.payLink);
    expect(link.protocol).toBe('upi:');
    expect(link.searchParams.get('pa')).toBe(UPI_ID);
    expect(link.searchParams.get('am')).toBe((order.pricing.grandTotal / 100).toFixed(2));
    expect(details.body.data.amount).toBe(order.pricing.grandTotal);

    // Someone else's order is invisible
    const stranger = await registerAgent(app, 'upi-stranger');
    await stranger.agent.get(`/api/v1/payments/upi/${order.orderId}`).expect(404);
    expect((await sendUtr(stranger.agent, order.orderId, nextUtr())).status).toBe(404);

    expect((await sendUtr(c.agent, order.orderId, '12345')).status).toBe(400);
    expect((await sendUtr(c.agent, order.orderId, 'ABCDEFGHIJKL')).status).toBe(400);

    const utr = nextUtr();
    const sent = await sendUtr(c.agent, order.orderId, utr).expect(200);
    expect(sent.body.data.order.status).toBe('Pending');
    expect(sent.body.data.order.payment).toMatchObject({ status: 'pending', expiresAt: null, upi: { verification: 'submitted', utr } });
    expect((await sendUtr(c.agent, order.orderId, utr).expect(200)).body.data.alreadySubmitted).toBe(true);
    expect((await sendUtr(c.agent, order.orderId, nextUtr())).body.code).toBe('UTR_ALREADY_SUBMITTED');

    // The same UTR cannot pay for a second order
    const second = await placeUpiOrder(c.agent);
    const reused = await sendUtr(c.agent, second.orderId, utr);
    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe('UTR_ALREADY_USED');

    // Shop sees it in "payment to verify", and can search by UTR
    const list = await admin.agent.get('/api/v1/admin/orders?paymentVerification=upi_to_verify').expect(200);
    expect(list.body.data.items.map((o) => o.orderId)).toContain(order.orderId);
    expect(list.body.data.items.map((o) => o.orderId)).not.toContain(second.orderId);
    const byUtr = await admin.agent.get(`/api/v1/admin/orders?q=${utr}`).expect(200);
    expect(byUtr.body.data.items.map((o) => o.orderId)).toEqual([order.orderId]);

    // Customers cannot verify their own payment
    expect((await c.agent.post(`/api/v1/admin/orders/${order.orderId}/upi/verify`).set('Origin', ORIGIN).send({})).status).toBe(403);

    const verified = await adminPost(`/orders/${order.orderId}/upi/verify`).expect(200);
    expect(verified.body.data.order.payment).toMatchObject({ status: 'paid', upi: { verification: 'verified', utr } });
    expect(verified.body.data.order.payment.paidAt).toBeTruthy();
    // Repeating is harmless; rejecting a verified payment is refused
    await adminPost(`/orders/${order.orderId}/upi/verify`).expect(200);
    expect((await adminPost(`/orders/${order.orderId}/upi/reject`)).body.code).toBe('ORDER_NOT_ELIGIBLE');

    // Cancelling a paid UPI order leaves a manual refund for the shop to record
    const cancelled = await adminPost(`/orders/${order.orderId}/cancel`, { reasonCode: 'out_of_stock' }).expect(200);
    expect(cancelled.body.data.order.refund).toMatchObject({ status: 'pending', mode: 'manual', amount: order.pricing.grandTotal });
    const refunded = await adminPost(`/orders/${order.orderId}/refund/manual`, { reference: 'UPI-BACK-1', confirmed: true }).expect(200);
    expect(refunded.body.data.order.refund.status).toBe('processed');
  });

  it('rejecting a reported payment cancels the order and releases its stock', async () => {
    const c = await registerAgent(app, 'upi-reject');
    const before = await currentStock(variantId);
    const order = await placeUpiOrder(c.agent);
    await sendUtr(c.agent, order.orderId, nextUtr()).expect(200);
    const res = await adminPost(`/orders/${order.orderId}/upi/reject`, { reason: 'Not in bank statement' }).expect(200);
    expect(res.body.data.order.status).toBe('Cancelled');
    expect(res.body.data.order.payment).toMatchObject({ status: 'failed', upi: { verification: 'rejected', rejectReason: 'Not in bank statement' } });
    expect(await currentStock(variantId)).toBe(before);
    expect((await Order.findOne({ orderId: order.orderId }).lean()).cancellation.reasonCode).toBe('payment_failed');
  });

  it('the shop can mark paid an order whose customer never sent the UTR', async () => {
    const c = await registerAgent(app, 'upi-nounr');
    const order = await placeUpiOrder(c.agent);
    await adminPost(`/orders/${order.orderId}/upi/verify`, { utr: '12' }).expect(400);
    const utr = nextUtr();
    const res = await adminPost(`/orders/${order.orderId}/upi/verify`, { utr }).expect(200);
    expect(res.body.data.order.status).toBe('Pending');
    expect(res.body.data.order.payment).toMatchObject({ status: 'paid', expiresAt: null, upi: { verification: 'verified', utr } });
  });

  it('unpaid orders expire after the payment window; reported ones do not', async () => {
    const c = await registerAgent(app, 'upi-expiry');
    const silent = await placeUpiOrder(c.agent);
    const reported = await placeUpiOrder(c.agent);
    await sendUtr(c.agent, reported.orderId, nextUtr()).expect(200);

    const later = new Date(Date.now() + 3 * 60 * 60 * 1000);
    await sweepExpiredPendingOrders({ now: later });
    const s = await Order.findOne({ orderId: silent.orderId }).lean();
    expect(s.status).toBe('Cancelled');
    expect(s.cancellation.reasonCode).toBe('payment_timeout');
    expect(s.stockRestoration.status).toBe('restored');
    const r = await Order.findOne({ orderId: reported.orderId }).lean();
    expect(r.status).toBe('Pending');
    expect(r.stockRestoration.status).toBe('not_required');

    const late = await sendUtr(c.agent, silent.orderId, nextUtr());
    expect(late.body.code).toBe('ORDER_EXPIRED');
  });
});
