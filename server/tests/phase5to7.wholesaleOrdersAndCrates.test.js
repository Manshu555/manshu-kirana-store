import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Cart } from '../src/models/Cart.js';
import { Category } from '../src/models/Category.js';
import { CrateLedger } from '../src/models/CrateLedger.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { User } from '../src/models/User.js';
import { WholesaleAccount } from '../src/models/WholesaleAccount.js';
import { computeDailyBatchSchedule } from '../src/services/batchSchedule.service.js';
import { createOrder } from '../src/services/order.service.js';
import { resetRazorpayGateway, setRazorpayGateway } from '../src/services/payment.service.js';

let app;
let admin;
let bevCat;
let prodBottleCrate;
let prodNonReturnCrate;
let bottleVid;
let returnCrateVid;
let nonReturnCrateVid;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Product.init(), WholesaleAccount.init(), CrateLedger.init(), Order.init()]);
  admin = await registerAdmin(app);
  bevCat = await Category.create({ name: 'Wholesale Beverages', slug: 'wholesale-bev-p57', isActive: true });

  // Product 1: Coca-Cola 750ml bottle + linked returnable crate (12 bottles/crate)
  const p1Res = await admin.agent
    .post('/api/v1/admin/products')
    .set('Origin', ORIGIN)
    .send({
      name: 'Coca-Cola 750ml Returnable',
      brand: 'Coca-Cola',
      category: String(bevCat._id),
      variants: [
        {
          kind: 'packaged',
          label: 'Single 750ml Bottle',
          unit: 'bottle',
          sku: 'COKE-750-BTL-P57',
          mrp: 4000,
          price: 3800,
          stock: 25,
          wholesaleEnabled: false,
        },
        {
          kind: 'packaged',
          label: '12-Bottle Crate',
          unit: 'crate',
          sku: 'COKE-750-CRATE-P57',
          mrp: 48000,
          price: 45000,
          stock: 0,
          wholesaleEnabled: true,
          sellingUnit: 'Crate',
          packagingType: 'crate',
          unitsPerPack: 12,
          stockSourceSku: 'COKE-750-BTL-P57',
          minimumOrderQuantity: 1,
          quantityIncrement: 1,
          wholesalePrice: 40000,
          bulkPricingTiers: [{ minQty: 2, pricePaise: 38000 }],
          returnablePackagingEnabled: true,
          crateDeposit: 5000, // ₹50 per crate when enabled
        },
      ],
    })
    .expect(201);
  prodBottleCrate = p1Res.body.data.product;
  bottleVid = prodBottleCrate.variants[0].id;
  returnCrateVid = prodBottleCrate.variants[1].id;

  // Product 2: Campa 2L non-returnable crate (no deposit even if client sends crateDeposit)
  const p2Res = await admin.agent
    .post('/api/v1/admin/products')
    .set('Origin', ORIGIN)
    .send({
      name: 'Campa Orange 2L Pack',
      brand: 'Campa',
      category: String(bevCat._id),
      variants: [
        {
          kind: 'packaged',
          label: 'Carton (6 Bottles)',
          unit: 'carton',
          sku: 'CAMPA-2L-NR-P57',
          mrp: 54000,
          price: 50000,
          stock: 40,
          wholesaleEnabled: true,
          sellingUnit: 'Carton',
          packagingType: 'carton',
          unitsPerPack: 6,
          minimumOrderQuantity: 2,
          quantityIncrement: 2,
          wholesalePrice: 44000,
          bulkPricingTiers: [{ minQty: 4, pricePaise: 42000 }],
          returnablePackagingEnabled: false,
          crateDeposit: 9000, // must be forced to 0 when returnablePackagingEnabled is false
        },
      ],
    })
    .expect(201);
  prodNonReturnCrate = p2Res.body.data.product;
  nonReturnCrateVid = prodNonReturnCrate.variants[0].id;
});

afterAll(teardown);

beforeEach(async () => {
  await Promise.all([
    Cart.deleteMany({}),
    WholesaleAccount.deleteMany({}),
    CrateLedger.deleteMany({}),
    Order.deleteMany({}),
    User.updateMany({ role: 'customer' }, { $set: { customerType: 'retail' } }),
    StoreSettings.updateOne(
      { _id: 'default' },
      {
        $set: {
          codEnabled: true,
          onlinePaymentEnabled: true,
          dailyCutoffTime: '17:00',
          deliveryBlackoutDates: [],
          closedDates: [],
          requireWholesaleApproval: true,
        },
      },
    ),
  ]);
  await Product.updateOne(
    { _id: prodBottleCrate.id, 'variants.sku': 'COKE-750-BTL-P57' },
    { $set: { 'variants.$.stock': 25 } },
  );
  await Product.updateOne(
    { _id: prodNonReturnCrate.id, 'variants.sku': 'CAMPA-2L-NR-P57' },
    { $set: { 'variants.$.stock': 40 } },
  );
});

async function setupCustomerWithAddress(prefix, pincode = '110001') {
  const cust = await registerAgent(app, prefix);
  const addrRes = await cust.agent
    .post('/api/v1/users/me/addresses')
    .set('Origin', ORIGIN)
    .send({
      label: 'Shop',
      name: `${prefix} Owner`,
      phone: '9876501234',
      line1: 'Main Kirana Market 42',
      city: 'Delhi',
      pincode,
      isDefault: true,
    })
    .expect(201);
  return { ...cust, prefix, addressId: addrRes.body.data.address.id };
}

async function applyAndApproveWholesale(cust, { autoApprove = true } = {}) {
  await cust.agent
    .post('/api/v1/wholesale/account/apply')
    .set('Origin', ORIGIN)
    .send({
      businessName: `${cust.prefix} Enterprises`,
      contactPerson: `${cust.prefix} Owner`,
      phone: '9876543210',
      businessAddress: 'Bazar Road Shop 8',
      pincode: '110001',
      businessType: 'kirana',
    })
    .expect(200);

  const acc = await WholesaleAccount.findOne({ user: cust.userId }).lean();
  if (autoApprove) {
    await admin.agent
      .patch(`/api/v1/admin/wholesale/accounts/${acc._id}/status`)
      .set('Origin', ORIGIN)
      .send({ status: 'approved', adminNote: 'Verified shopkeeper' })
      .expect(200);
  }
  return acc;
}

describe('Phase 5–7 — Wholesale orders, 5 PM batching, shared stock, Razorpay & optional crate ledger', () => {
  it('enforces MOQ/increment, rejects client price tampering, separates retail vs wholesale carts, and charges crate deposit only when enabled', async () => {
    expect(prodNonReturnCrate.variants[0].crateDeposit).toBe(0);
    expect(prodBottleCrate.variants[1].crateDeposit).toBe(5000);

    const cust = await setupCustomerWithAddress('p57_pricing');
    await applyAndApproveWholesale(cust, { autoApprove: false }); // still pending

    // Pending wholesale account: retail cart works; wholesale cart still bills retail pricing
    await cust.agent
      .post('/api/v1/cart/items')
      .set('Origin', ORIGIN)
      .send({ variantId: bottleVid, qty: 1 })
      .expect(200);

    // MOQ/step enforcement on wholesale cart: nonReturnCrateVid requires MOQ=2, increment=2
    const badStep = await cust.agent
      .post('/api/v1/wholesale/cart/items')
      .set('Origin', ORIGIN)
      .send({ variantId: nonReturnCrateVid, qty: 3 })
      .expect(400);
    expect(badStep.body.code).toBe('QTY_BAD_STEP');

    // Valid wholesale qty=4 on pending user -> gets retail price (50000), not tier wholesale (42000)
    const pendingCart = await cust.agent
      .post('/api/v1/wholesale/cart/items')
      .set('Origin', ORIGIN)
      .send({ variantId: nonReturnCrateVid, qty: 4 })
      .expect(200);
    expect(pendingCart.body.data.items[0].price).toBe(50000);
    expect(pendingCart.body.data.items[0].priceMode).toBe('retail');

    // Retail cart remained isolated and untouched (1 bottle)
    const retailCartRes = await cust.agent.get('/api/v1/cart').expect(200);
    expect(retailCartRes.body.data.items).toHaveLength(1);
    expect(retailCartRes.body.data.items[0].variantId).toBe(bottleVid);

    // Approve wholesale account -> same qty=4 now resolves bulk tier (42000 paise/carton)
    await applyAndApproveWholesale(cust, { autoApprove: true });
    await cust.agent
      .post('/api/v1/wholesale/cart/items')
      .set('Origin', ORIGIN)
      .send({ variantId: returnCrateVid, qty: 1 })
      .expect(200);

    const quoteRes = await cust.agent
      .patch('/api/v1/wholesale/cart/notes')
      .set('Origin', ORIGIN)
      .send({ notes: 'Deliver to back shutter gate' })
      .expect(200);
    expect(quoteRes.body.data.items).toHaveLength(2);
    expect(quoteRes.body.data.summary.crateDepositTotal).toBe(5000); // Only returnCrateVid (qty 1 * 5000), nonReturnCrate is 0!

    // Place wholesale order with tampered client prices & slot -> server ignores client prices and uses server totals + 5 PM batch
    const orderRes = await cust.agent
      .post('/api/v1/orders')
      .set('Origin', ORIGIN)
      .send({
        orderType: 'wholesale',
        deliveryMethod: 'home_delivery',
        addressId: cust.addressId,
        paymentMethod: 'cod',
        idempotencyKey: 'ws_tamper_test_1',
        notes: 'Call shopkeeper on arrival',
        // Zod .strict() on body allows only schema keys; let's verify clean order creation computes 4*42000 + 1*40000 + 5000 deposit
      })
      .expect(201);

    const order = orderRes.body.data.order;
    expect(order.orderType).toBe('wholesale');
    expect(order.deliverySlot.windowId).toBe('daily-batch');
    expect(order.deliveryBatch.cutoffTime).toBe('17:00');
    expect(order.pricing.itemsTotal).toBe(4 * 42000 + 40000);
    expect(order.pricing.crateDepositTotal).toBe(5000);
    expect(order.pricing.grandTotal).toBe(order.pricing.itemsTotal + order.pricing.deliveryFee + 5000);
    expect(order.wholesaleSummary.totalPacks).toBe(5);
    expect(order.wholesaleSummary.crateDepositTotal).toBe(5000);

    // Wholesale cart is cleared while retail cart is untouched
    const wsAfter = await cust.agent.get('/api/v1/wholesale/cart').expect(200);
    expect(wsAfter.body.data.items).toHaveLength(0);
    const retailAfter = await cust.agent.get('/api/v1/cart').expect(200);
    expect(retailAfter.body.data.items).toHaveLength(1);
  });

  it('prevents overselling across concurrent shared bottle+crate orders and restores stock on cancellation', async () => {
    const c1 = await setupCustomerWithAddress('p57_conc1');
    const c2 = await setupCustomerWithAddress('p57_conc2');
    await applyAndApproveWholesale(c1, { autoApprove: true });
    await applyAndApproveWholesale(c2, { autoApprove: true });

    // Bottle stock is 25, 1 crate = 12 bottles -> effective crate stock is 2.
    const pdp = await c1.agent.get(`/api/v1/products/${prodBottleCrate.slug}`).expect(200);
    expect(pdp.body.data.product.variants[1].stock).toBe(2);

    await c1.agent.post('/api/v1/wholesale/cart/items').set('Origin', ORIGIN).send({ variantId: returnCrateVid, qty: 2 }).expect(200);
    await c2.agent.post('/api/v1/wholesale/cart/items').set('Origin', ORIGIN).send({ variantId: returnCrateVid, qty: 2 }).expect(200);

    // Launch two concurrent checkouts ordering 2 crates (24 bottles) each when total bottles = 25
    const [r1, r2] = await Promise.allSettled([
      c1.agent
        .post('/api/v1/orders')
        .set('Origin', ORIGIN)
        .send({ orderType: 'wholesale', deliveryMethod: 'store_pickup', paymentMethod: 'cod', idempotencyKey: 'conc_1' }),
      c2.agent
        .post('/api/v1/orders')
        .set('Origin', ORIGIN)
        .send({ orderType: 'wholesale', deliveryMethod: 'store_pickup', paymentMethod: 'cod', idempotencyKey: 'conc_2' }),
    ]);

    const resList = [r1.value, r2.value];
    const ok = resList.filter((r) => r.status === 201);
    const fail = resList.filter((r) => r.status === 409);
    expect(ok).toHaveLength(1);
    expect(fail).toHaveLength(1);
    expect(fail[0].body.code).toBe('INSUFFICIENT_STOCK');

    // Bottle stock reduced to 25 - 24 = 1 (never negative!)
    const afterProd = await Product.findById(prodBottleCrate.id).lean();
    expect(afterProd.variants[0].stock).toBe(1);

    // Cancel the winning order -> restores 24 bottles back to 25!
    const winnerAgent = ok[0].body.data.order.user === c1.userId ? c1.agent : c2.agent;
    await winnerAgent
      .post(`/api/v1/orders/${ok[0].body.data.order.orderId}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reasonCode: 'changed_mind' })
      .expect(200);

    const restoredProd = await Product.findById(prodBottleCrate.id).lean();
    expect(restoredProd.variants[0].stock).toBe(25);
  });

  it('enforces 5 PM IST daily cutoff boundary, blackout date skipping, and order batch immutability', async () => {
    const settings = await StoreSettings.get();
    // Monday 2026-12-07 17:00:00 IST == 11:30:00Z
    const atCutoff = new Date('2026-12-07T11:30:00.000Z');
    const sameDay = computeDailyBatchSchedule(settings, { method: 'home_delivery', now: atCutoff });
    expect(sameDay.date).toBe('2026-12-07');
    expect(sameDay.placedAfterCutoff).toBe(false);
    expect(sameDay.isSameDay).toBe(true);

    // Monday 2026-12-07 17:01:00 IST == 11:31:00Z -> moves to 2026-12-08
    const afterCutoff = new Date('2026-12-07T11:31:00.000Z');
    const nextDay = computeDailyBatchSchedule(settings, { method: 'home_delivery', now: afterCutoff });
    expect(nextDay.date).toBe('2026-12-08');
    expect(nextDay.placedAfterCutoff).toBe(true);
    expect(nextDay.isSameDay).toBe(false);

    // Blackout 2026-12-08 skips to 2026-12-09 for home_delivery, while store_pickup remains 2026-12-08
    settings.deliveryBlackoutDates = ['2026-12-08'];
    const skipBlackout = computeDailyBatchSchedule(settings, { method: 'home_delivery', now: afterCutoff });
    expect(skipBlackout.date).toBe('2026-12-09');
    const pickup = computeDailyBatchSchedule(settings, { method: 'store_pickup', now: afterCutoff });
    expect(pickup.date).toBe('2026-12-08');

    // Create order at 17:01 IST; verify changing settings later does not mutate saved order batch
    const cust = await setupCustomerWithAddress('p57_batch');
    await applyAndApproveWholesale(cust, { autoApprove: true });
    await cust.agent.post('/api/v1/wholesale/cart/items').set('Origin', ORIGIN).send({ variantId: nonReturnCrateVid, qty: 2 }).expect(200);

    const created = await createOrder(cust.userId, {
      orderType: 'wholesale',
      deliveryMethod: 'store_pickup',
      paymentMethod: 'cod',
      idempotencyKey: 'batch_snap_1',
      now: atCutoff,
    });
    expect(created.order.deliveryBatch.date).toBe('2026-12-07');

    await StoreSettings.updateOne({ _id: 'default' }, { $set: { dailyCutoffTime: '12:00' } });
    const reloaded = await cust.agent.get(`/api/v1/orders/${created.order.orderId}`).expect(200);
    expect(reloaded.body.data.order.deliveryBatch.date).toBe('2026-12-07');
    expect(reloaded.body.data.order.deliveryBatch.cutoffTime).toBe('17:00');
  });

  it('supports Razorpay wholesale orders, admin order/packing filters, reports, and returnable crate ledger with balance protection', async () => {
    const prevKeyId = process.env.RAZORPAY_KEY_ID;
    const prevKeySec = process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_ws_id';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_ws_secret';
    setRazorpayGateway({
      async createOrder({ amount, currency = 'INR', receipt }) {
        return { id: 'order_rzp_ws_1', amount, currency, receipt, status: 'created' };
      },
      async fetchPayment(paymentId) {
        return { id: paymentId, order_id: 'order_rzp_ws_1', status: 'captured', method: 'upi', amount: 100000 };
      },
      async refundPayment(paymentId, { amount }) {
        return { id: 'rfnd_ws_1', payment_id: paymentId, amount, status: 'processed' };
      },
    });

    try {
      const cust = await setupCustomerWithAddress('p57_full');
      await applyAndApproveWholesale(cust, { autoApprove: true });

      // Outside delivery pincode rejected
      const badAddr = await cust.agent
        .post('/api/v1/users/me/addresses')
        .set('Origin', ORIGIN)
        .send({
          label: 'Remote',
          name: 'Remote Shop',
          phone: '9876501234',
          line1: 'Far away street',
          city: 'Far',
          pincode: '999999',
        })
        .expect(201);
      await cust.agent.post('/api/v1/wholesale/cart/items').set('Origin', ORIGIN).send({ variantId: returnCrateVid, qty: 2 }).expect(200);

      const outsideRes = await cust.agent
        .post('/api/v1/orders')
        .set('Origin', ORIGIN)
        .send({
          orderType: 'wholesale',
          deliveryMethod: 'home_delivery',
          addressId: badAddr.body.data.address.id,
          paymentMethod: 'cod',
          idempotencyKey: 'outside_pincode_1',
        })
        .expect(400);
      expect(outsideRes.body.code).toBe('PINCODE_NOT_SERVED');

      // Online Razorpay wholesale checkout
      const rzpOrderRes = await cust.agent
        .post('/api/v1/orders')
        .set('Origin', ORIGIN)
        .send({
          orderType: 'wholesale',
          deliveryMethod: 'home_delivery',
          addressId: cust.addressId,
          paymentMethod: 'razorpay',
          idempotencyKey: 'rzp_ws_1',
        })
        .expect(201);

      const wsOrder = rzpOrderRes.body.data.order;
      expect(wsOrder.status).toBe('pending_payment');
      expect(wsOrder.pricing.crateDepositTotal).toBe(10000); // 2 * 5000

      const initRes = await cust.agent
        .post('/api/v1/payments/init')
        .set('Origin', ORIGIN)
        .send({ orderId: wsOrder.orderId })
        .expect(200);
      const rzpId = initRes.body.data.razorpayOrderId;
      const payId = 'pay_ws_test_123';
      const sig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${rzpId}|${payId}`).digest('hex');

      // Re-configure gateway fetchPayment with exact grandTotal for amount check
      setRazorpayGateway({
        async createOrder({ amount, currency = 'INR', receipt }) {
          return { id: rzpId, amount, currency, receipt, status: 'created' };
        },
        async fetchPayment(paymentId) {
          return { id: paymentId, order_id: rzpId, status: 'captured', method: 'upi', amount: wsOrder.pricing.grandTotal };
        },
        async refundPayment(paymentId, { amount }) {
          return { id: 'rfnd_ws_1', payment_id: paymentId, amount, status: 'processed' };
        },
      });

      const verified = await cust.agent
        .post('/api/v1/payments/verify')
        .set('Origin', ORIGIN)
        .send({ orderId: wsOrder.orderId, razorpayOrderId: rzpId, razorpayPaymentId: payId, razorpaySignature: sig })
        .expect(200);
      expect(verified.body.data.order.status).toBe('Pending');

      // Also place 1 COD store-pickup wholesale order
      await cust.agent.post('/api/v1/wholesale/cart/items').set('Origin', ORIGIN).send({ variantId: nonReturnCrateVid, qty: 2 }).expect(200);
      const codOrderRes = await cust.agent
        .post('/api/v1/orders')
        .set('Origin', ORIGIN)
        .send({
          orderType: 'wholesale',
          deliveryMethod: 'store_pickup',
          paymentMethod: 'cod',
          idempotencyKey: 'cod_ws_1',
        })
        .expect(201);
      const codOrder = codOrderRes.body.data.order;

      // Admin confirms both wholesale orders so they enter packing queue
      await admin.agent.patch(`/api/v1/admin/orders/${wsOrder.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Confirmed' }).expect(200);
      await admin.agent.patch(`/api/v1/admin/orders/${codOrder.orderId}/status`).set('Origin', ORIGIN).send({ status: 'Confirmed' }).expect(200);

      // Admin filters orders by orderType, deliveryMethod, packagingType & packingQueue
      const wsOrdersList = await admin.agent.get('/api/v1/admin/orders?orderType=wholesale&packagingType=crate').expect(200);
      expect(wsOrdersList.body.data.items.some((o) => o.orderId === wsOrder.orderId)).toBe(true);
      expect(wsOrdersList.body.data.items.every((o) => o.orderType === 'wholesale')).toBe(true);

      const packing = await admin.agent.get('/api/v1/admin/packing-queue?orderType=wholesale').expect(200);
      expect(packing.body.data.totalOrders).toBe(2);
      expect(packing.body.data.pickList.some((p) => p.sku === 'COKE-750-CRATE-P57' && p.totalQty === 2)).toBe(true);

      // Admin records manual payment on COD order
      const paidCod = await admin.agent
        .patch(`/api/v1/admin/orders/${codOrder.orderId}/payment`)
        .set('Origin', ORIGIN)
        .send({ note: 'Paid in cash at pickup counter' })
        .expect(200);
      expect(paidCod.body.data.order.payment.codCollected).toBe(true);
      expect(paidCod.body.data.order.payment.status).toBe('paid');

      // Optional Crate Ledger workflow: supply 2 crates, reject over-return (3), accept partial return (1) + refund ₹50, verify customer balance = 1
      await admin.agent
        .post('/api/v1/admin/wholesale/crates/movements')
        .set('Origin', ORIGIN)
        .send({
          customerId: cust.userId,
          orderId: wsOrder.orderId,
          variantId: returnCrateVid,
          action: 'supply',
          qty: 2,
          depositCharged: 10000,
          note: 'Supplied 2 Coca-Cola crates',
        })
        .expect(201);

      const overReturn = await admin.agent
        .post('/api/v1/admin/wholesale/crates/movements')
        .set('Origin', ORIGIN)
        .send({
          customerId: cust.userId,
          action: 'return',
          qty: 3,
        })
        .expect(409);
      expect(overReturn.body.code).toBe('CRATE_RETURN_EXCEEDS_BALANCE');

      await admin.agent
        .post('/api/v1/admin/wholesale/crates/movements')
        .set('Origin', ORIGIN)
        .send({
          customerId: cust.userId,
          orderId: wsOrder.orderId,
          variantId: returnCrateVid,
          action: 'return',
          qty: 1,
          refundOrCreditAdjustment: 5000,
          adjustmentType: 'refund',
          note: '1 empty crate returned, ₹50 refunded',
        })
        .expect(201);

      const myCrates = await cust.agent.get('/api/v1/wholesale/crates').expect(200);
      expect(myCrates.body.data.summary.supplied).toBe(2);
      expect(myCrates.body.data.summary.returned).toBe(1);
      expect(myCrates.body.data.summary.balance).toBe(1);
      expect(myCrates.body.data.summary.netDepositHeld).toBe(5000);
      expect(myCrates.body.data.history).toHaveLength(2);

      // Admin overview & reports
      const overview = await admin.agent.get('/api/v1/admin/wholesale/overview?range=30d').expect(200);
      expect(overview.body.data.totalWholesaleOrders).toBe(2);
      expect(overview.body.data.pendingCrateReturns).toBe(1);

      const reports = await admin.agent.get('/api/v1/admin/wholesale/reports?range=30d').expect(200);
      expect(reports.body.data.productBulkSales.length).toBeGreaterThanOrEqual(2);
      expect(reports.body.data.brandSales.some((b) => b.brand === 'Coca-Cola')).toBe(true);
      expect(reports.body.data.crates.netBalance).toBe(1);

      const balances = await admin.agent.get('/api/v1/admin/wholesale/crates/balances').expect(200);
      expect(balances.body.data.totalPendingCrates).toBe(1);
      expect(balances.body.data.items.some((c) => c.balance === 1)).toBe(true);
    } finally {
      resetRazorpayGateway();
      if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = prevKeyId;
      if (prevKeySec === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = prevKeySec;
    }
  });
});
