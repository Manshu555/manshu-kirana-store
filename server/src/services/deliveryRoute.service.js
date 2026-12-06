import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { isValidCoordinates } from '@mks/shared/geo';
import { Counter } from '../models/Counter.js';
import { DeliveryPerson } from '../models/DeliveryPerson.js';
import {
  ACTIVE_ROUTE_STATUSES,
  DELIVERY_FAILURE_REASONS,
  DeliveryRoute,
  ROUTE_OBJECTIVES,
} from '../models/DeliveryRoute.js';
import { Order } from '../models/Order.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { emitToAdmins, emitToUser } from '../realtime/index.js';
import { ApiError } from '../utils/ApiError.js';
import { recordCollectionInTxn } from './deliveryCash.service.js';
import { applyOrderTransition } from './orderLifecycle.js';

/**
 * Delivery routes: admin builds a route from packed home-delivery orders, a driver works through
 * the stops, and the remaining stops are re-planned after each one.
 *
 * Planning is pluggable (`setRoutePlanner`). server.js installs the OSRM road-network planner
 * (services/routing); without it (tests, ROUTING_PROVIDER=none) the admin's order is kept. Notification and
 * live-map layers subscribe to `routeEvents` and never affect a saved delivery if they fail.
 */

export const MAX_ROUTE_STOPS = 25;
export const routeEvents = new EventEmitter();
const ELIGIBLE_STATUSES = ['Packed', 'Out for Delivery'];

// ---------------------------------------------------------------- planner hook
/**
 * @typedef {{ key: string, coordinates: { lat: number, lng: number } }} PlanStop
 * @typedef {{ order: string[], legs?: Array<{ distanceMeters: number|null, durationSeconds: number|null }>, unreachable?: string[] }} Plan
 * @typedef {(input: { origin: {lat:number,lng:number}, stops: PlanStop[], objective: string, rates: object }) => Promise<Plan>} Planner
 */
/** @type {Planner} */
export const keepOrderPlanner = async ({ stops }) => ({
  order: stops.map((s) => s.key),
  legs: stops.map(() => ({ distanceMeters: null, durationSeconds: null })),
  unreachable: [],
});
let planner = keepOrderPlanner;
export function setRoutePlanner(fn) {
  planner = typeof fn === 'function' ? fn : keepOrderPlanner;
}

// ---------------------------------------------------------------- helpers
function routingSettings(settings) {
  const r = settings?.routing || {};
  return {
    objective: ROUTE_OBJECTIVES.includes(r.objective) ? r.objective : 'duration',
    costPerKmPaise: Number.isSafeInteger(r.costPerKmPaise) ? r.costPerKmPaise : 500,
    costPerHourPaise: Number.isSafeInteger(r.costPerHourPaise) ? r.costPerHourPaise : 0,
    staleLocationMinutes: Number.isSafeInteger(r.staleLocationMinutes) ? r.staleLocationMinutes : 10,
  };
}

/** Integer-paise estimate: distance × rate/km + time × rate/hour. Null when distances are unknown. */
export function estimateCostPaise(distanceMeters, durationSeconds, rates) {
  if (!Number.isSafeInteger(distanceMeters) || !Number.isSafeInteger(durationSeconds)) return null;
  return Math.round((distanceMeters * rates.costPerKmPaise) / 1000) + Math.round((durationSeconds * rates.costPerHourPaise) / 3600);
}

function depotOf(settings) {
  const c = settings?.storeCoordinates;
  return c && isValidCoordinates({ lat: c.lat, lng: c.lng }) ? { lat: c.lat, lng: c.lng } : null;
}

function plainCoords(c) {
  return c ? { lat: c.lat, lng: c.lng } : null;
}

/** A location is "current" only within the configured freshness window. Old locations are never used as current. */
export function isLocationFresh(route, rates, now = new Date()) {
  if (!route?.currentLocation || !route.lastLocationAt) return false;
  return now.getTime() - new Date(route.lastLocationAt).getTime() <= rates.staleLocationMinutes * 60_000;
}

const sumOrNull = (vals) => (vals.every((v) => Number.isSafeInteger(v)) ? vals.reduce((a, b) => a + b, 0) : null);

async function runTxn(fn) {
  const session = await mongoose.startSession();
  try {
    let out;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
}

function emitOrderUpdate(order) {
  try {
    const payload = { orderId: order.orderId, id: String(order._id), status: order.status, payment: { status: order.payment?.status } };
    if (order.user) emitToUser(String(order.user), 'order:update', payload);
    emitToAdmins('order:update', payload);
  } catch {
    // best effort
  }
}

function emitRouteEvent(type, route, extra = {}) {
  try {
    const driver = route.deliveryPerson?._id || route.deliveryPerson;
    routeEvents.emit(type, {
      routeId: route.routeId,
      id: String(route._id),
      deliveryPersonId: driver ? String(driver) : null,
      version: route.routeVersion,
      status: route.status,
      ...extra,
    });
  } catch {
    // listeners must never break delivery updates
  }
}

/**
 * Applies a plan to the route: pending stops get the planned order after any finished stops; leg
 * metrics and remaining totals are refreshed. Finished stops keep their sequence and are never re-added.
 */
function applyPlan(route, plan, rates, { setTotals = false } = {}) {
  const pending = route.stops.filter((s) => s.status === 'pending');
  const byKey = new Map(pending.map((s) => [String(s._id), s]));
  const ordered = plan.order.map((k) => byKey.get(k)).filter(Boolean);
  if (ordered.length !== pending.length) throw new Error('Planner returned an incomplete stop order');
  const unreachable = new Set(plan.unreachable || []);
  const finishedCount = route.stops.length - pending.length;
  ordered.forEach((s, i) => {
    s.sequence = finishedCount + i + 1;
    s.unreachable = unreachable.has(String(s._id));
    const leg = plan.legs?.[i] || {};
    s.legDistanceMeters = Number.isSafeInteger(leg.distanceMeters) ? leg.distanceMeters : null;
    s.legDurationSeconds = Number.isSafeInteger(leg.durationSeconds) ? leg.durationSeconds : null;
  });
  // Totals cover the stops a road route was found for; unreachable stops are flagged instead.
  const routed = ordered.filter((s) => !s.unreachable);
  const dist = routed.length ? sumOrNull(routed.map((s) => s.legDistanceMeters)) : null;
  const dur = routed.length ? sumOrNull(routed.map((s) => s.legDurationSeconds)) : null;
  route.remainingDistanceMeters = dist;
  route.remainingDurationSeconds = dur;
  route.remainingCostPaise = estimateCostPaise(dist, dur, rates);
  if (setTotals) {
    route.totalDistanceMeters = dist;
    route.estimatedDurationSeconds = dur;
    route.totalCostPaise = route.remainingCostPaise;
  }
  route.optimizedAt = new Date();
  route.lastOptimizationError = '';
}

// ---------------------------------------------------------------- DTOs
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

function stopDTO(s, order, { full }) {
  const a = order?.shippingAddress || {};
  return {
    id: String(s._id),
    orderId: s.orderId,
    sequence: s.sequence,
    status: s.status,
    coordinates: plainCoords(s.coordinates),
    unreachable: Boolean(s.unreachable),
    completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
    failureReason: s.failureReason || null,
    failureNote: s.failureNote || '',
    legDistanceMeters: s.legDistanceMeters ?? null,
    legDurationSeconds: s.legDurationSeconds ?? null,
    customer: full
      ? { name: a.name || '', phone: a.phone || '', line1: a.line1 || '', line2: a.line2 || '', landmark: a.landmark || '', city: a.city || '', pincode: a.pincode || '', instructions: a.deliveryInstructions || '' }
      : { firstName: firstName(a.name), area: a.landmark || a.city || '' },
    payment: order ? { method: order.payment?.method, codAmountPaise: order.payment?.method === 'cod' && order.payment?.status !== 'paid' ? order.pricing?.grandTotal ?? 0 : 0 } : null,
  };
}

/**
 * @param {object} route lean or doc
 * @param {{ full?: boolean, rates?: object }} opts full=true for admin / the route's own driver in the Mini App
 */
export async function toRouteDTO(route, { full = true, rates } = {}) {
  const ids = route.stops.map((s) => s.order);
  const orders = await Order.find({ _id: { $in: ids } }).select('orderId shippingAddress payment pricing status').lean();
  const byId = new Map(orders.map((o) => [String(o._id), o]));
  const stops = [...route.stops].sort((a, b) => a.sequence - b.sequence).map((s) => stopDTO(s, byId.get(String(s.order)), { full }));
  const r = rates || routingSettings(await StoreSettings.get());
  const driver = route.deliveryPerson && typeof route.deliveryPerson === 'object' && route.deliveryPerson.name
    ? { id: String(route.deliveryPerson._id), name: route.deliveryPerson.name, telegramLinked: Boolean(route.deliveryPerson.telegramUserId) }
    : { id: String(route.deliveryPerson) };
  return {
    id: String(route._id),
    routeId: route.routeId,
    status: route.status,
    objective: route.objective,
    version: route.routeVersion,
    deliveryPerson: driver,
    depot: plainCoords(route.depot),
    stops,
    progress: {
      total: stops.length,
      delivered: stops.filter((s) => s.status === 'delivered').length,
      failed: stops.filter((s) => s.status === 'failed').length,
      cancelled: stops.filter((s) => s.status === 'cancelled').length,
      remaining: stops.filter((s) => s.status === 'pending').length,
    },
    nextStopId: stops.find((s) => s.status === 'pending')?.id || null,
    location: {
      coordinates: plainCoords(route.currentLocation),
      accuracyMeters: route.locationAccuracyMeters ?? null,
      at: route.lastLocationAt ? new Date(route.lastLocationAt).toISOString() : null,
      source: route.locationSource || 'none',
      liveUntil: route.liveLocationUntil ? new Date(route.liveLocationUntil).toISOString() : null,
      fresh: isLocationFresh(route, r),
    },
    totals: {
      distanceMeters: route.totalDistanceMeters ?? null,
      durationSeconds: route.estimatedDurationSeconds ?? null,
      costPaise: route.totalCostPaise ?? null,
      remainingDistanceMeters: route.remainingDistanceMeters ?? null,
      remainingDurationSeconds: route.remainingDurationSeconds ?? null,
      remainingCostPaise: route.remainingCostPaise ?? null,
    },
    optimizedAt: route.optimizedAt ? new Date(route.optimizedAt).toISOString() : null,
    lastOptimizationError: route.lastOptimizationError || '',
    assignedAt: route.assignedAt ? new Date(route.assignedAt).toISOString() : null,
    startedAt: route.startedAt ? new Date(route.startedAt).toISOString() : null,
    completedAt: route.completedAt ? new Date(route.completedAt).toISOString() : null,
    cancelledAt: route.cancelledAt ? new Date(route.cancelledAt).toISOString() : null,
  };
}

// ---------------------------------------------------------------- eligible orders
const eligibleFilter = () => ({
  deliveryMethod: 'home_delivery',
  status: { $in: ELIGIBLE_STATUSES },
  deliveryRoute: null,
  'shippingAddress.coordinates.lat': { $type: 'number' },
});

export async function listEligibleOrders({ date } = {}) {
  const filter = eligibleFilter();
  if (date) filter['deliveryBatch.date'] = date;
  const orders = await Order.find(filter).sort({ 'deliveryBatch.date': 1, createdAt: 1 }).limit(200)
    .select('orderId status shippingAddress deliveryBatch deliverySlot payment pricing lastDeliveryFailure createdAt').lean();
  return orders.map((o) => ({
    id: String(o._id),
    orderId: o.orderId,
    status: o.status,
    customer: { name: o.shippingAddress?.name || '', phone: o.shippingAddress?.phone || '', line1: o.shippingAddress?.line1 || '', city: o.shippingAddress?.city || '', pincode: o.shippingAddress?.pincode || '' },
    coordinates: plainCoords(o.shippingAddress.coordinates),
    distanceKm: o.shippingAddress?.distanceKm ?? null,
    batchDate: o.deliveryBatch?.date || o.deliverySlot?.date || null,
    payment: { method: o.payment?.method, status: o.payment?.status },
    grandTotalPaise: o.pricing?.grandTotal ?? 0,
    lastDeliveryFailure: o.lastDeliveryFailure
      ? { reason: o.lastDeliveryFailure.reason, note: o.lastDeliveryFailure.note || '', at: new Date(o.lastDeliveryFailure.at).toISOString(), routeId: o.lastDeliveryFailure.routeId || '' }
      : null,
  }));
}

async function loadSelectedOrders(orderIds) {
  const unique = [...new Set(orderIds.map(String))];
  if (unique.length !== orderIds.length) throw ApiError.badRequest('Each order can be added only once', undefined, 'DUPLICATE_ORDER');
  if (unique.length < 1 || unique.length > MAX_ROUTE_STOPS) {
    throw ApiError.coded(400, 'ROUTE_SIZE_INVALID', `A route needs 1 to ${MAX_ROUTE_STOPS} orders`, { max: MAX_ROUTE_STOPS });
  }
  const orders = await Order.find({ _id: { $in: unique }, ...eligibleFilter() }).select('orderId shippingAddress').lean();
  if (orders.length !== unique.length) {
    const found = new Set(orders.map((o) => String(o._id)));
    const missing = unique.filter((id) => !found.has(id));
    throw ApiError.coded(409, 'ORDER_NOT_ASSIGNABLE', 'Some orders cannot be added to a route', { count: missing.length }, { orderIds: missing });
  }
  const byId = new Map(orders.map((o) => [String(o._id), o]));
  return unique.map((id) => byId.get(id));
}

async function planFresh(depot, orders, objective, rates) {
  const stops = orders.map((o) => ({ key: String(o._id), coordinates: plainCoords(o.shippingAddress.coordinates) }));
  const plan = await planner({ origin: depot, stops, objective, rates });
  return { stops, plan };
}

// ---------------------------------------------------------------- preview / create
export async function previewRoute({ orderIds, objective }) {
  const settings = await StoreSettings.get();
  const depot = depotOf(settings);
  if (!depot) throw ApiError.coded(409, 'STORE_LOCATION_REQUIRED', 'Set the store location in Settings before planning routes');
  const rates = routingSettings(settings);
  const goal = objective || rates.objective;
  const orders = await loadSelectedOrders(orderIds);
  let planned;
  try {
    planned = await planFresh(depot, orders, goal, rates);
  } catch {
    throw ApiError.unavailable('Route planning is unavailable right now. Please try again.', 'ROUTING_UNAVAILABLE');
  }
  // Build a throwaway route document to reuse the same plan logic as saved routes.
  const draft = new DeliveryRoute({
    routeId: 'PREVIEW',
    deliveryPerson: new mongoose.Types.ObjectId(),
    objective: goal,
    depot,
    stops: orders.map((o, i) => ({ _id: new mongoose.Types.ObjectId(), order: o._id, orderId: o.orderId, coordinates: o.shippingAddress.coordinates, sequence: i + 1 })),
  });
  const keyMap = new Map(draft.stops.map((s, i) => [planned.stops[i].key, String(s._id)]));
  applyPlan(draft, { ...planned.plan, order: planned.plan.order.map((k) => keyMap.get(k)), unreachable: (planned.plan.unreachable || []).map((k) => keyMap.get(k)) }, rates, { setTotals: true });
  const dto = await toRouteDTO(draft.toObject(), { full: true, rates });
  return { ...dto, id: null, routeId: null, status: 'preview' };
}

export async function createRoute({ orderIds, deliveryPersonId, objective }, adminUser) {
  const settings = await StoreSettings.get();
  const depot = depotOf(settings);
  if (!depot) throw ApiError.coded(409, 'STORE_LOCATION_REQUIRED', 'Set the store location in Settings before planning routes');
  const rates = routingSettings(settings);
  const goal = objective || rates.objective;

  const driver = await DeliveryPerson.findById(deliveryPersonId).lean();
  if (!driver || !driver.active) throw ApiError.coded(409, 'DELIVERY_PERSON_INACTIVE', 'Choose an active delivery person');

  const orders = await loadSelectedOrders(orderIds);
  let planned = null;
  try {
    planned = await planFresh(depot, orders, goal, rates);
  } catch {
    planned = null; // saved in the chosen order; the admin can recalculate later
  }

  const routeObjectId = new mongoose.Types.ObjectId();
  let created;
  try {
    created = await runTxn(async (session) => {
      // Claim every order atomically: fails if another route took it in the meantime.
      for (const o of orders) {
        const res = await Order.updateOne({ _id: o._id, ...eligibleFilter() }, { $set: { deliveryRoute: routeObjectId } }, { session });
        if (res.modifiedCount !== 1) {
          throw ApiError.coded(409, 'ORDER_NOT_ASSIGNABLE', 'Some orders cannot be added to a route', { count: 1 }, { orderIds: [String(o._id)] });
        }
      }
      const ctr = await Counter.findOneAndUpdate({ _id: 'deliveryRoute' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
      const route = new DeliveryRoute({
        _id: routeObjectId,
        routeId: `ROUTE-${String(ctr.seq).padStart(4, '0')}`,
        deliveryPerson: driver._id,
        activeDriverKey: String(driver._id),
        status: 'assigned',
        objective: goal,
        depot,
        stops: orders.map((o, i) => ({ order: o._id, orderId: o.orderId, coordinates: o.shippingAddress.coordinates, sequence: i + 1 })),
        assignedBy: adminUser._id,
        assignedAt: new Date(),
      });
      if (planned) {
        const keyMap = new Map(orders.map((o, i) => [String(o._id), String(route.stops[i]._id)]));
        applyPlan(route, { ...planned.plan, order: planned.plan.order.map((k) => keyMap.get(k)), unreachable: (planned.plan.unreachable || []).map((k) => keyMap.get(k)) }, rates, { setTotals: true });
      } else {
        route.lastOptimizationError = 'ROUTING_UNAVAILABLE';
      }
      await route.save({ session });
      return route;
    });
  } catch (err) {
    if (err?.code === 11000 && /activeDriverKey/.test(err.message || '')) {
      throw ApiError.coded(409, 'DELIVERY_PERSON_BUSY', 'This delivery person already has an active route');
    }
    throw err;
  }
  emitRouteEvent('route:assigned', created);
  return getRouteAdmin(created._id);
}

// ---------------------------------------------------------------- reads
export async function getRouteAdmin(id) {
  const route = await DeliveryRoute.findOne(routeLookup(id)).populate('deliveryPerson', 'name telegramUserId').lean();
  if (!route) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
  return toRouteDTO(route, { full: true });
}

export async function listRoutes({ status, page = 1, limit = 20 } = {}) {
  const filter = status === 'active' ? { status: { $in: ACTIVE_ROUTE_STATUSES } } : status ? { status } : {};
  const [items, total] = await Promise.all([
    DeliveryRoute.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('deliveryPerson', 'name telegramUserId').lean(),
    DeliveryRoute.countDocuments(filter),
  ]);
  const rates = routingSettings(await StoreSettings.get());
  return { items: await Promise.all(items.map((r) => toRouteDTO(r, { full: true, rates }))), total, page, limit };
}

export async function getActiveRouteForDriver(deliveryPersonId) {
  return DeliveryRoute.findOne({ deliveryPerson: deliveryPersonId, status: { $in: ACTIVE_ROUTE_STATUSES } });
}

function routeLookup(id) {
  const s = String(id || '').trim();
  return mongoose.Types.ObjectId.isValid(s) && s.length === 24 ? { _id: s } : { routeId: s };
}

/** Loads a route the given driver owns. Unknown and someone else's routes look the same (no probing). */
async function loadDriverRoute(routeId, deliveryPersonId, session) {
  const route = await DeliveryRoute.findOne({ ...routeLookup(routeId), deliveryPerson: deliveryPersonId }).session(session || null);
  if (!route) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
  return route;
}

// ---------------------------------------------------------------- start
/** Starts a route: packed orders go "Out for Delivery". actor: { deliveryPersonId } or { adminUser }. */
export async function startRoute(routeId, actor) {
  const route = await runTxn(async (session) => {
    const r = actor.deliveryPersonId
      ? await loadDriverRoute(routeId, actor.deliveryPersonId, session)
      : await DeliveryRoute.findOne(routeLookup(routeId)).session(session);
    if (!r) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
    if (r.status === 'in_progress') return r; // idempotent
    if (r.status !== 'assigned') throw ApiError.coded(409, 'ROUTE_NOT_ACTIVE', 'This route is no longer active');
    const now = new Date();
    const orderIds = r.stops.filter((s) => s.status === 'pending').map((s) => s.order);
    const orders = await Order.find({ _id: { $in: orderIds }, deliveryRoute: r._id }).session(session);
    for (const o of orders) {
      if (o.status === 'Packed') {
        applyOrderTransition(o, 'Out for Delivery', {
          actorId: actor.adminUser?._id || null,
          actorType: actor.adminUser ? 'admin' : 'delivery',
          deliveryPersonId: r.deliveryPerson,
          note: `Out for delivery on ${r.routeId}`,
          now,
        });
        await o.save({ session });
      }
    }
    r.status = 'in_progress';
    r.startedAt = now;
    r.routeVersion += 1;
    await r.save({ session });
    r.$locals.changedOrders = orders;
    return r;
  });
  for (const o of route.$locals.changedOrders || []) emitOrderUpdate(o);
  emitRouteEvent('route:updated', route, { reason: 'started' });
  return route;
}

// ---------------------------------------------------------------- finishing stops
async function finishRouteIfDone(route, session) {
  if (route.stops.some((s) => s.status === 'pending')) return false;
  route.status = 'completed';
  route.completedAt = new Date();
  route.activeDriverKey = null;
  clearLocation(route);
  route.remainingDistanceMeters = 0;
  route.remainingDurationSeconds = 0;
  route.remainingCostPaise = 0;
  await route.save({ session });
  return true;
}

function clearLocation(route) {
  route.currentLocation = null;
  route.locationAccuracyMeters = null;
  route.lastLocationAt = null;
  route.locationSource = 'none';
  route.liveLocationUntil = null;
}

/**
 * Driver marks a stop delivered. Idempotent: a repeat (double tap, duplicate Telegram callback)
 * returns { alreadyDone: true } and changes nothing. The order goes Delivered through the shared
 * lifecycle; then the remaining stops are re-planned from the driver's current location.
 */
export async function completeStop(
  routeId,
  stopId,
  {
    deliveryPersonId,
    collectedAmountPaise = undefined,
    paymentMode = 'cash',
    idempotencyKey = undefined,
    now = new Date(),
  },
) {
  const settings = await StoreSettings.get();
  const timezone = settings?.timezone || 'Asia/Kolkata';

  const result = await runTxn(async (session) => {
    const route = await loadDriverRoute(routeId, deliveryPersonId, session);
    const stop = route.stops.id(stopId);
    if (!stop) throw ApiError.notFound('Stop not found', 'STOP_NOT_FOUND');
    if (stop.status === 'delivered') return { route, alreadyDone: true };
    if (route.status === 'assigned') throw ApiError.coded(409, 'ROUTE_NOT_STARTED', 'Start the route before marking deliveries');
    if (route.status !== 'in_progress') throw ApiError.coded(409, 'ROUTE_NOT_ACTIVE', 'This route is no longer active');
    if (stop.status !== 'pending') throw ApiError.coded(409, 'STOP_NOT_PENDING', 'This stop is already closed', { status: stop.status });

    const order = await Order.findOne({ _id: stop.order, deliveryRoute: route._id }).session(session);
    if (!order) throw ApiError.coded(409, 'STOP_NOT_PENDING', 'This order is no longer on the route', { status: 'detached' });

    if (order.status === 'Delivered') {
      // Already delivered elsewhere (admin screen): just close the stop without duplicating cash ledger entries.
    } else {
      const wasAlreadyPaid = order.payment?.status === 'paid' || Boolean(order.payment?.codCollected);
      applyOrderTransition(order, 'Delivered', {
        actorType: 'delivery',
        deliveryPersonId,
        paymentMode: paymentMode === 'upi_qr' ? 'upi_qr' : 'cash',
        collectedAmountPaise,
        note: `Delivered on ${route.routeId}`,
        now,
      });
      await order.save({ session });

      if (
        !wasAlreadyPaid &&
        order.payment?.method === 'cod' &&
        order.payment?.collectionMethod === 'cash' &&
        (order.payment?.collectedAmountPaise || 0) > 0
      ) {
        await recordCollectionInTxn({
          order,
          routeId: route._id,
          driverId: deliveryPersonId,
          amountPaise: order.payment.collectedAmountPaise,
          now,
          timezone,
          idempotencyKey,
          actorType: 'delivery',
          actorId: deliveryPersonId,
          session,
        });
      }
    }
    stop.status = 'delivered';
    stop.completedAt = now;
    route.routeVersion += 1;
    await route.save({ session });
    const finished = await finishRouteIfDone(route, session);
    return { route, order, alreadyDone: false, finished };
  });
  return afterStopChange(result, 'delivered');
}

/** Driver reports a failed delivery. Needs a reason; the order is never marked delivered. */
export async function failStop(routeId, stopId, { deliveryPersonId, reason, note = '' }) {
  if (!DELIVERY_FAILURE_REASONS.includes(reason)) throw ApiError.badRequest('Choose a reason', undefined, 'VALIDATION_FAILED');
  const cleanNote = String(note || '').trim().slice(0, 300);
  if (reason === 'other' && !cleanNote) throw ApiError.badRequest('Please describe what went wrong', undefined, 'VALIDATION_FAILED');

  const result = await runTxn(async (session) => {
    const route = await loadDriverRoute(routeId, deliveryPersonId, session);
    const stop = route.stops.id(stopId);
    if (!stop) throw ApiError.notFound('Stop not found', 'STOP_NOT_FOUND');
    if (stop.status === 'failed') return { route, alreadyDone: true };
    if (route.status === 'assigned') throw ApiError.coded(409, 'ROUTE_NOT_STARTED', 'Start the route before reporting deliveries');
    if (route.status !== 'in_progress') throw ApiError.coded(409, 'ROUTE_NOT_ACTIVE', 'This route is no longer active');
    if (stop.status !== 'pending') throw ApiError.coded(409, 'STOP_NOT_PENDING', 'This stop is already closed', { status: stop.status });

    const now = new Date();
    const order = await Order.findOne({ _id: stop.order, deliveryRoute: route._id }).session(session);
    if (order) {
      // Order stays "Out for Delivery" and becomes available for a later route; the admin decides.
      order.deliveryRoute = null;
      order.lastDeliveryFailure = { reason, note: cleanNote, at: now, routeId: route.routeId };
      order.statusHistory.push({ status: order.status, at: now, actorType: 'delivery', deliveryPerson: deliveryPersonId, note: `Delivery failed on ${route.routeId}: ${reason}` });
      await order.save({ session });
    }
    stop.status = 'failed';
    stop.failureReason = reason;
    stop.failureNote = cleanNote;
    stop.completedAt = now;
    route.routeVersion += 1;
    await route.save({ session });
    const finished = await finishRouteIfDone(route, session);
    return { route, order, alreadyDone: false, finished };
  });
  return afterStopChange(result, 'failed');
}

async function afterStopChange(result, reason) {
  const { route, order, alreadyDone, finished } = result;
  if (alreadyDone) return { alreadyDone: true, route, recalculation: null };
  if (order) emitOrderUpdate(order);
  emitRouteEvent('route:updated', route, { reason, finished: Boolean(finished), orderId: order?.orderId || null });
  let recalculation = null;
  if (!finished) {
    // Never undoes the saved delivery: failures are stored on the route and reported.
    recalculation = await recalculateRoute(route._id, { trigger: reason }).catch(() => ({ recalculated: false, reason: 'ROUTING_FAILED' }));
  }
  const fresh = await DeliveryRoute.findById(route._id);
  return { alreadyDone: false, route: fresh, recalculation };
}

/**
 * Keeps an active route in step when an order is closed outside the route (admin marks it
 * delivered, or cancels it). Best effort; never throws into the caller's flow.
 */
export async function syncRouteStopForOrder(orderObjectId, outcome) {
  const status = outcome === 'delivered' ? 'delivered' : 'cancelled';
  const route = await DeliveryRoute.findOneAndUpdate(
    { status: { $in: ACTIVE_ROUTE_STATUSES }, stops: { $elemMatch: { order: orderObjectId, status: 'pending' } } },
    { $set: { 'stops.$.status': status, 'stops.$.completedAt': new Date() }, $inc: { routeVersion: 1 } },
    { returnDocument: 'after' },
  );
  if (!route) return null;
  const finished = await finishRouteIfDone(route);
  const stop = route.stops.find((s) => String(s.order) === String(orderObjectId));
  emitRouteEvent('route:updated', route, { reason: `order_${status}`, finished, orderId: stop?.orderId || null, by: 'admin' });
  if (!finished) await recalculateRoute(route._id, { trigger: `order_${status}` }).catch(() => null);
  return route;
}

// ---------------------------------------------------------------- recalculation
/**
 * Re-plans the remaining stops. Starts from the driver's current location when it is fresh; before
 * the route starts it may start from the store. A stale location is never treated as current: the
 * sequence is kept and the caller is told a fresh location is needed. Provider failures keep the
 * last valid route.
 */
export async function recalculateRoute(id, { trigger = 'manual' } = {}) {
  const settings = await StoreSettings.get();
  const rates = routingSettings(settings);
  const route = await DeliveryRoute.findOne(routeLookup(id));
  if (!route) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
  if (!ACTIVE_ROUTE_STATUSES.includes(route.status)) return { recalculated: false, reason: 'ROUTE_NOT_ACTIVE' };
  const pending = route.stops.filter((s) => s.status === 'pending');
  if (pending.length === 0) return { recalculated: false, reason: 'NO_PENDING_STOPS' };

  let origin = null;
  let originType = null;
  if (isLocationFresh(route, rates)) {
    origin = plainCoords(route.currentLocation);
    originType = 'driver';
  } else if (route.status === 'assigned' && route.depot) {
    origin = plainCoords(route.depot);
    originType = 'store';
  }
  const baseVersion = route.routeVersion;
  if (!origin) {
    await DeliveryRoute.updateOne({ _id: route._id, routeVersion: baseVersion }, { $set: { lastOptimizationError: 'LOCATION_STALE' } });
    emitRouteEvent('route:needs_location', route, { trigger });
    return { recalculated: false, reason: 'LOCATION_STALE' };
  }

  let plan;
  try {
    plan = await planner({
      origin,
      stops: pending.map((s) => ({ key: String(s._id), coordinates: plainCoords(s.coordinates) })),
      objective: route.objective,
      rates,
    });
    applyPlan(route, plan, rates);
  } catch {
    await DeliveryRoute.updateOne({ _id: route._id, routeVersion: baseVersion }, { $set: { lastOptimizationError: 'ROUTING_FAILED' } });
    emitRouteEvent('route:optimization_failed', route, { trigger });
    return { recalculated: false, reason: 'ROUTING_FAILED' };
  }

  // Version check: if anything changed the route meanwhile, this plan is stale and is dropped.
  const update = {
    stops: route.stops.map((s) => s.toObject()),
    remainingDistanceMeters: route.remainingDistanceMeters,
    remainingDurationSeconds: route.remainingDurationSeconds,
    remainingCostPaise: route.remainingCostPaise,
    optimizedAt: route.optimizedAt,
    lastOptimizationError: '',
    routeVersion: baseVersion + 1,
  };
  const saved = await DeliveryRoute.findOneAndUpdate({ _id: route._id, routeVersion: baseVersion }, { $set: update }, { returnDocument: 'after' });
  if (!saved) return { recalculated: false, reason: 'ROUTE_CHANGED' };
  emitRouteEvent('route:updated', saved, { reason: 'recalculated', trigger, origin: originType, ...(trigger === 'admin' ? { by: 'admin' } : {}) });
  return { recalculated: true, origin: originType, version: saved.routeVersion };
}

// ---------------------------------------------------------------- cancel
export async function cancelRoute(id, adminUser) {
  const route = await runTxn(async (session) => {
    const r = await DeliveryRoute.findOne(routeLookup(id)).session(session);
    if (!r) throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
    if (r.status === 'cancelled') return r;
    if (!ACTIVE_ROUTE_STATUSES.includes(r.status)) throw ApiError.coded(409, 'ROUTE_NOT_ACTIVE', 'This route is no longer active');
    const pendingOrders = r.stops.filter((s) => s.status === 'pending').map((s) => s.order);
    // Released orders keep their status (Packed / Out for Delivery) and can go on another route.
    await Order.updateMany({ _id: { $in: pendingOrders }, deliveryRoute: r._id }, { $set: { deliveryRoute: null } }, { session });
    r.stops.forEach((s) => {
      if (s.status === 'pending') s.status = 'cancelled';
    });
    r.status = 'cancelled';
    r.cancelledAt = new Date();
    r.cancelledBy = adminUser._id;
    r.activeDriverKey = null;
    clearLocation(r);
    r.routeVersion += 1;
    await r.save({ session });
    return r;
  });
  emitRouteEvent('route:updated', route, { reason: 'cancelled', finished: true, by: 'admin' });
  return getRouteAdmin(route._id);
}

// ---------------------------------------------------------------- location
/**
 * Stores the driver's latest location on their active route (no history). Does not re-plan the
 * route: that happens after deliveries, to keep routing API use low.
 * @returns {Promise<{ stored: boolean, reason?: string, route?: object }>}
 */
export async function recordDriverLocation(deliveryPersonId, { lat, lng, accuracyMeters = null, source, at = new Date(), liveUntil = null }) {
  const coords = { lat: Number(lat), lng: Number(lng) };
  if (!isValidCoordinates(coords)) return { stored: false, reason: 'INVALID_LOCATION' };
  const when = new Date(at);
  const now = Date.now();
  if (!Number.isFinite(when.getTime()) || when.getTime() > now + 60_000) return { stored: false, reason: 'INVALID_TIME' };
  const route = await getActiveRouteForDriver(deliveryPersonId);
  if (!route) return { stored: false, reason: 'NO_ACTIVE_ROUTE' };
  // Ignore updates older than the one already stored (out-of-order delivery).
  const res = await DeliveryRoute.findOneAndUpdate(
    { _id: route._id, status: { $in: ACTIVE_ROUTE_STATUSES }, $or: [{ lastLocationAt: null }, { lastLocationAt: { $lte: when } }] },
    {
      $set: {
        currentLocation: coords,
        locationAccuracyMeters: Number.isFinite(Number(accuracyMeters)) && Number(accuracyMeters) >= 0 ? Math.round(Number(accuracyMeters)) : null,
        lastLocationAt: when,
        locationSource: source,
        liveLocationUntil: liveUntil ? new Date(liveUntil) : null,
      },
    },
    { returnDocument: 'after' },
  );
  if (!res) return { stored: false, reason: 'OUT_OF_ORDER' };
  emitRouteEvent('route:location', res);
  return { stored: true, route: res };
}

/** Marks live location as ended (driver stopped sharing or it expired). Keeps the last point, which then goes stale. */
export async function endLiveLocation(deliveryPersonId) {
  const route = await getActiveRouteForDriver(deliveryPersonId);
  if (!route) return null;
  await DeliveryRoute.updateOne({ _id: route._id }, { $set: { liveLocationUntil: new Date() } });
  return route;
}

export { routingSettings };
