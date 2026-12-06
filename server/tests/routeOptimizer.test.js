import { describe, expect, it, vi } from 'vitest';
import { EXACT_LIMIT, legCostPaise, optimizeOpenPath, weightMatrix } from '../src/services/routing/routeOptimizer.js';
import { createMatrixPlanner } from '../src/services/routing/planner.js';
import { RoutingError, createOsrmProvider } from '../src/services/routing/osrmProvider.js';

/** Matrix over [origin, ...points] on a plane: distance = euclidean (m), duration = distance / speed. */
function planeMatrix(points, { speed = 10 } = {}) {
  const d = points.map((a) => points.map((b) => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]))));
  return { distances: d, durations: d.map((row) => row.map((v) => Math.round(v / speed))) };
}
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
const randomPoints = (n, seed) => {
  const r = rng(seed);
  return Array.from({ length: n + 1 }, () => [Math.round(r() * 5000), Math.round(r() * 5000)]);
};
const openCost = (w, order) => order.reduce((acc, j, i) => acc + w[i === 0 ? 0 : order[i - 1]][j], 0);
function bruteForce(w, nodes) {
  let best = Infinity;
  const perm = (left, path) => {
    if (!left.length) return void (best = Math.min(best, openCost(w, path)));
    for (const x of left) perm(left.filter((y) => y !== x), [...path, x]);
  };
  perm(nodes, []);
  return best;
}

describe('route optimiser', () => {
  it('finds the exact optimum (checked against brute force) for up to 8 stops', () => {
    for (let n = 1; n <= 8; n += 1) {
      for (const seed of [1, 7, 42]) {
        const m = planeMatrix(randomPoints(n, seed * 100 + n));
        const res = optimizeOpenPath(m, { objective: 'distance' });
        const nodes = Array.from({ length: n }, (_, i) => i + 1);
        expect(res.order.sort((a, b) => a - b)).toEqual(nodes);
        const again = optimizeOpenPath(m, { objective: 'distance' });
        expect(openCost(m.distances, again.order)).toBe(bruteForce(m.distances, nodes));
        expect(again.method).toBe(n === 1 ? 'trivial' : 'exact');
      }
    }
  });

  it('is an open path: from one end of a street it drives straight along, without coming back', () => {
    const pts = [[0, 0], [400, 0], [100, 0], [300, 0], [200, 0]];
    const res = optimizeOpenPath(planeMatrix(pts), { objective: 'distance' });
    expect(res.order).toEqual([2, 4, 3, 1]);
    expect(res.legs.map((l) => l.distanceMeters)).toEqual([100, 100, 100, 100]);
  });

  it('uses the heuristic above the exact limit: visits every stop once, is deterministic and beats nearest-neighbour', () => {
    const n = 25;
    expect(n).toBeGreaterThan(EXACT_LIMIT);
    const m = planeMatrix(randomPoints(n, 2024));
    const a = optimizeOpenPath(m, { objective: 'distance' });
    const b = optimizeOpenPath(m, { objective: 'distance' });
    expect(a.method).toBe('heuristic');
    expect(a.order).toEqual(b.order);
    expect(new Set(a.order).size).toBe(n);
    // Nearest neighbour baseline
    const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
    const nn = [];
    let cur = 0;
    while (left.size) {
      const next = [...left].reduce((x, y) => (m.distances[cur][y] < m.distances[cur][x] ? y : x));
      nn.push(next);
      left.delete(next);
      cur = next;
    }
    expect(openCost(m.distances, a.order)).toBeLessThanOrEqual(openCost(m.distances, nn));
    // On a straight street the heuristic reaches the optimum too
    const street = [[0, 0], ...Array.from({ length: 15 }, (_, i) => [((i * 7) % 15 + 1) * 100, 0])];
    const s = optimizeOpenPath(planeMatrix(street), { objective: 'distance' });
    expect(openCost(planeMatrix(street).distances, s.order)).toBe(1500);
  });

  it('honours the objective: shortest, fastest or cheapest', () => {
    // Stop 1 is near but on a slow road; stop 2 is far on a fast road.
    const m = {
      distances: [
        [0, 1000, 3000],
        [1000, 0, 2500],
        [3000, 2500, 0],
      ],
      durations: [
        [0, 600, 200],
        [600, 0, 600],
        [200, 250, 0],
      ],
    };
    expect(optimizeOpenPath(m, { objective: 'distance' }).order).toEqual([1, 2]); // 1000+2500 < 3000+2500
    expect(optimizeOpenPath(m, { objective: 'duration' }).order).toEqual([2, 1]); // 200+250 < 600+600
    // Fuel only (₹10/km): like distance. Driver time only (₹600/h): like duration.
    expect(optimizeOpenPath(m, { objective: 'cost', rates: { costPerKmPaise: 1000, costPerHourPaise: 0 } }).order).toEqual([1, 2]);
    expect(optimizeOpenPath(m, { objective: 'cost', rates: { costPerKmPaise: 0, costPerHourPaise: 60000 } }).order).toEqual([2, 1]);
    // No rates set: cost falls back to duration
    expect(optimizeOpenPath(m, { objective: 'cost', rates: {} }).order).toEqual([2, 1]);
  });

  it('costs are integer paise', () => {
    expect(legCostPaise(1234, 0, { costPerKmPaise: 500 })).toBe(617); // 6.17 → 617
    expect(legCostPaise(1000, 1800, { costPerKmPaise: 500, costPerHourPaise: 10001 })).toBe(500 + 5001);
    expect(legCostPaise(null, 10, { costPerKmPaise: 500 })).toBeNull();
    const w = weightMatrix(planeMatrix([[0, 0], [333, 0]]), 'cost', { costPerKmPaise: 777, costPerHourPaise: 1 });
    expect(w.flat().every((v) => Number.isInteger(v))).toBe(true);
  });

  it('keeps unreachable stops, last and flagged; never drops a stop', () => {
    const m = planeMatrix([[0, 0], [100, 0], [9999, 9999], [200, 0]]);
    m.distances[0][2] = null;
    m.durations[0][2] = null;
    const res = optimizeOpenPath(m, { objective: 'duration' });
    expect(res.order).toEqual([1, 3, 2]);
    expect(res.unreachable).toEqual([2]);
    expect(res.legs[2]).toEqual({ distanceMeters: null, durationSeconds: null });

    const none = { distances: [[0, null, null], [null, 0, 5], [null, 5, 0]], durations: [[0, null, null], [null, 0, 5], [null, 5, 0]] };
    const all = optimizeOpenPath(none);
    expect(all.order).toEqual([1, 2]);
    expect(all.unreachable).toEqual([1, 2]);
  });

  it('handles no stops, one stop, and stops at the same address', () => {
    expect(optimizeOpenPath({ distances: [[0]], durations: [[0]] })).toMatchObject({ order: [], legs: [], unreachable: [] });
    expect(optimizeOpenPath(planeMatrix([[0, 0], [50, 0]])).order).toEqual([1]);
    const dup = optimizeOpenPath(planeMatrix([[0, 0], [500, 0], [100, 0], [500, 0], [300, 0]]), { objective: 'distance' });
    const i1 = dup.order.indexOf(1);
    const i3 = dup.order.indexOf(3);
    expect(Math.abs(i1 - i3)).toBe(1);
  });

  it('handles one-way (asymmetric) travel times', () => {
    const m = {
      distances: [[0, 100, 100], [100, 0, 100], [100, 100, 0]],
      durations: [[0, 10, 10], [10, 0, 1000], [10, 5, 0]], // 1→2 is very slow, 2→1 fast
    };
    expect(optimizeOpenPath(m).order).toEqual([2, 1]);
  });
});

describe('matrix planner', () => {
  it('maps stop keys and returns legs; provider errors propagate (route service keeps the last order)', async () => {
    const provider = { table: vi.fn(async (pts) => planeMatrix(pts.map((p) => [p.lng * 1e5, p.lat * 1e5]))) };
    const plan = createMatrixPlanner(provider);
    const stops = [
      { key: 'far', coordinates: { lat: 22.03, lng: 81.8 } },
      { key: 'near', coordinates: { lat: 22.01, lng: 81.8 } },
    ];
    const res = await plan({ origin: { lat: 22.0, lng: 81.8 }, stops, objective: 'distance', rates: {} });
    expect(res.order).toEqual(['near', 'far']);
    expect(res.legs).toHaveLength(2);
    expect(provider.table).toHaveBeenCalledWith([{ lat: 22.0, lng: 81.8 }, stops[0].coordinates, stops[1].coordinates]);
    expect(await plan({ origin: { lat: 22, lng: 81 }, stops: [], objective: 'duration', rates: {} })).toEqual({ order: [], legs: [], unreachable: [] });

    const failing = createMatrixPlanner({ table: async () => { throw new RoutingError('down'); } });
    await expect(failing({ origin: { lat: 22, lng: 81 }, stops, objective: 'duration' })).rejects.toThrow('down');
  });
});

describe('OSRM provider (fake fetch, no network)', () => {
  const pts = [{ lat: 22.1106, lng: 81.8229 }, { lat: 22.12, lng: 81.83 }];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const good = { code: 'Ok', durations: [[0, 60], [55, 0]], distances: [[0, 900], [880, 0]] };
  const make = (fetchImpl, extra = {}) => createOsrmProvider({ baseUrl: 'https://osrm.test/', fetchImpl, sleep: async () => {}, minIntervalMs: 0, ...extra });

  it('asks for a duration+distance table with lng,lat pairs and returns the matrices', async () => {
    const fetchImpl = vi.fn(async () => ok(good));
    const m = await make(fetchImpl).table(pts);
    expect(fetchImpl.mock.calls[0][0]).toBe('https://osrm.test/table/v1/driving/81.822900,22.110600;81.830000,22.120000?annotations=duration,distance');
    expect(m).toEqual({ durations: good.durations, distances: good.distances });
  });

  it('rejects bad input without calling the server', async () => {
    const fetchImpl = vi.fn();
    const p = make(fetchImpl);
    await expect(p.table([pts[0]])).rejects.toBeInstanceOf(RoutingError);
    await expect(p.table(Array(27).fill(pts[0]))).rejects.toBeInstanceOf(RoutingError);
    await expect(p.table([pts[0], { lat: 95, lng: 0 }])).rejects.toBeInstanceOf(RoutingError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('retries once on a server error or timeout, not on a bad request; validates the matrix', async () => {
    let n = 0;
    const flaky = vi.fn(async () => (++n === 1 ? { ok: false, status: 503, json: async () => ({}) } : ok(good)));
    await expect(make(flaky).table(pts)).resolves.toBeTruthy();
    expect(flaky).toHaveBeenCalledTimes(2);

    const timeout = vi.fn(async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; });
    await expect(make(timeout).table(pts)).rejects.toThrow('Routing timed out');
    expect(timeout).toHaveBeenCalledTimes(2);

    const bad = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ code: 'InvalidQuery' }) }));
    await expect(make(bad).table(pts)).rejects.toThrow(/InvalidQuery/);
    expect(bad).toHaveBeenCalledTimes(1);

    const wrongShape = vi.fn(async () => ok({ code: 'Ok', durations: [[0]], distances: [[0]] }));
    await expect(make(wrongShape).table(pts)).rejects.toThrow(/invalid matrix/);
    const negative = vi.fn(async () => ok({ ...good, durations: [[0, -5], [1, 0]] }));
    await expect(make(negative).table(pts)).rejects.toThrow(/invalid matrix/);
  });

  it('keeps unreachable pairs as null', async () => {
    const m = await make(async () => ok({ code: 'Ok', durations: [[0, null], [null, 0]], distances: [[0, null], [null, 0]] })).table(pts);
    expect(m.durations[0][1]).toBeNull();
  });

  it('spaces requests out (fair use of the public server) and runs them one at a time', async () => {
    const waits = [];
    let active = 0;
    let maxActive = 0;
    const fetchImpl = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return ok(good);
    };
    const p = createOsrmProvider({ baseUrl: 'https://osrm.test', fetchImpl, minIntervalMs: 1000, sleep: async (ms) => void waits.push(ms) });
    await Promise.all([p.table(pts), p.table(pts), p.table(pts)]);
    expect(maxActive).toBe(1);
    expect(waits).toHaveLength(2);
    expect(waits.every((w) => w > 900 && w <= 1000)).toBe(true);
  });
});
