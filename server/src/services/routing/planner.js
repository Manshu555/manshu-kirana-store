import { optimizeOpenPath } from './routeOptimizer.js';

/**
 * Builds a route planner (the contract used by deliveryRoute.service) from any matrix provider
 * with `table(points) => { distances, durations }`. Provider errors propagate, so the route
 * service keeps the last valid order and records ROUTING_FAILED.
 */
export function createMatrixPlanner(provider) {
  return async function plan({ origin, stops, objective, rates }) {
    if (!stops.length) return { order: [], legs: [], unreachable: [] };
    const matrix = await provider.table([origin, ...stops.map((s) => s.coordinates)]);
    const result = optimizeOpenPath(matrix, { objective, rates });
    const key = (i) => stops[i - 1].key;
    return {
      order: result.order.map(key),
      legs: result.legs,
      unreachable: result.unreachable.map(key),
      method: result.method,
    };
  };
}
