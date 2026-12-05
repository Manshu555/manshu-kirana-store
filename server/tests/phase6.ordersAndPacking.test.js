import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, pickLoose, pickPackaged, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { Order } from '../src/models/Order.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { resetRazorpayGateway, setRazorpayGateway } from '../src/services/payment.service.js';
import { reconcileVariant } from '../src/services/inventory.service.js';

let app;
let admin;
let customer;
let addressId;
let slot;

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  customer = await registerAgent(app, 'p6ord_cust');

  await StoreSettings.updateOne(
    { _id: 'store' },
    {
      $set: {
        mode: 'force_open',
        ordersPaused: false,
        deliveryEnabled: true,
        codEnabled: true,
        minOrderAmount: 1000,
        deliveryPincodes: [{ pincode: '110001', area: 'Central', isActive: true }],
        deliveryWindows: [{ id: 'morning', label: '7:00–10:00 AM', start: '07:00', end: '10:00', days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], cutoffMinutes: 0, capacity: 50, isActive: true }],
      },
    },
    { upsert: true },
  );

  const addrRes = await customer.agent
    .post('/api/v1/users/me/addresses')
    .set('Origin', ORIGIN)
    .send({
      label: 'Home',
      name: 'Ramesh Kumar',
      phone: '9876543210',
      line1: '12 Main Bazaar',
      city: 'Delhi',
      pincode: '110001',
      isDefault: true,
    });
  addressId = addrRes.body.data.address.id;

  const slotsRes = await customer.agent.get('/api/v1/store/slots?method=home_delivery&pincode=110001');
  const firstAvailable = slotsRes.body.data.slots.find((s) => s.available);
  slot = { date: firstAvailable.date, windowId: firstAvailable.windowId };
}, 120_000);

afterAll(async () => {
  resetRazorpayGateway();
  await teardown();
});

async function placeCustomerOrder({ paymentMethod = 'cod', lang = 'en', packQty = 1, looseQty = 500 } = {}) {
  const pack = await pickPackaged(0);
  const loose = await pickLoose(0);
  await setStock(pack.variantId, 20);
  await setStock(loose.variantId, 10000);

  await customer.agent
    .put('/api/v1/cart')
    .set('Origin', ORIGIN)
    .send({
      items: [
        { variantId: pack.variantId, qty: packQty },
        { variantId: loose.variantId, qty: looseQty },
      ],
    });

  const res = await customer.agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({
      deliveryMethod: 'home_delivery',
      addressId,
      slot,
      paymentMethod,
      customerLanguage: lang,
      idempotencyKey: `ord-${Date.now()}-${Math.random()}`,
    });
  expect(res.status).toBe(201);
  return { order: res.body.data.order, pack, loose };
}

describe('Phase 6.5, 6.6 & 6.11 — Admin orders, packing queue, refunds, WhatsApp links', () => {
  it('transitions COD order Confirmed -> Packed (via packing queue) -> Out for Delivery -> Delivered, collecting COD', async () => {
    const { order } = await placeCustomerOrder({ lang: 'hi', looseQty: 750 });

    // Confirm
    const confirm = await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'Confirmed' });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.order.status).toBe('Confirmed');

    // Invalid jump Confirmed -> Delivered is rejected
    const badJump = await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'Delivered' });
    expect(badJump.status).toBe(409);
    expect(badJump.body.code).toBe('INVALID_STATUS_TRANSITION');

    // Packing queue & consolidated pick list
    const queue = await admin.agent.get('/api/v1/admin/packing-queue');
    expect(queue.status).toBe(200);
    expect(queue.body.data.totalOrders).toBeGreaterThanOrEqual(1);
    const loosePick = queue.body.data.pickList.find((x) => x.kind === 'loose');
    expect(loosePick.totalQty).toBeGreaterThanOrEqual(750);

    // Reject packing with mismatched loose qty (§21.4)
    const badPack = await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/packing`)
      .set('Origin', ORIGIN)
      .send({ packedItems: order.items.map((it) => ({ variantId: it.variantId, qty: it.kind === 'loose' ? 740 : it.qty })), markPacked: true });
    expect(badPack.status).toBe(400);
    expect(badPack.body.code).toBe('PACK_QTY_MISMATCH');

    // Mark packed with exact ordered quantities
    const packOk = await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/packing`)
      .set('Origin', ORIGIN)
      .send({ packedItems: order.items.map((it) => ({ variantId: it.variantId, qty: it.qty })), markPacked: true });
    expect(packOk.status).toBe(200);
    expect(packOk.body.data.order.status).toBe('Packed');

    // WhatsApp link in customer's Hindi language + log click
    const wa = await admin.agent.get(`/api/v1/admin/orders/${order.orderId}/whatsapp-link?template=Packed`);
    expect(wa.status).toBe(200);
    expect(wa.body.data.language).toBe('hi');
    expect(wa.body.data.url).toContain('https://wa.me/919876543210?text=');
    expect(wa.body.data.text).toContain(order.orderId);

    const waLog = await admin.agent
      .post(`/api/v1/admin/orders/${order.orderId}/whatsapp-log`)
      .set('Origin', ORIGIN)
      .send({ status: 'Packed' });
    expect(waLog.status).toBe(200);
    expect(waLog.body.data.order.whatsappLog).toHaveLength(1);
    expect(waLog.body.data.order.whatsappLog[0].sentVia).toBe('click_to_chat_link');

    // Out for Delivery -> Delivered marks COD collected & paid
    await admin.agent.patch(`/api/v1/admin/orders/${order.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Out for Delivery' });
    const deliv = await admin.agent.patch(`/api/v1/admin/orders/${order.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Delivered' });
    expect(deliv.status).toBe(200);
    expect(deliv.body.data.order.payment.codCollected).toBe(true);
    expect(deliv.body.data.order.payment.status).toBe('paid');
  });

  it('cancels order with reason, restores stock, and supports gateway + manual refund confirmation', async () => {
    const { order, loose } = await placeCustomerOrder({ looseQty: 1000 });
    // Simulate a paid Razorpay order
    await Order.updateOne(
      { _id: order.id },
      { $set: { 'payment.method': 'razorpay', 'payment.status': 'paid', 'payment.razorpayPaymentId': 'pay_test_123' } },
    );

    const cancel = await admin.agent
      .post(`/api/v1/admin/orders/${order.orderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reasonCode: 'out_of_stock', reasonNote: 'Shelf empty' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.order.status).toBe('Cancelled');
    expect(cancel.body.data.order.stockRestoration.status).toBe('restored');
    expect(cancel.body.data.order.refund.status).toBe('pending');
    expect((await reconcileVariant(loose.variantId)).ok).toBe(true);

    // Initiate gateway refund with stubbed Razorpay adapter
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    setRazorpayGateway({
      async refundPayment() {
        return { id: 'rfnd_test_999' };
      },
    });
    const initRef = await admin.agent.post(`/api/v1/admin/orders/${order.orderId}/refund`).set('Origin', ORIGIN).send({});
    expect(initRef.status).toBe(200);
    expect(initRef.body.data.order.refund.status).toBe('initiated');
    expect(initRef.body.data.order.refund.reference).toBe('rfnd_test_999');

    // Manual refund recording (e.g. if admin sends via UPI directly)
    const manual = await admin.agent
      .post(`/api/v1/admin/orders/${order.orderId}/refund/manual`)
      .set('Origin', ORIGIN)
      .send({ reference: 'UPI-REF-4455', note: 'Sent via GPay', confirmed: true });
    expect(manual.status).toBe(200);
    expect(manual.body.data.order.refund.status).toBe('processed');
    expect(manual.body.data.order.refund.mode).toBe('manual');
    expect(manual.body.data.order.refund.confirmedVia).toBe('admin_manual_confirmation');
    expect(manual.body.data.order.payment.status).toBe('refunded');

    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  });
});
