import axios from 'axios';

let wakeListener = null;
let authExpiredListener = null;
let refreshInFlight = null;

/** Lets the UI show "waking up the server" when the free-tier API is cold-starting. */
export function onServerWaking(fn) {
  wakeListener = fn;
}

/** Notifies Redux auth state when a refresh attempt fails so stale user state is cleared. */
export function onAuthExpired(fn) {
  authExpiredListener = fn;
}

export const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 70000, // Render free instances can take ~30–60 s to wake up
  headers: { 'Content-Type': 'application/json' },
});

let pending = 0;
let wakeTimer = null;

api.interceptors.request.use((config) => {
  pending += 1;
  if (!wakeTimer) {
    wakeTimer = setTimeout(() => wakeListener?.(true), 5000);
  }
  return config;
});

function settle() {
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    clearTimeout(wakeTimer);
    wakeTimer = null;
    wakeListener?.(false);
  }
}

/**
 * Normalised API error: English `message` (fallback), stable `code` and `params`
 * that the UI translates with t(`errors:${code}`) — see useErrorText().
 */
export class ApiRequestError extends Error {
  constructor(message, { status, code, params, details } = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.params = params;
    this.details = details;
  }
}

const SKIP_REFRESH = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password'];

function normalizeError(error) {
  if (axios.isCancel(error)) return Object.assign(new Error('canceled'), { code: 'CANCELED' });
  const body = error.response?.data;
  const code =
    body?.code ||
    (error.code === 'ECONNABORTED' ? 'TIMEOUT' : !error.response ? 'NETWORK_ERROR' : error.response.status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST');
  const message =
    body?.message ||
    (code === 'TIMEOUT'
      ? 'The server is taking too long to respond. Please try again.'
      : code === 'NETWORK_ERROR'
        ? 'Cannot reach the store server. Check your connection and try again.'
        : 'Something went wrong. Please try again.');
  return new ApiRequestError(message, { status: error.response?.status, code, params: body?.params, details: body?.details });
}

api.interceptors.response.use(
  (res) => {
    settle();
    return res;
  },
  async (error) => {
    settle();
    const config = error.config;
    const status = error.response?.status;
    const url = config?.url || '';
    const canRefresh = status === 401 && config && !config._retry && !SKIP_REFRESH.some((p) => url.includes(p));

    if (canRefresh) {
      config._retry = true;
      try {
        refreshInFlight ||= api.post('/auth/refresh').finally(() => {
          refreshInFlight = null;
        });
        await refreshInFlight;
        return api(config);
      } catch (refreshErr) {
        authExpiredListener?.();
        return Promise.reject(normalizeError(refreshErr));
      }
    }

    return Promise.reject(normalizeError(error));
  },
);

/** Unwraps the {success, data} envelope. */
export const get = (url, config) => api.get(url, config).then((r) => r.data.data);
export const post = (url, body, config) => api.post(url, body, config).then((r) => r.data.data);
export const put = (url, body, config) => api.put(url, body, config).then((r) => r.data.data);
export const patch = (url, body, config) => api.patch(url, body, config).then((r) => r.data.data);
export const del = (url, config) => api.delete(url, config).then((r) => r.data.data);
