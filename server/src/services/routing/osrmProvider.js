import { isValidCoordinates } from '@mks/shared/geo';

/**
 * OSRM `table` client: road distances (m) and durations (s) between all points.
 *
 * Default server is the public OSRM demo (free, fair use ≈ 1 request/second, no uptime promise).
 * Requests are queued so this process never sends more than one per `minIntervalMs`.
 * Only coordinates are sent: no names, ids or addresses. Self-hosting later = change the base URL.
 */

export const MAX_TABLE_POINTS = 26; // origin + 25 stops

export class RoutingError extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.name = 'RoutingError';
    this.retryable = retryable;
  }
}

function checkMatrix(m, size) {
  return Array.isArray(m) && m.length === size && m.every((row) => Array.isArray(row) && row.length === size && row.every((v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)));
}

/**
 * @param {{ baseUrl?: string, timeoutMs?: number, minIntervalMs?: number, fetchImpl?: typeof fetch, retries?: number, sleep?: (ms:number)=>Promise<void> }} opts
 */
export function createOsrmProvider({
  baseUrl = 'https://router.project-osrm.org',
  timeoutMs = 8000,
  minIntervalMs = 1100,
  retries = 1,
  fetchImpl = (...a) => fetch(...a),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/.test(base)) throw new Error('OSRM base URL must be http(s)');
  let queue = Promise.resolve();
  let lastAt = 0;

  async function once(points) {
    const coords = points.map((p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(';');
    const url = `${base}/table/v1/driving/${coords}?annotations=duration,distance`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    } catch (err) {
      throw new RoutingError(err?.name === 'AbortError' ? 'Routing timed out' : 'Routing service unreachable', { retryable: true });
    } finally {
      clearTimeout(timer);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.code !== 'Ok') {
      throw new RoutingError(`Routing failed (${res.status}${body?.code ? ` ${body.code}` : ''})`, { retryable: res.status === 429 || res.status >= 500 });
    }
    if (!checkMatrix(body.durations, points.length) || !checkMatrix(body.distances, points.length)) {
      throw new RoutingError('Routing service returned an invalid matrix');
    }
    return { durations: body.durations, distances: body.distances };
  }

  async function throttled(points) {
    const wait = lastAt + minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    return once(points);
  }

  /** @param {{lat:number,lng:number}[]} points */
  async function table(points) {
    if (!Array.isArray(points) || points.length < 2 || points.length > MAX_TABLE_POINTS) {
      throw new RoutingError(`Routing needs 2 to ${MAX_TABLE_POINTS} points`);
    }
    if (!points.every((p) => isValidCoordinates(p))) throw new RoutingError('Invalid coordinates');
    const run = async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await throttled(points);
        } catch (err) {
          if (!(err instanceof RoutingError) || !err.retryable || attempt >= retries) throw err;
        }
      }
    };
    // One request at a time per process (fair use of the public server).
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  return { name: 'osrm', table };
}
