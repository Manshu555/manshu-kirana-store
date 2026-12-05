import axios from 'axios';

let wakeListener = null;
/** Lets the UI show "waking up the server" when the free-tier API is cold-starting. */
export function onServerWaking(fn) {
  wakeListener = fn;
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

api.interceptors.response.use(
  (res) => {
    settle();
    return res;
  },
  (error) => {
    settle();
    const message =
      error.response?.data?.message ||
      (error.code === 'ECONNABORTED'
        ? 'The server is taking too long to respond. Please try again.'
        : error.message === 'Network Error'
          ? 'Cannot reach the store server. Check your connection and try again.'
          : 'Something went wrong. Please try again.');
    return Promise.reject(Object.assign(new Error(message), { status: error.response?.status, details: error.response?.data?.details }));
  },
);

/** Unwraps the {success, data} envelope. */
export const get = (url, config) => api.get(url, config).then((r) => r.data.data);
export const post = (url, body, config) => api.post(url, body, config).then((r) => r.data.data);
