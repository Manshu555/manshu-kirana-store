import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { DeliverySlotBooking } from '../src/models/DeliverySlotBooking.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { WebhookEvent } from '../src/models/WebhookEvent.js';
import { sweepExpiredPendingOrders } from '../src/services/expirySweep.service.js';
import { resetRazorpayGateway, setRazorpayGateway } from '../src/services/payment.service.js';

const TEST_KEY_ID = 'rzp_test_key_12345';
const TEST_KEY_SECRET = 'rzp_test_secret_very_secret_value';
const TEST_WEBHOOK_SECRET = 'rzp_webhook_secret_very_secret';

let app;
let attaVid;
let sugarVid;
let tomorrowSlot;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaVid = String(atta.variants[0]._id);

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarVid = String(sugar.variants[0]._id);

  const slotsRes = await request(app).get('/api/v1/store/slots?method=home_delivery&pincode=110001').expect(200);
  tomorrowSlot = slotsRes.body.data.slots.find((s) => s.dayOffset >= 1 && s.available);
});

afterAll(async () => {
  resetRazorpayGateway();
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  await teardown();
});

function enableTestRazorpay(mockOverrides = {}) {
  process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
  process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

  let orderCounter = 1;
  let refundCounter = 1;
  const mock = {
    createOrder: vi.fn(async () => ({ id: `order_rzp_${orderCounter++}` })),
    fetchPayment: vi.fn(async (paymentId) => ({
      id: paymentId,
      status: 'captured',
      currency: 'INR',
      order_id: 'order_rzp_1',
      amount: 0,
    })),
    refundPayment: vi.fn(async () => ({ id: `rfnd_rzp_${refundCounter++}`, status: 'processed' })),
    ...mockOverrides,
  };
  setRazorpayGateway(mock);
  return mock;
}

function disableTestRazorpay() {
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  resetRazorpayGateway();
}

function signPayment(rzpOrderId, rzpPaymentId, secret = TEST_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${rzpOrderId}|${rzpPaymentId}`).digest('hex');
}

function signWebhook(rawJsonString, secret = TEST_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(rawJsonString, 'utf8')).digest('hex');
}

async function setupCustomer(email) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Payment Tester', email, password: 'Password123' })
    .expect(201);
  const addrRes = await agent
    .post('/api/v1/users/me/addresses')
    .send({
      label: 'Home',
      name: 'Payment Tester',
      phone: '9876543210',
      line1: '15 Station Road',
      city: 'Delhi',
      pincode: '110001',
      isDefault: true,
    })
    .expect(201);
  return { agent, addressId: addrRes.body.data.address.id };
}

describe('Section 3 — Razorpay config, verification, webhooks & expiry sweep', () => {
  beforeEach(() => {
    enableTestRazorpay();
  });

  afterEach(() => {
    disableTestRazorpay();
  });

  it('returns 503 PAYMENT_UNAVAILABLE when unconfigured while COD keeps working', async () => {
    disableTestRazorpay();

    const cfg = await request(app).get('/api/v1/payments/config').expect(200);
    expect(cfg.body.data.enabled).toBe(false);
    expect(cfg.body.data.keyId).toBeNull();
    expect(cfg.body.data.codEnabled).toBe(true);

    const { agent, addressId } = await setupCustomer('pay-unconf@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }).expect(200);

    const onlineFail = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'razorpay',
        idempotencyKey: 'unconf-rzp-key',
      })
      .expect(503);
    expect(onlineFail.body.code).toBe('PAYMENT_UNAVAILABLE');

    await agent
      .post('/api/v1/payments/init')
      .send({ orderId: 'MKS-000000-0001' })
      .expect(503);

    await agent
      .post('/api/v1/payments/verify')
      .send({
        orderId: 'MKS-000000-0001',
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_123',
        razorpaySignature: 'sig_12345678',
      })
      .expect(503);

    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'abc')
      .set('x-razorpay-event-id', 'evt_unconf')
      .send('{}')
      .expect(503);

    // COD continues working cleanly
    const codOk = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'cod-while-rzp-off',
      })
      .expect(201);
    expect(codOk.body.data.order.status).toBe('Pending');
  });

  it('initializes Razorpay payment with server amount, blocks unauthorized user, rejects bad signatures & verifies valid signature', async () => {
    let expectedAmount = 0;
    const mock = enableTestRazorpay({
      createOrder: vi.fn(async ({ amount }) => {
        expectedAmount = amount;
        return { id: 'order_rzp_valid_1' };
      }),
      fetchPayment: vi.fn(async (pid) => ({
        id: pid,
        order_id: 'order_rzp_valid_1',
        amount: expectedAmount,
        currency: 'INR',
        status: 'captured',
      })),
    });

    const cfg = await request(app).get('/api/v1/payments/config').expect(200);
    expect(cfg.body.data.enabled).toBe(true);
    expect(cfg.body.data.keyId).toBe(TEST_KEY_ID);
    expect(JSON.stringify(cfg.body)).not.toContain(TEST_KEY_SECRET);
    expect(JSON.stringify(cfg.body)).not.toContain(TEST_WEBHOOK_SECRET);

    const { agent: owner } = await setupCustomer('pay-owner@example.com');
    const { agent: stranger } = await setupCustomer('pay-stranger@example.com');

    await owner.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 3 }).expect(200); // 19800
    await owner.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 500 }).expect(200); // 2500 -> subtotal 22300

    const ordRes = await owner
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'razorpay',
        idempotencyKey: 'rzp-init-1',
      })
      .expect(201);

    const order = ordRes.body.data.order;
    expect(order.status).toBe('pending_payment');
    expect(order.pricing.grandTotal).toBe(22300);

    // Unauthorized user cannot init or verify payment on owner's order
    await stranger.post('/api/v1/payments/init').send({ orderId: order.orderId, amount: 1 }).expect(404);

    // Init returns authoritative server amount and public keyId only
    const initRes = await owner
      .post('/api/v1/payments/init')
      .send({ orderId: order.orderId, amount: 100 })
      .expect(200);
    expect(initRes.body.data.keyId).toBe(TEST_KEY_ID);
    expect(initRes.body.data.amount).toBe(22300);
    expect(initRes.body.data.razorpayOrderId).toBe('order_rzp_valid_1');
    expect(mock.createOrder).toHaveBeenCalledTimes(1);
    expect(mock.createOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: 22300 }));

    // Calling init again while still pending returns the same razorpayOrderId without creating another
    const initAgain = await owner.post('/api/v1/payments/init').send({ orderId: order.orderId }).expect(200);
    expect(initAgain.body.data.razorpayOrderId).toBe('order_rzp_valid_1');
    expect(mock.createOrder).toHaveBeenCalledTimes(1);

    // Reject signature with wrong length -> 400 PAYMENT_SIGNATURE_INVALID
    const shortSig = await owner
      .post('/api/v1/payments/verify')
      .send({
        orderId: order.orderId,
        razorpayOrderId: 'order_rzp_valid_1',
        razorpayPaymentId: 'pay_test_1',
        razorpaySignature: 'short_invalid_sig',
      })
      .expect(400);
    expect(shortSig.body.code).toBe('PAYMENT_SIGNATURE_INVALID');

    // Reject wrong signature of matching length -> 400 PAYMENT_SIGNATURE_INVALID
    const validSig = signPayment('order_rzp_valid_1', 'pay_test_1');
    const badSig = `${validSig[0] === 'a' ? 'b' : 'a'}${validSig.slice(1)}`;
    const wrongSig = await owner
      .post('/api/v1/payments/verify')
      .send({
        orderId: order.orderId,
        razorpayOrderId: 'order_rzp_valid_1',
        razorpayPaymentId: 'pay_test_1',
        razorpaySignature: badSig,
      })
      .expect(400);
    expect(wrongSig.body.code).toBe('PAYMENT_SIGNATURE_INVALID');

    // Valid signature confirms order cleanly
    const verifyOk = await owner
      .post('/api/v1/payments/verify')
      .send({
        orderId: order.orderId,
        razorpayOrderId: 'order_rzp_valid_1',
        razorpayPaymentId: 'pay_test_1',
        razorpaySignature: validSig,
      })
      .expect(200);
    expect(verifyOk.body.data.order.status).toBe('Pending');
    expect(verifyOk.body.data.order.payment.status).toBe('paid');
    expect(verifyOk.body.data.order.payment.razorpayPaymentId).toBe('pay_test_1');

    // Retrieve live payment order state
    const statusRes = await owner.get(`/api/v1/payments/orders/${order.orderId}`).expect(200);
    expect(statusRes.body.data.order.payment.status).toBe('paid');
  });

  it('handles signed webhooks idempotently, handles failure + retry, and ignores duplicate captured events', async () => {
    let seq = 1;
    enableTestRazorpay({
      createOrder: vi.fn(async () => ({ id: `order_rzp_retry_${seq++}` })),
    });

    const { agent } = await setupCustomer('pay-webhook@example.com');
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }).expect(200); // 26400

    const ordRes = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'razorpay',
        idempotencyKey: 'rzp-wh-1',
      })
      .expect(201);
    const orderId = ordRes.body.data.order.orderId;

    await agent.post(`/api/v1/orders/${orderId}/retry-payment`).expect(200);

    // Invalid webhook signature -> 400 WEBHOOK_SIGNATURE_INVALID
    const failRaw = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_fail_1',
            order_id: 'order_rzp_retry_1',
            error_code: 'BAD_REQUEST_ERROR',
            error_description: 'Payment declined by bank',
          },
        },
      },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', '0000000000000000')
      .set('x-razorpay-event-id', 'evt_bad_sig')
      .send(failRaw)
      .expect(400);

    // Valid payment.failed webhook records attempt & keeps order pending_payment
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(failRaw))
      .set('x-razorpay-event-id', 'evt_fail_1')
      .send(failRaw)
      .expect(200);

    const afterFail = await agent.get(`/api/v1/orders/${orderId}`).expect(200);
    expect(afterFail.body.data.order.status).toBe('pending_payment');
    expect(afterFail.body.data.order.payment.status).toBe('failed');
    expect(afterFail.body.data.order.payment.attempts).toHaveLength(1);

    // Retry payment creates fresh razorpay order without creating second grocery order
    const retryRes = await agent.post(`/api/v1/orders/${orderId}/retry-payment`).expect(200);
    expect(retryRes.body.data.razorpayOrderId).toBe('order_rzp_retry_2');
    const ordersList = await agent.get('/api/v1/orders').expect(200);
    expect(ordersList.body.data.total).toBe(1);

    // Valid payment.captured webhook confirms order cleanly
    const capRaw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_cap_2',
            order_id: 'order_rzp_retry_2',
            amount: 26400,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(capRaw))
      .set('x-razorpay-event-id', 'evt_cap_1')
      .send(capRaw)
      .expect(200);

    // Duplicate delivery of SAME eventId -> idempotent duplicate=true
    const dupDel = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(capRaw))
      .set('x-razorpay-event-id', 'evt_cap_1')
      .send(capRaw)
      .expect(200);
    expect(dupDel.body.data.duplicate).toBe(true);

    // Different eventId for same captured payment -> state-idempotent (no duplicate Pending entry)
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(capRaw))
      .set('x-razorpay-event-id', 'evt_cap_2')
      .send(capRaw)
      .expect(200);

    // Delayed failure webhook cannot overwrite already-paid payment
    const lateFailRaw = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_late_fail', order_id: 'order_rzp_retry_2' } } },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(lateFailRaw))
      .set('x-razorpay-event-id', 'evt_late_fail')
      .send(lateFailRaw)
      .expect(200);

    const finalOrd = await agent.get(`/api/v1/orders/${orderId}`).expect(200);
    expect(finalOrd.body.data.order.status).toBe('Pending');
    expect(finalOrd.body.data.order.payment.status).toBe('paid');
    expect(finalOrd.body.data.order.statusHistory.filter((h) => h.status === 'Pending')).toHaveLength(1);

    const evtDoc = await WebhookEvent.findOne({ eventId: 'evt_cap_1' }).lean();
    expect(evtDoc.attempts).toBe(2);
  });

  it('expires pending_payment orders concurrently once, restores stock & slot, and auto-refunds late capture cleanly', async () => {
    const mock = enableTestRazorpay({
      createOrder: vi.fn(async () => ({ id: 'order_rzp_expire_1' })),
    });

    const { agent, addressId } = await setupCustomer('pay-expire@example.com');
    const sugarBefore = (await Product.findOne({ slug: 'loose-pure-sugar' }).lean()).variants[0].stock;

    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 3 }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 1000 }).expect(200);

    const ordRes = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'razorpay',
        idempotencyKey: 'rzp-expire-key-1',
      })
      .expect(201);
    const order = ordRes.body.data.order;

    await agent.post('/api/v1/payments/init').send({ orderId: order.orderId }).expect(200);

    const slotWhilePending = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: tomorrowSlot.windowId,
      method: 'home_delivery',
    }).lean();

    // Force payment expiry into past
    await Order.updateOne({ _id: order.id }, { $set: { 'payment.expiresAt': new Date(Date.now() - 60000) } });

    // Run 4 concurrent expiry workers -> exactly 1 expires it, stock restored once, slot released once
    const sweepResults = await Promise.all([
      sweepExpiredPendingOrders(),
      sweepExpiredPendingOrders(),
      sweepExpiredPendingOrders(),
      sweepExpiredPendingOrders(),
    ]);
    const totalExpired = sweepResults.reduce((acc, r) => acc + r.expired, 0);
    expect(totalExpired).toBe(1);

    const expiredOrder = await agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(expiredOrder.body.data.order.status).toBe('Cancelled');
    expect(expiredOrder.body.data.order.cancellation.reasonCode).toBe('payment_timeout');
    expect(expiredOrder.body.data.order.stockRestoration.status).toBe('restored');
    expect(expiredOrder.body.data.order.stockRestoration.slotReleased).toBe(true);

    const sugarAfterExpiry = (await Product.findOne({ slug: 'loose-pure-sugar' }).lean()).variants[0].stock;
    expect(sugarAfterExpiry).toBe(sugarBefore);

    const expireMoves = await InventoryMovement.find({ order: order.id, reason: 'payment_expired' }).lean();
    expect(expireMoves).toHaveLength(2);

    const slotAfterExpiry = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: tomorrowSlot.windowId,
      method: 'home_delivery',
    }).lean();
    expect(slotAfterExpiry.count).toBe(slotWhilePending.count - 1);

    // Late payment.captured arrives after expiry -> never revives order, triggers refund ONCE
    const lateCapRaw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_late_cap_1',
            order_id: 'order_rzp_expire_1',
            amount: order.pricing.grandTotal,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(lateCapRaw))
      .set('x-razorpay-event-id', 'evt_late_cap_1')
      .send(lateCapRaw)
      .expect(200);

    // Second different eventId for same late capture -> refund API still called only once!
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(lateCapRaw))
      .set('x-razorpay-event-id', 'evt_late_cap_2')
      .send(lateCapRaw)
      .expect(200);

    expect(mock.refundPayment).toHaveBeenCalledTimes(1);

    const afterLateCap = await agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(afterLateCap.body.data.order.status).toBe('Cancelled');
    expect(afterLateCap.body.data.order.refund).toMatchObject({
      status: 'initiated',
      reference: 'rfnd_rzp_1',
      mode: 'razorpay',
    });

    // refund.processed webhook marks payment as refunded & refund processed
    const refDoneRaw = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_rzp_1',
            payment_id: 'pay_late_cap_1',
            amount: order.pricing.grandTotal,
            status: 'processed',
          },
        },
      },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(refDoneRaw))
      .set('x-razorpay-event-id', 'evt_rfnd_done_1')
      .send(refDoneRaw)
      .expect(200);

    const refundedOrd = await agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(refundedOrd.body.data.order.payment.status).toBe('refunded');
    expect(refundedOrd.body.data.order.refund).toMatchObject({
      status: 'processed',
      confirmedVia: 'webhook',
    });
  });
});
