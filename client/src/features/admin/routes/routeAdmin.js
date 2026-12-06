/**
 * Pure helpers for the admin delivery-routes page.
 */
export const MAX_ROUTE_STOPS = 25;
export const OBJECTIVES = ['duration', 'distance', 'cost'];
export const FAILURE_REASONS = ['customer_unreachable', 'customer_not_home', 'address_not_found', 'customer_refused', 'payment_issue', 'vehicle_problem', 'other'];

/** Toggles an order id in the selection, never going over the stop limit. */
export function toggleSelection(selected, id, max = MAX_ROUTE_STOPS) {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else if (next.size < max) next.add(id);
  return next;
}

/** Selects all visible orders up to the limit, keeping the ones already chosen first. */
export function selectAll(selected, ids, max = MAX_ROUTE_STOPS) {
  const next = new Set(selected);
  for (const id of ids) {
    if (next.size >= max) break;
    next.add(id);
  }
  return next;
}

/** Count and cash-to-collect (integer paise) for the chosen orders. */
export function selectionSummary(orders, selected) {
  const chosen = orders.filter((o) => selected.has(o.id));
  const codPaise = chosen.reduce((sum, o) => sum + (o.payment?.method === 'cod' && o.payment?.status !== 'paid' ? o.grandTotalPaise || 0 : 0), 0);
  return { count: chosen.length, codPaise, failedBefore: chosen.filter((o) => o.lastDeliveryFailure).length };
}

/** Driver choices: active people first; busy ones (active route) can't take another route. */
export function driverOptions(people) {
  return people
    .filter((p) => p.active)
    .map((p) => ({ ...p, busy: Boolean(p.activeRoute), disabled: Boolean(p.activeRoute) }))
    .sort((a, b) => Number(a.busy) - Number(b.busy) || Number(b.telegramLinked) - Number(a.telegramLinked) || a.name.localeCompare(b.name));
}

/** Minutes since the driver's last location, or null. */
export function locationAgeMinutes(route, now = Date.now()) {
  const at = route?.location?.at ? Date.parse(route.location.at) : NaN;
  return Number.isFinite(at) ? Math.max(0, Math.round((now - at) / 60000)) : null;
}
