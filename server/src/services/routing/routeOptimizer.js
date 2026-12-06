/**
 * Open-path stop ordering ("travelling salesman" without returning to the start), pure functions.
 *
 * Input is a square matrix over [origin, stop1..stopN] from a road-routing provider. The driver
 * starts at index 0 and does not come back. Entries may be null where the provider found no road.
 *
 *  - N ≤ EXACT_LIMIT: Held–Karp dynamic programming (exact optimum).
 *  - Larger: nearest neighbour, then 2-opt and Or-opt improvement until no gain (deterministic).
 *
 * Stops the origin cannot reach are never dropped: they go last, in their given order, flagged.
 * Straight-line distance is never used as a cost.
 */

export const EXACT_LIMIT = 10;
const NO_ROAD = 1e12; // penalty for a missing edge between two reachable stops

const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * Integer-paise cost of one leg: round(m × perKm / 1000) + round(s × perHour / 3600).
 * Null when either part is missing.
 */
export function legCostPaise(distanceMeters, durationSeconds, { costPerKmPaise = 0, costPerHourPaise = 0 } = {}) {
  if (!finite(distanceMeters) || !finite(durationSeconds)) return null;
  return Math.round((distanceMeters * costPerKmPaise) / 1000) + Math.round((durationSeconds * costPerHourPaise) / 3600);
}

/** Builds the weight matrix the optimiser minimises, for one objective. */
export function weightMatrix({ distances, durations }, objective, rates = {}) {
  const useCost = objective === 'cost' && ((rates.costPerKmPaise || 0) > 0 || (rates.costPerHourPaise || 0) > 0);
  return durations.map((row, i) =>
    row.map((_, j) => {
      if (i === j) return 0;
      const d = distances[i]?.[j];
      const t = durations[i]?.[j];
      if (objective === 'distance') return finite(d) ? d : null;
      if (useCost) return legCostPaise(d, t, rates);
      return finite(t) ? t : null; // 'duration', or 'cost' with no rates set
    }),
  );
}

function pathCost(w, path) {
  let c = 0;
  let prev = 0;
  for (const p of path) {
    const e = w[prev][p];
    c += e == null ? NO_ROAD : e;
    prev = p;
  }
  return c;
}

/** Exact open-path optimum from node 0 over `nodes` (indices into w). */
function heldKarp(w, nodes) {
  const n = nodes.length;
  const full = (1 << n) - 1;
  const cost = new Float64Array((full + 1) * n).fill(Infinity);
  const parent = new Int16Array((full + 1) * n).fill(-1);
  const edge = (a, b) => (w[a][b] == null ? NO_ROAD : w[a][b]);
  for (let j = 0; j < n; j += 1) cost[(1 << j) * n + j] = edge(0, nodes[j]);
  for (let mask = 1; mask <= full; mask += 1) {
    for (let j = 0; j < n; j += 1) {
      if (!(mask & (1 << j))) continue;
      const cur = cost[mask * n + j];
      if (cur === Infinity) continue;
      for (let k = 0; k < n; k += 1) {
        if (mask & (1 << k)) continue;
        const next = mask | (1 << k);
        const c = cur + edge(nodes[j], nodes[k]);
        if (c < cost[next * n + k]) {
          cost[next * n + k] = c;
          parent[next * n + k] = j;
        }
      }
    }
  }
  let best = 0;
  for (let j = 1; j < n; j += 1) if (cost[full * n + j] < cost[full * n + best]) best = j;
  const order = [];
  let mask = full;
  let j = best;
  while (j !== -1) {
    order.push(nodes[j]);
    const p = parent[mask * n + j];
    mask &= ~(1 << j);
    j = p;
  }
  return order.reverse();
}

function nearestNeighbour(w, nodes) {
  const left = new Set(nodes);
  const path = [];
  let cur = 0;
  while (left.size) {
    let best = null;
    let bestCost = Infinity;
    for (const k of nodes) {
      if (!left.has(k)) continue;
      const c = w[cur][k] == null ? NO_ROAD : w[cur][k];
      if (c < bestCost) {
        bestCost = c;
        best = k;
      }
    }
    path.push(best);
    left.delete(best);
    cur = best;
  }
  return path;
}

/** 2-opt (segment reversal) and Or-opt (move 1–3 stops) until no improvement. Works for one-way costs too. */
function improve(w, start, { maxRounds = 50 } = {}) {
  let path = start.slice();
  let best = pathCost(w, path);
  for (let round = 0; round < maxRounds; round += 1) {
    let improved = false;
    const n = path.length;
    for (let i = 0; i < n - 1; i += 1) {
      for (let k = i + 1; k < n; k += 1) {
        const cand = [...path.slice(0, i), ...path.slice(i, k + 1).reverse(), ...path.slice(k + 1)];
        const c = pathCost(w, cand);
        if (c < best) {
          path = cand;
          best = c;
          improved = true;
        }
      }
    }
    for (let len = 1; len <= 3; len += 1) {
      for (let i = 0; i + len <= path.length; i += 1) {
        const seg = path.slice(i, i + len);
        const rest = [...path.slice(0, i), ...path.slice(i + len)];
        for (let at = 0; at <= rest.length; at += 1) {
          if (at === i) continue;
          const cand = [...rest.slice(0, at), ...seg, ...rest.slice(at)];
          const c = pathCost(w, cand);
          if (c < best) {
            path = cand;
            best = c;
            improved = true;
            break;
          }
        }
      }
    }
    if (!improved) break;
  }
  return path;
}

/**
 * @param {{ distances: (number|null)[][], durations: (number|null)[][] }} matrix (N+1)×(N+1), index 0 = origin
 * @param {{ objective?: 'distance'|'duration'|'cost', rates?: object }} opts
 * @returns {{ order: number[], legs: Array<{distanceMeters:number|null,durationSeconds:number|null}>, unreachable: number[], method: string }}
 *   order: stop indices 1..N in visiting order (unreachable last); legs align with order.
 */
export function optimizeOpenPath(matrix, { objective = 'duration', rates = {} } = {}) {
  const size = matrix.durations.length;
  const stops = Array.from({ length: size - 1 }, (_, i) => i + 1);
  const w = weightMatrix(matrix, objective, rates);
  const reachable = stops.filter((j) => w[0][j] != null);
  const unreachable = stops.filter((j) => w[0][j] == null);

  let order;
  let method;
  if (reachable.length <= 1) {
    order = reachable;
    method = 'trivial';
  } else if (reachable.length <= EXACT_LIMIT) {
    order = heldKarp(w, reachable);
    method = 'exact';
  } else {
    order = improve(w, nearestNeighbour(w, reachable));
    method = 'heuristic';
  }

  const round = (v) => (finite(v) ? Math.round(v) : null);
  const legs = [];
  let prev = 0;
  for (const j of order) {
    legs.push({ distanceMeters: round(matrix.distances[prev]?.[j]), durationSeconds: round(matrix.durations[prev]?.[j]) });
    prev = j;
  }
  for (let i = 0; i < unreachable.length; i += 1) legs.push({ distanceMeters: null, durationSeconds: null });
  return { order: [...order, ...unreachable], legs, unreachable, method };
}
