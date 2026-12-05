import mongoose from 'mongoose';
import { formatQuantity } from '@mks/shared/quantity';
import { Order } from '../models/Order.js';
import { formatQtyHi } from '../i18n/messages.hi.js';
import { emitToAdmins, emitToUser } from '../realtime/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getAdminOrder } from './adminOrders.service.js';

export async function getPackingQueue({ date, slot, orderType, deliveryMethod, packagingType } = {}) {
  const clauses = [{ status: 'Confirmed' }];
  if (date) clauses.push({ $or: [{ 'deliveryBatch.date': date }, { 'deliverySlot.date': date }] });
  if (slot) clauses.push({ 'deliverySlot.windowId': slot });
  if (orderType === 'retail') {
    clauses.push({ $or: [{ orderType: 'retail' }, { orderType: { $exists: false } }] });
  } else if (orderType === 'wholesale') {
    clauses.push({ orderType: 'wholesale' });
  }
  if (deliveryMethod) clauses.push({ deliveryMethod });
  if (packagingType) clauses.push({ 'items.packagingType': packagingType });
  const filter = clauses.length === 1 ? clauses[0] : { $and: clauses };

  const orders = await Order.find(filter)
    .populate('user', 'name phone email')
    .sort({ 'deliverySlot.date': 1, 'deliverySlot.start': 1, createdAt: 1 })
    .lean();

  // Consolidated pick list across all confirmed orders in the selected view (§14, §21.3)
  const bySku = new Map();
  const groupMap = new Map();

  for (const o of orders) {
    const gKey = `${o.deliverySlot?.date || ''}|${o.deliverySlot?.windowId || ''}|${o.deliveryMethod}`;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        key: gKey,
        date: o.deliverySlot?.date || '',
        windowId: o.deliverySlot?.windowId || '',
        label: o.deliverySlot?.label || '',
        method: o.deliveryMethod,
        orders: [],
      });
    }
    groupMap.get(gKey).orders.push({
      id: String(o._id),
      orderId: o.orderId,
      orderType: o.orderType || 'retail',
      wholesaleSummary: o.wholesaleSummary || null,
      customerLanguage: o.customerLanguage || 'en',
      customer: {
        name: o.shippingAddress?.name || o.user?.name || '',
        phone: o.shippingAddress?.phone || o.user?.phone || '',
      },
      shippingAddress: o.shippingAddress || null,
      deliveryMethod: o.deliveryMethod,
      deliverySlot: o.deliverySlot,
      deliveryBatch: o.deliveryBatch || null,
      payment: {
        method: o.payment?.method,
        status: o.payment?.status,
        codAmount: o.payment?.method === 'cod' && !o.payment?.codCollected ? o.pricing?.grandTotal || 0 : 0,
      },
      pricing: o.pricing,
      items: (o.items || []).map((it) => ({
        variantId: String(it.variantId),
        sku: it.sku,
        name: it.name,
        nameHi: it.nameHi || '',
        variantLabel: it.variantLabel || '',
        kind: it.kind || 'packaged',
        packagingType: it.packagingType || '',
        sellingUnit: it.sellingUnit || it.stockUnit,
        unitsPerPack: it.unitsPerPack || 1,
        stockUnit: it.stockUnit,
        qty: it.qty,
        qtyLabel: it.kind === 'loose' ? formatQuantity(it.qty, it.stockUnit) : `${it.qty} × ${it.variantLabel || 'pack'}`,
        qtyLabelHi: it.kind === 'loose' ? formatQtyHi(it.qty, it.stockUnit) : `${it.qty} × ${it.variantLabel || 'पैक'}`,
      })),
      packing: {
        packedItems: (o.packing?.packedItems || []).map((pi) => ({
          variantId: String(pi.variantId),
          qty: pi.qty,
        })),
      },
      createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : null,
    });

    for (const it of o.items || []) {
      const skuKey = it.sku;
      const existing = bySku.get(skuKey) || {
        sku: it.sku,
        name: it.name,
        nameHi: it.nameHi || '',
        variantLabel: it.variantLabel || '',
        kind: it.kind || 'packaged',
        packagingType: it.packagingType || '',
        sellingUnit: it.sellingUnit || it.stockUnit,
        unitsPerPack: it.unitsPerPack || 1,
        stockUnit: it.stockUnit,
        totalQty: 0,
        orders: [],
      };
      existing.totalQty += it.qty;
      existing.orders.push({
        orderId: o.orderId,
        qty: it.qty,
        qtyLabel: it.kind === 'loose' ? formatQuantity(it.qty, it.stockUnit) : `${it.qty} × ${it.variantLabel || 'pack'}`,
      });
      bySku.set(skuKey, existing);
    }
  }

  const pickList = [...bySku.values()]
    .map((entry) => ({
      ...entry,
      totalLabel:
        entry.kind === 'loose'
          ? formatQuantity(entry.totalQty, entry.stockUnit)
          : `${entry.totalQty} × ${entry.variantLabel || 'pack'}`,
      totalLabelHi:
        entry.kind === 'loose'
          ? formatQtyHi(entry.totalQty, entry.stockUnit)
          : `${entry.totalQty} × ${entry.variantLabel || 'पैक'}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    totalOrders: orders.length,
    groups: [...groupMap.values()],
    pickList,
  };
}

export async function updateOrderPacking(idOrOrderId, { packedItems, markPacked = false }, adminUser) {
  const filter = mongoose.Types.ObjectId.isValid(String(idOrOrderId || '').trim())
    ? { _id: String(idOrOrderId).trim() }
    : { orderId: String(idOrOrderId || '').trim() };

  const order = await Order.findOne(filter);
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

  if (order.status !== 'Confirmed') {
    throw ApiError.coded(
      409,
      'INVALID_STATUS_TRANSITION',
      `Only Confirmed orders can be packed (current status: ${order.status})`,
      { from: order.status, to: 'Packed' },
    );
  }

  // Exact-quantity policy (§21.4): packed qty must equal ordered qty for every packed line.
  const orderedByVariant = new Map(order.items.map((it) => [String(it.variantId), it.qty]));
  const normalizedPacked = [];
  for (const pi of packedItems || []) {
    const vid = String(pi.variantId);
    const orderedQty = orderedByVariant.get(vid);
    if (!orderedQty) {
      throw ApiError.badRequest('Packed item does not belong to this order', undefined, 'VALIDATION_FAILED');
    }
    if (pi.qty !== orderedQty) {
      throw ApiError.coded(400, 'PACK_QTY_MISMATCH', 'Packed quantity must match the ordered quantity');
    }
    normalizedPacked.push({ variantId: pi.variantId, qty: orderedQty });
  }

  if (markPacked) {
    const packedIds = new Set(normalizedPacked.map((x) => String(x.variantId)));
    const allChecked = order.items.every((it) => packedIds.has(String(it.variantId)));
    if (!allChecked) {
      throw ApiError.coded(400, 'PACKING_INCOMPLETE', 'Check off all items before marking the order as Packed');
    }
  }

  const now = new Date();
  order.packing = {
    packedItems: normalizedPacked,
    packedBy: adminUser._id,
    packedAt: markPacked ? now : null,
  };

  if (markPacked) {
    order.status = 'Packed';
    order.statusHistory.push({
      status: 'Packed',
      at: now,
      by: adminUser._id,
      actorType: 'admin',
      note: 'Packed via packing queue',
    });
  }

  await order.save();
  const dto = await getAdminOrder(order._id);
  if (markPacked) {
    try {
      const payload = { orderId: dto.orderId, id: dto.id, status: dto.status, refund: dto.refund, payment: dto.payment };
      if (dto.user) emitToUser(dto.user, 'order:update', payload);
      emitToAdmins('order:update', payload);
    } catch {
      // best-effort
    }
  }
  return dto;
}
