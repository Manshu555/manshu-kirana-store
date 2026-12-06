import { z } from 'zod';
import { DELIVERY_FAILURE_REASONS } from '../models/DeliveryRoute.js';
import {
  completeStop,
  failStop,
  getActiveRouteForDriver,
  recordDriverLocation,
  startRoute,
  toRouteDTO,
} from '../services/deliveryRoute.service.js';
import { getDriverOwnCashSummary } from '../services/deliveryCash.service.js';
import { createDriverSession, driverView, issueDriverToken } from '../services/driverSession.service.js';
import { ApiError } from '../utils/ApiError.js';
import { issueDriverTicket } from '../realtime/ticket.js';

export const sessionBodySchema = z.object({ initData: z.string().min(1).max(4096) }).strict();
export const routeQuerySchema = z.object({ since: z.coerce.number().int().min(0).max(1e9).optional() }).strict();
export const stopParamSchema = z.object({ stopId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid stop') }).strict();
export const deliverBodySchema = z
  .object({
    collectedAmountPaise: z.number().int().min(0).optional(),
    paymentMode: z.enum(['cash', 'upi_qr']).optional().default('cash'),
    idempotencyKey: z.string().trim().min(6).max(120).optional(),
  })
  .strict();
export const failBodySchema = z
  .object({ reason: z.enum(DELIVERY_FAILURE_REASONS), note: z.string().trim().max(200).optional().default('') })
  .strict()
  .refine((v) => v.reason !== 'other' || v.note.length >= 3, { message: 'Please describe what went wrong', path: ['note'] });
export const locationBodySchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    accuracyMeters: z.number().finite().min(0).max(100000).nullable().optional(),
  })
  .strict();

/**
 * The driver's own route. Full customer details (address, phone, note) only for stops still to
 * deliver; finished stops shrink to first name + area.
 */
async function driverRouteDTO(route) {
  const dto = await toRouteDTO(route, { full: true });
  dto.stops = dto.stops.map((s) =>
    s.status === 'pending' ? s : { ...s, customer: { firstName: (s.customer.name || '').split(/\s+/)[0] || '', area: s.customer.landmark || s.customer.city || '' } },
  );
  delete dto.deliveryPerson;
  return dto;
}

async function currentRoute(driver) {
  const route = await getActiveRouteForDriver(driver._id);
  if (!route) throw ApiError.coded(404, 'NO_ACTIVE_ROUTE', 'You have no active route');
  return route;
}

export async function createSession(req, res) {
  res.status(201).json({ success: true, data: await createDriverSession(req.valid.body.initData) });
}

export async function refreshSession(req, res) {
  res.json({ success: true, data: { ...issueDriverToken(req.driver), driver: driverView(req.driver) } });
}

export async function getRoute(req, res) {
  const route = await getActiveRouteForDriver(req.driver._id);
  if (!route) return res.json({ success: true, data: { route: null } });
  const since = req.valid.query.since;
  if (since !== undefined && since === route.routeVersion) return res.json({ success: true, data: { unchanged: true, version: route.routeVersion } });
  return res.json({ success: true, data: { route: await driverRouteDTO(route) } });
}

export async function postStart(req, res) {
  const route = await currentRoute(req.driver);
  const started = await startRoute(route._id, { deliveryPersonId: req.driver._id });
  res.json({ success: true, data: { route: await driverRouteDTO(started) } });
}

export async function postDeliver(req, res) {
  const route = await currentRoute(req.driver);
  const { collectedAmountPaise, paymentMode, idempotencyKey } = req.valid.body || {};
  const result = await completeStop(route._id, req.valid.params.stopId, {
    deliveryPersonId: req.driver._id,
    collectedAmountPaise,
    paymentMode,
    idempotencyKey,
  });
  const latest = (await getActiveRouteForDriver(req.driver._id)) || result.route;
  res.json({ success: true, data: { alreadyDone: result.alreadyDone, recalculation: result.recalculation?.reason || null, route: await driverRouteDTO(latest) } });
}

export async function getCashSummary(req, res) {
  const summary = await getDriverOwnCashSummary(req.driver._id);
  res.json({ success: true, data: summary });
}

export async function postFail(req, res) {
  const route = await currentRoute(req.driver);
  const { reason, note } = req.valid.body;
  const result = await failStop(route._id, req.valid.params.stopId, { deliveryPersonId: req.driver._id, reason, note });
  const latest = (await getActiveRouteForDriver(req.driver._id)) || result.route;
  res.json({ success: true, data: { alreadyDone: result.alreadyDone, recalculation: result.recalculation?.reason || null, route: await driverRouteDTO(latest) } });
}

export async function postLocation(req, res) {
  const { lat, lng, accuracyMeters = null } = req.valid.body;
  const result = await recordDriverLocation(req.driver._id, { lat, lng, accuracyMeters, source: 'mini_app' });
  if (!result.stored && result.reason === 'INVALID_LOCATION') throw ApiError.badRequest('Invalid location', undefined, 'INVALID_LOCATION');
  res.json({ success: true, data: { stored: result.stored, reason: result.reason || null } });
}

/** 60-second single-use ticket for the driver's live-update socket (room driver:<id>). */
export async function postRealtimeTicket(req, res) {
  res.json({ success: true, data: issueDriverTicket(req.driver) });
}
