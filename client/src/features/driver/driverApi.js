import axios from 'axios';
import { ApiRequestError } from '../../api/client.js';

/**
 * API client for the driver Mini App. Separate from the storefront client: no cookies, no customer
 * refresh logic. The driver token lives only in memory (lost when the Mini App closes).
 */
const http = axios.create({ baseURL: '/api/v1/driver', withCredentials: false, timeout: 70000, headers: { 'Content-Type': 'application/json' } });

let token = null;
let initData = '';
let refreshTimer = null;
let sessionListener = null;

const toError = (error) => {
  const body = error.response?.data;
  const code = body?.code || (!error.response ? 'NETWORK_ERROR' : error.response.status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST');
  return new ApiRequestError(body?.message || 'Request failed', { status: error.response?.status, code, params: body?.params });
};

function schedule(expiresIn) {
  clearTimeout(refreshTimer);
  // Renew 5 minutes before expiry while the app stays open.
  refreshTimer = setTimeout(() => {
    http
      .post('/session/refresh', {}, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => accept(r.data.data))
      .catch(() => {});
  }, Math.max(30, expiresIn - 300) * 1000);
}

function accept(data) {
  token = data.token;
  schedule(data.expiresIn);
  sessionListener?.(data.driver);
  return data;
}

export function onDriverSession(fn) {
  sessionListener = fn;
}

/** Signs in with the Mini App's initData (verified on the server). */
export async function startSession(data) {
  initData = data;
  try {
    const r = await http.post('/session', { initData });
    return accept(r.data.data);
  } catch (e) {
    throw toError(e);
  }
}

async function call(method, url, body, retried = false) {
  try {
    const r = await http.request({ method, url, data: body, headers: { Authorization: `Bearer ${token}` } });
    return r.data.data;
  } catch (e) {
    const err = toError(e);
    // Expired token (phone slept): sign in again once with the same initData, if still accepted.
    if (!retried && err.status === 401 && initData) {
      await startSession(initData);
      return call(method, url, body, true);
    }
    throw err;
  }
}

export const driverApi = {
  route: (since) => call('get', since == null ? '/route' : `/route?since=${since}`),
  cashSummary: () => call('get', '/cash-summary'),
  start: () => call('post', '/route/start', {}),
  deliver: (stopId, body = {}) => call('post', `/stops/${stopId}/deliver`, body),
  fail: (stopId, reason, note) => call('post', `/stops/${stopId}/fail`, { reason, note }),
  realtimeTicket: () => call('post', '/realtime-ticket', {}),
  location: (lat, lng, accuracyMeters) => call('post', '/location', { lat, lng, accuracyMeters: accuracyMeters ?? null }),
};

export function endSession() {
  clearTimeout(refreshTimer);
  token = null;
  initData = '';
}
