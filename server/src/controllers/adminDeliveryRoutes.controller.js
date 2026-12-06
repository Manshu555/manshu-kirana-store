import { z } from 'zod';
import { DELIVERY_FAILURE_REASONS, ROUTE_OBJECTIVES, ROUTE_STATUSES } from '../models/DeliveryRoute.js';
import { createDeliveryPerson, createLinkCode, listDeliveryPersons, updateDeliveryPerson } from '../services/deliveryPerson.service.js';
import {
  MAX_ROUTE_STOPS,
  cancelRoute,
  createRoute,
  getRouteAdmin,
  listEligibleOrders,
  listRoutes,
  previewRoute,
  recalculateRoute,
} from '../services/deliveryRoute.service.js';
import { objectId } from '../validators/adminProducts.validators.js';

const phone = z.string().trim().regex(/^$|^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number');
export const deliveryPersonBodySchema = z.object({ name: z.string().trim().min(2).max(60), phone: phone.optional().default('') }).strict();
export const deliveryPersonPatchSchema = z
  .object({ name: z.string().trim().min(2).max(60).optional(), phone: phone.optional(), active: z.boolean().optional(), unlinkTelegram: z.literal(true).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const eligibleOrdersQuerySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict();
const orderIds = z.array(objectId).min(1).max(MAX_ROUTE_STOPS);
export const previewRouteBodySchema = z.object({ orderIds, objective: z.enum(ROUTE_OBJECTIVES).optional() }).strict();
export const createRouteBodySchema = z.object({ orderIds, deliveryPersonId: objectId, objective: z.enum(ROUTE_OBJECTIVES).optional() }).strict();
export const listRoutesQuerySchema = z
  .object({
    status: z.enum([...ROUTE_STATUSES, 'active']).optional(),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export const routeRefParam = z.object({ id: z.string().trim().regex(/^([a-f0-9]{24}|ROUTE-\d{1,8})$/i) }).strict();
export { DELIVERY_FAILURE_REASONS };

export async function listDeliveryPersonsAdmin(_req, res) {
  res.json({ success: true, data: { items: await listDeliveryPersons() } });
}
export async function createDeliveryPersonAdmin(req, res) {
  res.status(201).json({ success: true, data: { deliveryPerson: await createDeliveryPerson(req.valid.body, req.user) } });
}
export async function updateDeliveryPersonAdmin(req, res) {
  res.json({ success: true, data: { deliveryPerson: await updateDeliveryPerson(req.valid.params.id, req.valid.body) } });
}
export async function deliveryPersonLinkCodeAdmin(req, res) {
  res.status(201).json({ success: true, data: await createLinkCode(req.valid.params.id) });
}
export async function eligibleOrdersAdmin(req, res) {
  res.json({ success: true, data: { items: await listEligibleOrders(req.valid.query) } });
}
export async function previewRouteAdmin(req, res) {
  res.json({ success: true, data: { route: await previewRoute(req.valid.body) } });
}
export async function createRouteAdmin(req, res) {
  res.status(201).json({ success: true, data: { route: await createRoute(req.valid.body, req.user) } });
}
export async function listRoutesAdmin(req, res) {
  res.json({ success: true, data: await listRoutes(req.valid.query) });
}
export async function getRouteAdminCtrl(req, res) {
  res.json({ success: true, data: { route: await getRouteAdmin(req.valid.params.id) } });
}
export async function recalculateRouteAdmin(req, res) {
  const result = await recalculateRoute(req.valid.params.id, { trigger: 'admin' });
  res.json({ success: true, data: { result, route: await getRouteAdmin(req.valid.params.id) } });
}
export async function cancelRouteAdmin(req, res) {
  res.json({ success: true, data: { route: await cancelRoute(req.valid.params.id, req.user) } });
}
