import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, pickPackaged, registerAdmin, registerAgent, setStock } from './phase5.helpers.js';
import { StoreSettings } from '../src/models/StoreSettings.js';

let app;
let admin;
let customer;
let boy;
let addressId;
let slot;

async function placeCodOrder(key, qty = 2) {
  const pkg = await pickPackaged();
  await setStock(pkg.variantId, 50);
  await customer.agent
    .put('/api/v1/cart')
    .set('Origin', ORIGIN)
    .send({ items: [{ variantId: pkg.variantId, qty }] })
    .expect(200);

  const res = await customer.agent
    .post('/api/v1/orders')
    .set('Origin', ORIGIN)
    .send({
      addressId,
      deliveryMethod: 'home_delivery',
      slot,
      paymentMethod: 'cod',
      idempotencyKey: key,
    })
    .expect(201);

  return { order: res.body.data.order, pkg };
}

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
  customer = await registerAgent(app, 'dboy_cust');
  boy = await registerAgent(app, 'dboy_staff');

  await StoreSettings.updateOne(
    { _id: 'store' },
    {
      $set: {
        mode: 'force_open',
        ordersPaused: false,
        deliveryEnabled: true,
        codEnabled: true,
        minOrderAmount: 100,
        upiCheckoutEnabled: true,
        upiId: 'manshu@okaxis',
        upiPayeeName: 'Manshu Kirana Store',
        deliveryPincodes: [{ pincode: '495330', area: 'Jarhagaon', isActive: true }],
        deliveryWindows: [
          {
            id: 'morning',
            label: '7:00–10:00 AM',
            start: '07:00',
            end: '10:00',
            days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
            cutoffMinutes: 0,
            capacity: 50,
            isActive: true,
          },
        ],
      },
    },
    { upsert: true },
  );

  const addrRes = await customer.agent
    .post('/api/v1/users/me/addresses')
    .set('Origin', ORIGIN)
    .send({
      label: 'Home',
      name: 'Ramesh',
      phone: '9876543210',
      line1: 'Bus Stand, Jarhagaon',
      city: 'Jarhagaon',
      pincode: '495330',
      isDefault: true,
    })
    .expect(201);
  addressId = addrRes.body.data.address.id;

  const slotsRes = await customer.agent.get('/api/v1/store/slots?method=home_delivery&pincode=495330').expect(200);
  const firstAvailable = slotsRes.body.data.slots.find((s) => s.available);
  slot = { date: firstAvailable.date, windowId: firstAvailable.windowId };
}, 120_000);

afterAll(async () => {
  await teardown();
});

describe('Delivery boy role, Admin-only packing & UPI QR / Cash collection', () => {
  it('assigns delivery role via admin, refuses customers/guests, and blocks delivery boy from /admin packing', async () => {
    await request(app).get('/api/v1/delivery-boy/orders').expect(401);
    await customer.agent.get('/api/v1/delivery-boy/orders').expect(403);

    // Non-admin cannot promote themselves or others
    await boy.agent
      .patch(`/api/v1/admin/customers/${boy.userId}/role`)
      .set('Origin', ORIGIN)
      .send({ role: 'delivery' })
      .expect(403);

    // Admin cannot assign 'admin' role through this endpoint
    await admin.agent
      .patch(`/api/v1/admin/customers/${boy.userId}/role`)
      .set('Origin', ORIGIN)
      .send({ role: 'admin' })
      .expect(400);

    // Admin assigns delivery role
    const promo = await admin.agent
      .patch(`/api/v1/admin/customers/${boy.userId}/role`)
      .set('Origin', ORIGIN)
      .send({ role: 'delivery' })
      .expect(200);
    expect(promo.body.data.customer.role).toBe('delivery');

    // Re-login picks up new role and updated refreshTokenVersion cleanly
    await boy.agent
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: boy.email, password: 'Secret#1234' })
      .expect(200);

    // Delivery boy CAN access delivery-boy portal, CANNOT access admin packing or settings
    await boy.agent.get('/api/v1/delivery-boy/orders').expect(200);
    await boy.agent.get('/api/v1/admin/orders').expect(403);
    await boy.agent
      .patch('/api/v1/admin/orders/000000000000000000000000/packing')
      .set('Origin', ORIGIN)
      .send({ packedItems: [], markPacked: true })
      .expect(403);

    // Admin can also directly create a dedicated delivery boy account
    const createdEmail = `driver_${Date.now()}@example.com`;
    const createdRes = await admin.agent
      .post('/api/v1/admin/customers/delivery-boy')
      .set('Origin', ORIGIN)
      .send({ name: 'Manshu Rider', email: createdEmail, password: 'DriverPass123' })
      .expect(201);
    expect(createdRes.body.data.customer.role).toBe('delivery');

    await admin.agent
      .post('/api/v1/admin/customers/delivery-boy')
      .set('Origin', ORIGIN)
      .send({ name: 'Duplicate', email: createdEmail, password: 'DriverPass123' })
      .expect(409);

    const freshBoy = request.agent(app);
    const loginRes = await freshBoy
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: createdEmail, password: 'DriverPass123' })
      .expect(200);
    expect(loginRes.body.data.user.role).toBe('delivery');
    await freshBoy.get('/api/v1/delivery-boy/orders').expect(200);
    await freshBoy.get('/api/v1/admin/orders').expect(403);
  });

  it('shows only Admin-packed orders and lets delivery boy collect via Admin UPI QR or Cash', async () => {
    const { order: o1 } = await placeCodOrder('dboy-key-1', 1);
    const { order: o2 } = await placeCodOrder('dboy-key-2', 1);

    // Confirm both as Admin
    for (const o of [o1, o2]) {
      await admin.agent
        .patch(`/api/v1/admin/orders/${o.orderId}/status`)
        .set('Origin', ORIGIN)
        .send({ status: 'Confirmed' })
        .expect(200);
    }

    // Confirmed (unpacked) orders MUST NOT appear in delivery boy list, and delivery boy CANNOT deliver them
    const beforePack = await boy.agent.get('/api/v1/delivery-boy/orders').expect(200);
    expect(beforePack.body.data.items.some((x) => x.orderId === o1.orderId)).toBe(false);

    await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o1.orderId}/out-for-delivery`)
      .set('Origin', ORIGIN)
      .expect(409);

    await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o1.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({ paymentMode: 'cash' })
      .expect(409);

    // Admin packs both orders
    for (const o of [o1, o2]) {
      await admin.agent
        .patch(`/api/v1/admin/orders/${o.orderId}/packing`)
        .set('Origin', ORIGIN)
        .send({
          packedItems: o.items.map((it) => ({ variantId: it.variantId, qty: it.qty })),
          markPacked: true,
        })
        .expect(200);
    }

    const afterPack = await boy.agent.get('/api/v1/delivery-boy/orders').expect(200);
    expect(afterPack.body.data.upiConfig.upiId).toBe('manshu@okaxis');
    const fetched1 = afterPack.body.data.items.find((x) => x.orderId === o1.orderId);
    expect(fetched1).toBeTruthy();
    expect(fetched1.status).toBe('Packed');
    expect(fetched1.upiUri).toContain('pa=manshu%40okaxis');
    expect(fetched1.upiUri).toContain(`am=${(o1.pricing.grandTotal / 100).toFixed(2)}`);

    // Missing payment mode for unpaid COD fails
    await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o1.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({})
      .expect(400);

    // Collect via Admin UPI QR on o1
    const qrDeliver = await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o1.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({ paymentMode: 'upi_qr', collectionNote: 'GPay-8899' })
      .expect(200);
    expect(qrDeliver.body.data.order.status).toBe('Delivered');
    expect(qrDeliver.body.data.order.payment.codCollected).toBe(true);
    expect(qrDeliver.body.data.order.payment.collectionMethod).toBe('upi_qr');
    expect(qrDeliver.body.data.order.payment.collectionNote).toBe('GPay-8899');

    // Start delivery -> Collect Cash on o2
    await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o2.orderId}/out-for-delivery`)
      .set('Origin', ORIGIN)
      .expect(200);
    const cashDeliver = await boy.agent
      .post(`/api/v1/delivery-boy/orders/${o2.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({ paymentMode: 'cash' })
      .expect(200);
    expect(cashDeliver.body.data.order.status).toBe('Delivered');
    expect(cashDeliver.body.data.order.payment.collectionMethod).toBe('cash');

    // Verify customer sees Delivered status on their order
    const custView = await customer.agent.get(`/api/v1/orders/${o1.orderId}`).expect(200);
    expect(custView.body.data.order.status).toBe('Delivered');
    expect(custView.body.data.order.payment.collectionMethod).toBe('upi_qr');

    // Out for Delivery order with store_pickup & null shippingAddress also appears and delivers cleanly
    const pickupSlotRes = await customer.agent.get('/api/v1/store/slots?method=store_pickup').expect(200);
    const pickupSlot = pickupSlotRes.body.data.slots.find((s) => s.available);
    const pkg3 = await pickPackaged();
    await setStock(pkg3.variantId, 20);
    await customer.agent
      .put('/api/v1/cart')
      .set('Origin', ORIGIN)
      .send({ items: [{ variantId: pkg3.variantId, qty: 2 }] })
      .expect(200);
    const pickupOrdRes = await customer.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: pickupSlot.date, windowId: pickupSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'dboy-key-pickup-ofd',
      })
      .expect(201);
    const o3 = pickupOrdRes.body.data.order;
    await admin.agent.patch(`/api/v1/admin/orders/${o3.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Confirmed' }).expect(200);
    await admin.agent.patch(`/api/v1/admin/orders/${o3.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Packed' }).expect(200);
    await admin.agent.patch(`/api/v1/admin/orders/${o3.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Out for Delivery' }).expect(200);

    const listOfd = await boy.agent.get('/api/v1/delivery-boy/orders').expect(200);
    const found3 = listOfd.body.data.items.find((x) => x.orderId === o3.orderId);
    expect(found3).toBeTruthy();
    expect(found3.status).toBe('Out for Delivery');
    expect(found3.shippingAddress).toBeNull();
  });

  it('generates customer-only Delivery OTP for already-paid orders and requires it at delivery handoff', async () => {
    const pkg = await pickPackaged();
    await setStock(pkg.variantId, 30);
    await customer.agent
      .put('/api/v1/cart')
      .set('Origin', ORIGIN)
      .send({ items: [{ variantId: pkg.variantId, qty: 2 }] })
      .expect(200);

    const createRes = await customer.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({
        addressId,
        deliveryMethod: 'home_delivery',
        slot,
        paymentMethod: 'upi',
        idempotencyKey: 'dboy-upi-otp-1',
      })
      .expect(201);
    const order = createRes.body.data.order;

    // Customer submits UTR and Admin verifies UPI payment -> becomes paid & Pending
    await customer.agent
      .post(`/api/v1/payments/upi/${order.orderId}/utr`)
      .set('Origin', ORIGIN)
      .send({ utr: '123456789012' })
      .expect(200);

    // Unpaid before admin verification has no Delivery OTP yet
    const beforePay = await customer.agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(beforePay.body.data.order.deliveryOtp).toBeNull();

    await admin.agent
      .post(`/api/v1/admin/orders/${order.orderId}/upi/verify`)
      .set('Origin', ORIGIN)
      .send({})
      .expect(200);

    // Customer sees a 4-digit OTP in both My Orders list and Order Detail
    const custList = await customer.agent.get('/api/v1/orders').expect(200);
    const custItem = custList.body.data.items.find((x) => x.orderId === order.orderId);
    expect(custItem.deliveryOtp?.code).toMatch(/^\d{4}$/);

    const custDetail = await customer.agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(custDetail.body.data.order.deliveryOtp?.code).toBe(custItem.deliveryOtp.code);

    // Admin NEVER receives plaintext deliveryOtp
    const adminDetail = await admin.agent.get(`/api/v1/admin/orders/${order.orderId}`).expect(200);
    expect(adminDetail.body.data.order.deliveryOtp).toBeUndefined();

    // Admin confirms & packs order
    await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'Confirmed' })
      .expect(200);
    await admin.agent
      .patch(`/api/v1/admin/orders/${order.orderId}/packing`)
      .set('Origin', ORIGIN)
      .send({
        packedItems: order.items.map((it) => ({ variantId: it.variantId, qty: it.qty })),
        markPacked: true,
      })
      .expect(200);

    // Delivery boy sees requiresOtp: true, NEVER sees plaintext OTP
    const boyList = await boy.agent.get('/api/v1/delivery-boy/orders').expect(200);
    const boyItem = boyList.body.data.items.find((x) => x.orderId === order.orderId);
    expect(boyItem).toBeTruthy();
    expect(boyItem.requiresOtp).toBe(true);
    expect(boyItem.deliveryOtp).toBeUndefined();

    // Delivering without OTP or with wrong OTP is rejected
    const missingOtp = await boy.agent
      .post(`/api/v1/delivery-boy/orders/${order.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({})
      .expect(400);
    expect(missingOtp.body.code).toBe('DELIVERY_OTP_REQUIRED');

    const wrongOtpCode = custItem.deliveryOtp.code === '0000' ? '9999' : '0000';
    const wrongOtp = await boy.agent
      .post(`/api/v1/delivery-boy/orders/${order.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({ otp: wrongOtpCode })
      .expect(400);
    expect(wrongOtp.body.code).toBe('INVALID_DELIVERY_OTP');

    // Valid OTP completes delivery and marks OTP verified (hiding plaintext code once delivered)
    const delivered = await boy.agent
      .post(`/api/v1/delivery-boy/orders/${order.orderId}/deliver`)
      .set('Origin', ORIGIN)
      .send({ otp: custItem.deliveryOtp.code })
      .expect(200);
    expect(delivered.body.data.order.status).toBe('Delivered');
    expect(delivered.body.data.order.requiresOtp).toBe(false);

    const afterDeliver = await customer.agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(afterDeliver.body.data.order.deliveryOtp?.verified).toBe(true);
    expect(afterDeliver.body.data.order.deliveryOtp?.code).toBeNull();
  });
});
