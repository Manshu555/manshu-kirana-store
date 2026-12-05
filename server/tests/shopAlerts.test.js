import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { Product } from '../src/models/Product.js';
import { resetRazorpayGateway, setRazorpayGateway } from '../src/services/payment.service.js';
import { formatShopAlert, startShopAlerts, stopShopAlerts } from '../src/services/shopAlert.service.js';

const KEY_SECRET = 'rzp_test_secret_for_shop_alerts';
const WEBHOOK_SECRET = 'rzp_webhook_secret_for_shop_alerts';

let app;
let attaVid;
let homeSlot;
let pickupSlot;
let telegram;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaVid = String(atta.variants[0]._id);
  const home = await request(app).get('/api/v1/store/slots?method=home_delivery&pincode=110001').expect(200);
  homeSlot = home.body.data.slots.find((s) => s.dayOffset >= 1 && s.available);
  const pickup = await request(app).get('/api/v1/store/slots?method=store_pickup').expect(200);
  pickupSlot = pickup.body.data.slots.find((s) => s.dayOffset >= 1 && s.available);
  startShopAlerts({ log: { error: () => {} } });
});

afterAll(async () => {
  stopShopAlerts();
  globalThis.fetch = realFetch;
  resetRazorpayGateway();
  await teardown();
});

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = '123456:test-token';
  process.env.TELEGRAM_CHAT_ID = '987654';
  telegram = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
  globalThis.fetch = telegram;
});

afterEach(() => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  resetRazorpayGateway();
  globalThis.fetch = realFetch;
});

const sentTexts = () => telegram.mock.calls.map(([, init]) => JSON.parse(init.body).text);
const settle = () => new Promise((r) => setTimeout(r, 50));

async function customer(email) {
  const agent = request.agent(app);
  await agent.post('/api/v1/auth/register').send({ name: 'Alert Tester', email, password: 'Password123' }).expect(201);
  const addr = await agent
    .post('/api/v1/users/me/addresses')
    .send({ label: 'Home', name: 'Sunita Devi', phone: '9876501234', line1: '12 Gandhi Chowk', city: 'Delhi', pincode: '110001', isDefault: true })
    .expect(201);
  await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }) // above the minimum order.expect(200);
  return { agent, addressId: addr.body.data.address.id };
}

describe('shop alerts — one Telegram message per new order', () => {
  it('alerts once for a COD order, with order, payment, address and items; a replayed request sends nothing', async () => {
    const { agent, addressId } = await customer('alert-cod@example.com');
    const body = {
      deliveryMethod: 'home_delivery',
      addressId,
      slot: { date: homeSlot.date, windowId: homeSlot.windowId },
      paymentMethod: 'cod',
      idempotencyKey: 'alert-cod-1',
    };
    const res = await agent.post('/api/v1/orders').send(body).expect(201);
    const { orderId } = res.body.data.order;

    await vi.waitFor(() => expect(telegram).toHaveBeenCalledTimes(1));
    const [url, init] = telegram.mock.calls[0];
    expect(url).toBe('https://api.telegram.org/bot123456:test-token/sendMessage');
    const sent = JSON.parse(init.body);
    expect(sent.chat_id).toBe('987654');
    expect(sent.text).toContain(`New order ${orderId}`);
    expect(sent.text).toContain('Cash on delivery');
    expect(sent.text).toContain('Sunita Devi · 9876501234');
    expect(sent.text).toContain('12 Gandhi Chowk, Delhi – 110001');
    expect(sent.text).toMatch(/Items \(1\):\n• /);

    // Same request again (double tap / network retry): the existing order comes back, no second alert
    await agent.post('/api/v1/orders').send(body).expect((r) => expect([200, 201]).toContain(r.status));
    await settle();
    expect(telegram).toHaveBeenCalledTimes(1);
  });

  it('does not alert for an unpaid online order, alerts once when paid, and stays quiet on a repeat confirmation', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key_alerts';
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    let grandTotal = 0;
    setRazorpayGateway({
      createOrder: vi.fn(async () => ({ id: 'order_rzp_alert_1' })),
      fetchPayment: vi.fn(async (id) => ({ id, status: 'captured', currency: 'INR', order_id: 'order_rzp_alert_1', amount: grandTotal })),
      refundPayment: vi.fn(),
    });

    const { agent } = await customer('alert-online@example.com');
    const ord = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: pickupSlot.date, windowId: pickupSlot.windowId },
        paymentMethod: 'razorpay',
        idempotencyKey: 'alert-online-1',
      })
      .expect(201);
    const order = ord.body.data.order;
    grandTotal = order.pricing.grandTotal;
    expect(order.status).toBe('pending_payment');
    await settle();
    expect(telegram).not.toHaveBeenCalled(); // not a real order until it is paid

    await agent.post('/api/v1/payments/init').send({ orderId: order.orderId }).expect(200);
    const signature = crypto.createHmac('sha256', KEY_SECRET).update('order_rzp_alert_1|pay_alert_1').digest('hex');
    await agent
      .post('/api/v1/payments/verify')
      .send({ orderId: order.orderId, razorpayOrderId: 'order_rzp_alert_1', razorpayPaymentId: 'pay_alert_1', razorpaySignature: signature })
      .expect(200);

    await vi.waitFor(() => expect(telegram).toHaveBeenCalledTimes(1));
    expect(sentTexts()[0]).toContain(`New order ${order.orderId}`);
    expect(sentTexts()[0]).toContain('PAID online');
    expect(sentTexts()[0]).toContain('Store pickup');
    expect(sentTexts()[0]).toContain('Alert Tester'); // pickup: name from the account

    // Razorpay's webhook for the same payment arrives afterwards: already paid, no second alert
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_alert_1', order_id: 'order_rzp_alert_1', amount: grandTotal, currency: 'INR', status: 'captured' } } },
    });
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'))
      .set('x-razorpay-event-id', 'evt_alert_cap_1')
      .send(raw)
      .expect(200);
    await settle();
    expect(telegram).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when Telegram is not configured', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const { agent, addressId } = await customer('alert-off@example.com');
    await agent
      .post('/api/v1/orders')
      .send({ deliveryMethod: 'home_delivery', addressId, slot: { date: homeSlot.date, windowId: homeSlot.windowId }, paymentMethod: 'cod', idempotencyKey: 'alert-off-1' })
      .expect(201);
    await settle();
    expect(telegram).not.toHaveBeenCalled();
  });

  it('still places the order when Telegram fails', async () => {
    telegram.mockImplementation(async () => ({ ok: false, status: 401, json: async () => ({ description: 'Unauthorized' }) }));
    const { agent, addressId } = await customer('alert-fail@example.com');
    const res = await agent
      .post('/api/v1/orders')
      .send({ deliveryMethod: 'home_delivery', addressId, slot: { date: homeSlot.date, windowId: homeSlot.windowId }, paymentMethod: 'cod', idempotencyKey: 'alert-fail-1' })
      .expect(201);
    expect(res.body.data.order.status).toBe('Pending');
    await vi.waitFor(() => expect(telegram).toHaveBeenCalledTimes(1));
  });
});

describe('formatShopAlert', () => {
  it('keeps long orders short and shows loose quantities', () => {
    const items = Array.from({ length: 18 }, (_, n) => ({ name: `Item ${n + 1}`, variantLabel: '1 kg', qty: 1 }));
    items[0] = { name: 'Toor Dal (loose)', qty: 1500, qtyLabel: '1.5 kg' };
    const text = formatShopAlert({
      orderId: 'MKS-TEST-1',
      pricing: { grandTotal: 123450 },
      payment: { method: 'cod', status: 'pending' },
      deliveryMethod: 'home_delivery',
      deliverySlot: { date: '2026-12-07', label: '5:00 PM – 8:00 PM' },
      shippingAddress: { name: 'R', phone: '9', line1: 'L1', city: 'C', pincode: '495001' },
      items,
    });
    expect(text).toContain('₹1,234.5');
    expect(text).toContain('Home delivery · 2026-12-07 · 5:00 PM – 8:00 PM');
    expect(text).toContain('• Toor Dal (loose) — 1.5 kg');
    expect(text).toContain('…and 3 more');
  });
});
