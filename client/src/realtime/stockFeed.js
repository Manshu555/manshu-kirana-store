/**
 * Live stock for product pages (Phase 5).
 *
 * One shared Socket.IO connection to the public `product:<id>` rooms. Sockets on free hosting drop
 * often (Render sleeps, mobile networks switch), so the feed never relies on them alone:
 *   - while disconnected it polls GET /products/stock every POLL_MS;
 *   - on (re)connect it resubscribes and refetches once, to catch events missed while offline;
 *   - when the tab regains focus or becomes visible it refetches.
 * Public rooms carry stock fields only; this feed sends no credentials.
 */
import { io } from 'socket.io-client';
import { get } from '../api/client.js';

export const POLL_MS = 30_000;
export const MAX_IDS_PER_REQUEST = 60; // server limit for /products/stock and stock:subscribe

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

const defaultConnect = () => io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: false });
const defaultFetchStock = (ids) => get(`/products/stock?ids=${ids.join(',')}`);

/**
 * @param {object} [deps] injectable for tests
 * @param {() => import('socket.io-client').Socket} [deps.connect]
 * @param {(ids: string[]) => Promise<{items: object[]}>} [deps.fetchStock]
 * @param {number} [deps.pollMs]
 * @param {Window|null} [deps.target] where focus / visibility events come from
 */
export function createStockFeed({ connect = defaultConnect, fetchStock = defaultFetchStock, pollMs = POLL_MS, target = typeof window === 'undefined' ? null : window } = {}) {
  /** productId -> Set<listener(updates[])> */
  const subs = new Map();
  let socket = null;
  let connected = false;
  let pollTimer = null;

  const hidden = () => target?.document?.visibilityState === 'hidden';

  function dispatch(updates) {
    const byProduct = new Map();
    for (const u of updates) {
      if (!u || !subs.has(u.productId)) continue;
      if (!byProduct.has(u.productId)) byProduct.set(u.productId, []);
      byProduct.get(u.productId).push(u);
    }
    for (const [productId, list] of byProduct) for (const fn of subs.get(productId) || []) fn(list);
  }

  async function refresh() {
    const ids = [...subs.keys()];
    if (!ids.length) return;
    await Promise.all(
      chunk(ids, MAX_IDS_PER_REQUEST).map((part) =>
        fetchStock(part).then(
          (data) => dispatch(data?.items || []),
          () => {}, // offline or server asleep: the next poll / reconnect tries again
        ),
      ),
    );
  }

  function startPolling() {
    if (pollTimer || !subs.size) return;
    pollTimer = setInterval(() => {
      if (!hidden()) refresh();
    }, pollMs);
  }
  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  const emitSubscribe = (ids) => {
    for (const part of chunk(ids, MAX_IDS_PER_REQUEST)) socket.emit('stock:subscribe', part);
  };

  function onConnect() {
    connected = true;
    stopPolling();
    if (subs.size) {
      emitSubscribe([...subs.keys()]); // rooms do not survive a reconnect
      refresh(); // events sent while we were away are lost; fetch the current values once
    }
  }
  function onDisconnect() {
    connected = false;
    startPolling();
  }
  const onFocus = () => refresh();
  const onVisibility = () => {
    if (!hidden()) refresh();
  };

  function open() {
    if (socket) return;
    socket = connect();
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('stock:update', (u) => dispatch([u]));
    target?.addEventListener?.('focus', onFocus);
    target?.document?.addEventListener?.('visibilitychange', onVisibility);
    if (!socket.connected) startPolling(); // poll until the first connect succeeds
  }

  function close() {
    stopPolling();
    target?.removeEventListener?.('focus', onFocus);
    target?.document?.removeEventListener?.('visibilitychange', onVisibility);
    socket?.removeAllListeners?.();
    socket?.disconnect?.();
    socket = null;
    connected = false;
  }

  /** Listens to stock changes of one product; returns the unsubscribe function. */
  function subscribe(productId, listener) {
    const isNew = !subs.has(productId);
    if (isNew) subs.set(productId, new Set());
    subs.get(productId).add(listener);
    open();
    if (isNew && connected) emitSubscribe([productId]);
    if (!connected) startPolling();

    return () => {
      const set = subs.get(productId);
      if (!set) return;
      set.delete(listener);
      if (set.size) return;
      subs.delete(productId);
      if (connected) socket.emit('stock:unsubscribe', [productId]);
      if (!subs.size) close();
    };
  }

  return {
    subscribe,
    refresh,
    /** for tests and diagnostics */
    get state() {
      return { connected, polling: Boolean(pollTimer), products: [...subs.keys()] };
    },
  };
}

/**
 * Applies live stock to a product DTO from GET /products/:slug. Returns the same object when nothing
 * changed, so React memoization keeps working.
 * @param {object|undefined} product
 * @param {Record<string, {stock: number, status: string}>} live variantId -> latest values
 */
export function withLiveStock(product, live) {
  if (!product || !live || !Object.keys(live).length) return product;
  let changed = false;
  const variants = product.variants.map((v) => {
    const l = live[v.id];
    if (!l || (l.stock === v.stock && l.status === v.stockStatus)) return v;
    changed = true;
    return { ...v, stock: l.stock, stockStatus: l.status };
  });
  return changed ? { ...product, variants } : product;
}

let shared = null;
/** The app-wide feed (one socket per tab). */
export function stockFeed() {
  shared ??= createStockFeed();
  return shared;
}
