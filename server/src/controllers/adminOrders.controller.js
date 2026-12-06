import { z } from 'zod';
import { ADMIN_CANCEL_REASONS, ORDER_STATUSES } from '../models/Order.js';
import {
  cancelAdminOrder,
  getAdminOrder,
  getAdminOrderWhatsappLink,
  initiateAdminRefund,
  listAdminOrders,
  logAdminOrderWhatsapp,
  recordAdminCodPayment,
  recordAdminManualRefund,
  rejectUpiPayment,
  transitionAdminOrderStatus,
  verifyUpiPayment,
} from '../services/adminOrders.service.js';
import { getPackingQueue, updateOrderPacking } from '../services/adminPacking.service.js';
import { WHATSAPP_TEMPLATES } from '../services/whatsapp.service.js';
import { objectId } from '../validators/adminProducts.validators.js';

export const orderRefParam = z.object({
  id: z.string().trim().min(4).max(60).regex(/^[A-Za-z0-9_-]+$/, 'Invalid order id'),
});

export const listAdminOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  orderType: z.enum(['retail', 'wholesale']).optional(),
  deliveryMethod: z.enum(['home_delivery', 'store_pickup']).optional(),
  packagingType: z.string().trim().max(30).optional(),
  refundStatus: z.string().trim().max(60).optional(),
  paymentVerification: z.enum(['upi_to_verify']).optional(),
  q: z.string().trim().max(80).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  slot: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const patchAdminOrderStatusBodySchema = z
  .object({
    status: z.enum(['Confirmed', 'Packed', 'Out for Delivery', 'Delivered']),
    note: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const cancelAdminOrderBodySchema = z
  .object({
    reasonCode: z.enum(ADMIN_CANCEL_REASONS),
    reasonNote: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const manualRefundBodySchema = z
  .object({
    reference: z.string().trim().min(3).max(120),
    note: z.string().trim().max(400).optional().default(''),
    confirmed: z.literal(true),
  })
  .strict();

export const verifyUpiBodySchema = z
  .object({
    // Optional: lets the shop note the UTR it saw when the customer never sent one
    utr: z.string().trim().regex(/^$|^\d{12}$/, 'UTR must be 12 digits').optional().default(''),
  })
  .strict();

export const rejectUpiBodySchema = z
  .object({
    reason: z.string().trim().max(200).optional().default(''),
  })
  .strict();

export const recordCodPaymentBodySchema = z
  .object({
    note: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const whatsappLinkQuerySchema = z.object({
  template: z.enum(WHATSAPP_TEMPLATES).optional(),
});

export const whatsappLogBodySchema = z
  .object({
    status: z.string().trim().min(1).max(40),
  })
  .strict();

export const packingQueueQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  slot: z.string().trim().max(40).optional(),
  orderType: z.enum(['retail', 'wholesale']).optional(),
  deliveryMethod: z.enum(['home_delivery', 'store_pickup']).optional(),
  packagingType: z.string().trim().max(30).optional(),
});

export const patchOrderPackingBodySchema = z
  .object({
    packedItems: z
      .array(
        z.object({
          variantId: objectId,
          qty: z.number().int().positive(),
        }),
      )
      .max(100),
    markPacked: z.boolean().optional().default(false),
  })
  .strict();

export async function listOrdersAdmin(req, res) {
  const data = await listAdminOrders(req.valid.query);
  res.json({ success: true, data });
}

export async function getOrderAdmin(req, res) {
  const order = await getAdminOrder(req.valid.params.id);
  res.json({ success: true, data: { order } });
}

export async function patchOrderStatusAdmin(req, res) {
  const order = await transitionAdminOrderStatus(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function recordOrderPaymentAdmin(req, res) {
  const order = await recordAdminCodPayment(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function verifyUpiPaymentAdmin(req, res) {
  const order = await verifyUpiPayment(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function rejectUpiPaymentAdmin(req, res) {
  const order = await rejectUpiPayment(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function cancelOrderAdmin(req, res) {
  const order = await cancelAdminOrder(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function initiateRefundAdmin(req, res) {
  const order = await initiateAdminRefund(req.valid.params.id, req.user);
  res.json({ success: true, data: { order } });
}

export async function manualRefundAdmin(req, res) {
  const order = await recordAdminManualRefund(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function orderWhatsappLinkAdmin(req, res) {
  const data = await getAdminOrderWhatsappLink(req.valid.params.id, req.valid.query.template);
  res.json({ success: true, data });
}

export async function logOrderWhatsappAdmin(req, res) {
  const order = await logAdminOrderWhatsapp(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}

export async function packingQueueAdmin(req, res) {
  const data = await getPackingQueue(req.valid.query);
  res.json({ success: true, data });
}

export async function patchPackingAdmin(req, res) {
  const order = await updateOrderPacking(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { order } });
}
