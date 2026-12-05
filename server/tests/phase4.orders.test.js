import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { setupTestApp, teardown } from './helpers.js';
import { Category } from '../src/models/Category.js';
import { DeliverySlotBooking } from '../src/models/DeliverySlotBooking.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { StoreSettings } from '../src/models/StoreSettings.js';

let app;
let attaId;
let attaVid;
let sugarVid;
let pohaVid;
let tomorrowSlot;

beforeAll(async () => {
  app = await setupTestApp();
  const atta = await Product.findOne({ slug: 'aashirvaad-shudh-chakki-atta' }).lean();
  attaId = String(atta._id);
  attaVid = String(atta.variants[0]._id);

  const sugar = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
  sugarVid = String(sugar.variants[0]._id); // ₹50/kg

  const poha = await Product.findOne({ slug: 'loose-poha' }).lean();
  pohaVid = String(poha.variants[0]._id); // stock 1800g

  const slotsRes = await request(app).get('/api/v1/store/slots?method=home_delivery&pincode=110001').expect(200);
  tomorrowSlot = slotsRes.body.data.slots.find((s) => s.dayOffset >= 1 && s.available);
});

afterAll(teardown);

async function setupCustomer(email, pincode = '110001') {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Order Tester', email, password: 'Password123' })
    .expect(201);

  const addrRes = await agent
    .post('/api/v1/users/me/addresses')
    .send({
      label: 'Home',
      name: 'Order Tester',
      phone: '9876543210',
      line1: '12 Main Market Road',
      city: 'Delhi',
      pincode,
      isDefault: true,
    })
    .expect(201);

  return { agent, addressId: addrRes.body.data.address.id };
}

describe('Section 2 — COD order creation, snapshots, inventory & slot reservation', () => {
  it('places a COD order with packaged + loose items, creates ledger & clears cart', async () => {
    const { agent, addressId } = await setupCustomer('cod-ok@example.com');
    const attaBefore = (await Product.findById(attaId).lean()).variants[0].stock;
    const sugarBeforeProd = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
    const sugarBefore = sugarBeforeProd.variants[0].stock;

    // 3 packs atta (3 * 6600 = 19800) + 750 g sugar (3750) = 23550 (>= ₹199 min order)
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 3 }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 750 }).expect(200);

    const res = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'cod-order-key-1',
        // Attempted price tampering (ignored by server)
        pricing: { grandTotal: 1 },
      })
      .expect(201);

    const order = res.body.data.order;
    expect(order.orderId).toMatch(/^MKS-\d{6}-\d{4}$/);
    expect(order.status).toBe('Pending');
    expect(order.payment.method).toBe('cod');
    expect(order.payment.status).toBe('pending');
    expect(order.pricing.itemsTotal).toBe(19800 + 3750);
    expect(order.pricing.deliveryFee).toBe(3000);
    expect(order.pricing.grandTotal).toBe(26550);
    expect(order.shippingAddress.pincode).toBe('110001');
    expect(order.items).toHaveLength(2);
    expect(order.items.find((i) => i.variantId === sugarVid)).toMatchObject({
      kind: 'loose',
      stockUnit: 'g',
      qty: 750,
      lineTotal: 3750,
    });

    // Cart is cleared cleanly
    const cartAfter = await agent.get('/api/v1/cart').expect(200);
    expect(cartAfter.body.data.items).toEqual([]);

    // Inventory decremented & movements written
    const attaAfter = (await Product.findById(attaId).lean()).variants[0].stock;
    const sugarAfter = (await Product.findOne({ slug: 'loose-pure-sugar' }).lean()).variants[0].stock;
    expect(attaAfter).toBe(attaBefore - 3);
    expect(sugarAfter).toBe(sugarBefore - 750);

    const moves = await InventoryMovement.find({ order: order.id }).lean();
    expect(moves).toHaveLength(2);
    expect(moves.find((m) => String(m.variantId) === sugarVid)).toMatchObject({
      reason: 'order_placed',
      delta: -750,
      previousStock: sugarBefore,
      newStock: sugarAfter,
      kind: 'loose',
      stockUnit: 'g',
    });

    // Customer list & detail fetch succeed; another customer gets 404
    const listRes = await agent.get('/api/v1/orders').expect(200);
    expect(listRes.body.data.items).toHaveLength(1);
    const getRes = await agent.get(`/api/v1/orders/${order.orderId}`).expect(200);
    expect(getRes.body.data.order.id).toBe(order.id);

    const { agent: otherAgent } = await setupCustomer('cod-other@example.com');
    await otherAgent.get(`/api/v1/orders/${order.orderId}`).expect(404);
  });

  it('uses latest DB prices when cart prices change and keeps old order snapshots immutable', async () => {
    const { agent, addressId } = await setupCustomer('cod-price@example.com');
    const cat = await Category.findOne({ isActive: true }).lean();
    const p = await Product.create({
      name: 'Dynamic Price Oil',
      slug: `dyn-price-oil-${Date.now()}`,
      category: cat._id,
      variants: [{ label: '1 L', unitValue: 1, unit: 'l', sku: `DYN-${Date.now()}`, mrp: 25000, price: 20000, stock: 10 }],
    });
    const vid = String(p.variants[0]._id);

    await agent.post('/api/v1/cart/items').send({ variantId: vid, qty: 1 }).expect(200);
    // DB price increases from ₹200 -> ₹220 before order placement
    await Product.updateOne({ _id: p._id }, { $set: { 'variants.0.price': 22000 } });

    const created = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'cod',
        idempotencyKey: 'price-change-key-1',
      })
      .expect(201);

    expect(created.body.data.order.pricing.itemsTotal).toBe(22000);
    expect(created.body.data.order.items[0].price).toBe(22000);

    // Later price edit does not mutate historical order snapshot
    await Product.updateOne({ _id: p._id }, { $set: { 'variants.0.price': 24000, name: 'Renamed Oil' } });
    const fetched = await agent.get(`/api/v1/orders/${created.body.data.order.orderId}`).expect(200);
    expect(fetched.body.data.order.items[0].price).toBe(22000);
    expect(fetched.body.data.order.items[0].name).toBe('Dynamic Price Oil');

    await Product.deleteOne({ _id: p._id });
  });

  it('rejects empty cart, inactive/deleted products, insufficient packaged & loose stock, and invalid quantities', async () => {
    const { agent, addressId } = await setupCustomer('cod-val@example.com');

    // Empty cart -> 400 CART_EMPTY
    const emptyRes = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'empty-key',
      })
      .expect(400);
    expect(emptyRes.body.code).toBe('CART_EMPTY');

    // Temporary product with low stock (loose & packaged)
    const cat = await Category.findOne({ isActive: true }).lean();
    const scarcePack = await Product.create({
      name: 'Scarce Pack Item',
      slug: `scarce-pack-${Date.now()}`,
      category: cat._id,
      variants: [{ label: '1 pc', unitValue: 1, unit: 'piece', sku: `SP-${Date.now()}`, mrp: 25000, price: 25000, stock: 2 }],
    });
    const packVid = String(scarcePack.variants[0]._id);
    await agent.post('/api/v1/cart/items').send({ variantId: packVid, qty: 2 }).expect(200);
    // Reduce packaged stock below cart qty
    await Product.updateOne({ _id: scarcePack._id }, { $set: { 'variants.0.stock': 1 } });
    const lowPack = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'cod',
        idempotencyKey: 'low-pack-key',
      })
      .expect(409);
    expect(lowPack.body.code).toBe('INSUFFICIENT_STOCK');

    // Deactivated item -> 404 ITEM_UNAVAILABLE
    await Product.updateOne({ _id: scarcePack._id }, { $set: { isActive: false } });
    const unavailRes = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'cod',
        idempotencyKey: 'unavail-key',
      })
      .expect(404);
    expect(unavailRes.body.code).toBe('ITEM_UNAVAILABLE');

    // Replace with loose poha exceeding stock cleanly
    await agent.put('/api/v1/cart').send({ items: [{ variantId: attaVid, qty: 3 }] }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: pohaVid, qty: 1500 }).expect(200);
    const pohaDoc = await Product.findOne({ slug: 'loose-poha' }).lean();
    const origPohaStock = pohaDoc.variants[0].stock;
    await Product.updateOne({ _id: pohaDoc._id }, { $set: { 'variants.0.stock': 1000 } });
    try {
      const lowLoose = await agent
        .post('/api/v1/orders')
        .send({
          deliveryMethod: 'store_pickup',
          slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
          paymentMethod: 'cod',
          idempotencyKey: 'low-loose-key',
        })
        .expect(409);
      expect(lowLoose.body.code).toBe('INSUFFICIENT_STOCK');
    } finally {
      await Product.updateOne({ _id: pohaDoc._id }, { $set: { 'variants.0.stock': origPohaStock } });
    }

    // Invalid quantity (tampered negative/non-int/step inside cart or config) -> 400
    await Product.updateOne({ _id: pohaDoc._id }, { $set: { 'variants.0.loose.minQty': 2000 } });
    try {
      await agent
        .post('/api/v1/orders')
        .send({
          deliveryMethod: 'store_pickup',
          slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
          paymentMethod: 'cod',
          idempotencyKey: 'bad-qty-key',
        })
        .expect(400);
    } finally {
      await Product.updateOne({ _id: pohaDoc._id }, { $set: { 'variants.0.loose.minQty': 250 } });
    }

    await Product.deleteOne({ _id: scarcePack._id });
  });

  it('rejects invalid/foreign addresses, unserved pincodes, invalid/full slots, and COD restrictions', async () => {
    const { agent: foreignUser, addressId: foreignAddrId } = await setupCustomer('cod-foreign@example.com');
    expect(foreignUser).toBeTruthy();

    const { agent: badPinAgent, addressId: unservedAddrId } = await setupCustomer('cod-badpin@example.com', '999999');
    await badPinAgent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }).expect(200);

    // Unserved pincode
    const badPin = await badPinAgent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId: unservedAddrId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'bad-pin-key',
      })
      .expect(400);
    expect(badPin.body.code).toBe('PINCODE_NOT_SERVED');

    // Foreign address rejected
    await badPinAgent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId: foreignAddrId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'foreign-addr-key',
      })
      .expect(404);

    // Valid address for slot & COD checks
    const okAddr = await badPinAgent
      .post('/api/v1/users/me/addresses')
      .send({
        label: 'Work',
        name: 'Shopper',
        phone: '9876543210',
        line1: '10 Market Road',
        city: 'Delhi',
        pincode: '110001',
      })
      .expect(201);
    const validAddrId = okAddr.body.data.address.id;

    // Invalid slot
    const badSlot = await badPinAgent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId: validAddrId,
        slot: { date: tomorrowSlot.date, windowId: 'nonexistent' },
        paymentMethod: 'cod',
        idempotencyKey: 'bad-slot-key',
      })
      .expect(400);
    expect(badSlot.body.code).toBe('SLOT_INVALID');

    // Full slot
    await DeliverySlotBooking.updateOne(
      { date: tomorrowSlot.date, windowId: 'midday', method: 'home_delivery' },
      { $set: { count: 25 } },
      { upsert: true },
    );
    const fullSlot = await badPinAgent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId: validAddrId,
        slot: { date: tomorrowSlot.date, windowId: 'midday' },
        paymentMethod: 'cod',
        idempotencyKey: 'full-slot-key',
      })
      .expect(409);
    expect(fullSlot.body.code).toBe('SLOT_FULL');

    // COD disabled & COD max limit
    await StoreSettings.updateOne({ _id: 'store' }, { $set: { codEnabled: false } });
    try {
      const dis = await badPinAgent
        .post('/api/v1/orders')
        .send({
          deliveryMethod: 'store_pickup',
          slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
          paymentMethod: 'cod',
          idempotencyKey: 'cod-dis-key',
        })
        .expect(400);
      expect(dis.body.code).toBe('COD_DISABLED');
    } finally {
      await StoreSettings.updateOne({ _id: 'store' }, { $set: { codEnabled: true } });
    }

    await StoreSettings.updateOne({ _id: 'store' }, { $set: { codMaxAmount: 10000 } }); // ₹100
    try {
      const cap = await badPinAgent
        .post('/api/v1/orders')
        .send({
          deliveryMethod: 'store_pickup',
          slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
          paymentMethod: 'cod',
          idempotencyKey: 'cod-cap-key',
        })
        .expect(400);
      expect(cap.body.code).toBe('COD_LIMIT_EXCEEDED');
    } finally {
      await StoreSettings.updateOne({ _id: 'store' }, { $set: { codMaxAmount: 0 } });
    }
  });
});

describe('idempotency, concurrency, rollback & cancellation restoration', () => {
  it('handles duplicate & concurrent identical idempotency keys without duplicate orders or stock deduction', async () => {
    const { agent } = await setupCustomer('cod-idemp@example.com');
    const attaBefore = (await Product.findById(attaId).lean()).variants[0].stock;

    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }).expect(200);

    const payload = {
      deliveryMethod: 'store_pickup',
      slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
      paymentMethod: 'cod',
      idempotencyKey: 'idemp-race-key-99',
    };

    const results = await Promise.all([
      agent.post('/api/v1/orders').send(payload),
      agent.post('/api/v1/orders').send(payload),
      agent.post('/api/v1/orders').send(payload),
    ]);
    for (const r of results) expect([200, 201]).toContain(r.status);

    const uniqueOrderIds = new Set(results.map((r) => r.body.data.order.orderId));
    expect(uniqueOrderIds.size).toBe(1);

    // Sequential retry returns 200 idempotentReplay
    const replay = await agent.post('/api/v1/orders').send(payload).expect(200);
    expect(replay.body.data.idempotentReplay).toBe(true);
    expect(replay.body.data.order.orderId).toBe([...uniqueOrderIds][0]);

    const attaAfter = (await Product.findById(attaId).lean()).variants[0].stock;
    expect(attaAfter).toBe(attaBefore - 4);
  });

  it('prevents overselling when concurrent orders compete for last packaged and loose stock', async () => {
    const cat = await Category.findOne({ isActive: true }).lean();
    const lastLoose = await Product.create({
      name: 'Last Loose Besan',
      slug: `last-loose-${Date.now()}`,
      category: cat._id,
      variants: [
        {
          kind: 'loose',
          label: '1 kg',
          unitValue: 1,
          unit: 'kg',
          sku: `LASTL-${Date.now()}`,
          mrp: 30000,
          price: 25000,
          stock: 1500, // 1500g total; each order wants 500g -> max 3 succeed
          loose: {
            baseUnit: 'g',
            displayUnit: 'kg',
            rate: { pricePaise: 25000, perQty: 1000 },
            minQty: 250,
            stepQty: 50,
            maxQty: 5000,
            presetQtys: [250, 500, 1000],
            allowCustomQty: true,
          },
        },
      ],
    });
    const vid = String(lastLoose.variants[0]._id);

    const customers = await Promise.all(
      Array.from({ length: 6 }, async (_, idx) => {
        const c = await setupCustomer(`race-${idx}-${Date.now()}@example.com`);
        await c.agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 2 }).expect(200);
        await c.agent.post('/api/v1/cart/items').send({ variantId: vid, qty: 500 }).expect(200);
        return c.agent;
      }),
    );

    const responses = await Promise.all(
      customers.map((a, idx) =>
        a.post('/api/v1/orders').send({
          deliveryMethod: 'store_pickup',
          slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
          paymentMethod: 'cod',
          idempotencyKey: `conc-last-${idx}-${Date.now()}`,
        }),
      ),
    );

    const ok = responses.filter((r) => r.status === 201);
    const conflict = responses.filter((r) => r.status === 409);
    expect(ok).toHaveLength(3);
    expect(conflict).toHaveLength(3);

    const finalLoose = (await Product.findById(lastLoose._id).lean()).variants[0].stock;
    expect(finalLoose).toBe(0);

    await Product.deleteOne({ _id: lastLoose._id });
  });

  it('rolls back first item stock and movements cleanly if second item fails mid-transaction', async () => {
    const { agent } = await setupCustomer('rollback@example.com');
    const cat = await Category.findOne({ isActive: true }).lean();
    const p1 = await Product.create({
      name: 'Rollback Item 1',
      slug: `rb1-${Date.now()}`,
      category: cat._id,
      variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: `RB1-${Date.now()}`, mrp: 20000, price: 20000, stock: 5 }],
    });
    const p2 = await Product.create({
      name: 'Rollback Item 2',
      slug: `rb2-${Date.now()}`,
      category: cat._id,
      variants: [{ label: '1 kg', unitValue: 1, unit: 'kg', sku: `RB2-${Date.now()}`, mrp: 20000, price: 20000, stock: 3 }],
    });
    const v1 = String(p1.variants[0]._id);
    const v2 = String(p2.variants[0]._id);

    await agent.post('/api/v1/cart/items').send({ variantId: v1, qty: 1 }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: v2, qty: 2 }).expect(200);

    // Lower p2 stock after cart check so p1 would succeed in txn and p2 fails mid-txn
    await Product.updateOne({ _id: p2._id }, { $set: { 'variants.0.stock': 1 } });

    const bookingBefore = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: 'pickup-day',
      method: 'store_pickup',
    }).lean();

    await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'cod',
        idempotencyKey: 'rollback-test-key',
      })
      .expect(409);

    // Item 1 stock, InventoryMovements, and Slot count were ALL rolled back cleanly
    expect((await Product.findById(p1._id).lean()).variants[0].stock).toBe(5);
    expect(await InventoryMovement.find({ product: p1._id }).lean()).toEqual([]);
    const bookingAfter = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: 'pickup-day',
      method: 'store_pickup',
    }).lean();
    expect(bookingAfter?.count || 0).toBe(bookingBefore?.count || 0);

    await Product.deleteMany({ _id: { $in: [p1._id, p2._id] } });
  });

  it('restores stock and releases slot once on cancellation, prevents double cancellation, and blocks ineligible statuses', async () => {
    const { agent, addressId } = await setupCustomer('cancel@example.com');
    const sugarProd = await Product.findOne({ slug: 'loose-pure-sugar' }).lean();
    const sugarBefore = sugarProd.variants[0].stock;

    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 3 }).expect(200);
    await agent.post('/api/v1/cart/items').send({ variantId: sugarVid, qty: 750 }).expect(200);

    const created = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'home_delivery',
        addressId,
        slot: { date: tomorrowSlot.date, windowId: tomorrowSlot.windowId },
        paymentMethod: 'cod',
        idempotencyKey: 'cancel-test-key-1',
      })
      .expect(201);
    const orderId = created.body.data.order.orderId;
    const orderDbId = created.body.data.order.id;

    const slotWhileActive = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: tomorrowSlot.windowId,
      method: 'home_delivery',
    }).lean();

    // Missing note when reason='other' -> 400
    await agent
      .post(`/api/v1/orders/${orderId}/cancel`)
      .send({ reasonCode: 'other', reasonNote: '' })
      .expect(400);

    // Valid customer cancel
    const c1 = await agent
      .post(`/api/v1/orders/${orderId}/cancel`)
      .send({ reasonCode: 'changed_mind' })
      .expect(200);
    expect(c1.body.data.alreadyCancelled).toBe(false);
    expect(c1.body.data.order.status).toBe('Cancelled');
    expect(c1.body.data.order.stockRestoration.status).toBe('restored');
    expect(c1.body.data.order.stockRestoration.slotReleased).toBe(true);
    expect(c1.body.data.order.refund.status).toBe('not_applicable');
    expect(c1.body.data.order.canCancel).toBe(false);

    // Repeat cancel is idempotent — no double restore or double slot release
    const c2 = await agent
      .post(`/api/v1/orders/${orderId}/cancel`)
      .send({ reasonCode: 'changed_mind' })
      .expect(200);
    expect(c2.body.data.alreadyCancelled).toBe(true);

    const sugarAfter = (await Product.findOne({ slug: 'loose-pure-sugar' }).lean()).variants[0].stock;
    expect(sugarAfter).toBe(sugarBefore);

    const restoreMoves = await InventoryMovement.find({ order: orderDbId, reason: 'order_cancelled' }).lean();
    expect(restoreMoves).toHaveLength(2);
    expect(restoreMoves.find((m) => String(m.variantId) === sugarVid).delta).toBe(750);

    const slotAfterCancel = await DeliverySlotBooking.findOne({
      date: tomorrowSlot.date,
      windowId: tomorrowSlot.windowId,
      method: 'home_delivery',
    }).lean();
    expect(slotAfterCancel.count).toBe(slotWhileActive.count - 1);

    // Order in Packed status cannot be cancelled by customer
    await agent.post('/api/v1/cart/items').send({ variantId: attaVid, qty: 4 }).expect(200);
    const created2 = await agent
      .post('/api/v1/orders')
      .send({
        deliveryMethod: 'store_pickup',
        slot: { date: tomorrowSlot.date, windowId: 'pickup-day' },
        paymentMethod: 'cod',
        idempotencyKey: 'cancel-packed-key-2',
      })
      .expect(201);
    const order2Id = created2.body.data.order.orderId;
    await Order.updateOne({ orderId: order2Id }, { $set: { status: 'Packed' } });
    const packedCancel = await agent
      .post(`/api/v1/orders/${order2Id}/cancel`)
      .send({ reasonCode: 'changed_mind' })
      .expect(409);
    expect(packedCancel.body.code).toBe('ORDER_NOT_CANCELLABLE');
  });
});
