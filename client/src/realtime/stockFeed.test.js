import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POLL_MS, createStockFeed, withLiveStock } from './stockFeed.js';

const A = '64b000000000000000000001';
const B = '64b000000000000000000002';

/** Minimal stand-in for a socket.io-client Socket. */
function fakeSocket() {
  const s = new EventEmitter();
  s.connected = false;
  s.sent = [];
  const emitLocal = s.emit.bind(s);
  s.emit = (event, ...args) => {
    s.sent.push([event, ...args]);
    return true;
  };
  s.serverSends = (event, payload) => emitLocal(event, payload);
  s.goOnline = () => {
    s.connected = true;
    emitLocal('connect');
  };
  s.goOffline = () => {
    s.connected = false;
    emitLocal('disconnect', 'transport close');
  };
  s.disconnect = vi.fn();
  return s;
}

function fakeWindow() {
  const win = new EventEmitter();
  win.document = new EventEmitter();
  win.document.visibilityState = 'visible';
  win.document.addEventListener = (e, fn) => win.document.on(e, fn);
  win.document.removeEventListener = (e, fn) => win.document.off(e, fn);
  win.addEventListener = (e, fn) => win.on(e, fn);
  win.removeEventListener = (e, fn) => win.off(e, fn);
  return win;
}

let socket;
let win;
let fetchStock;
let stock;
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  socket = fakeSocket();
  win = fakeWindow();
  stock = { [A]: 10 };
  fetchStock = vi.fn(async (ids) => ({
    items: ids.filter((id) => id in stock).map((id) => ({ productId: id, variantId: `${id}-v`, stock: stock[id], stockUnit: 'pack', kind: 'packaged', status: stock[id] ? 'in_stock' : 'out_of_stock' })),
  }));
});
afterEach(() => vi.useRealTimers());

const makeFeed = () => createStockFeed({ connect: () => socket, fetchStock, target: win });

describe('stock feed — live socket', () => {
  it('subscribes to product rooms on connect and delivers stock:update for that product only', async () => {
    const feed = makeFeed();
    const got = vi.fn();
    feed.subscribe(A, got);
    socket.goOnline();
    await flush();
    expect(socket.sent).toContainEqual(['stock:subscribe', [A]]);
    expect(feed.state).toMatchObject({ connected: true, polling: false });

    got.mockClear();
    socket.serverSends('stock:update', { productId: A, variantId: `${A}-v`, stock: 4, status: 'low_stock' });
    socket.serverSends('stock:update', { productId: B, variantId: `${B}-v`, stock: 1, status: 'low_stock' });
    expect(got).toHaveBeenCalledTimes(1);
    expect(got.mock.calls[0][0]).toEqual([expect.objectContaining({ productId: A, stock: 4 })]);
  });

  it('does not poll while connected', async () => {
    const feed = makeFeed();
    feed.subscribe(A, () => {});
    socket.goOnline();
    await flush();
    fetchStock.mockClear();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(fetchStock).not.toHaveBeenCalled();
  });
});

describe('stock feed — fallback when the socket is down', () => {
  it('polls /products/stock every 30 s before the first connect and after a disconnect', async () => {
    const feed = makeFeed();
    const got = vi.fn();
    feed.subscribe(A, got);
    expect(feed.state.polling).toBe(true);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(fetchStock).toHaveBeenCalledWith([A]);
    expect(got).toHaveBeenLastCalledWith([expect.objectContaining({ stock: 10 })]);

    socket.goOnline();
    await flush();
    socket.goOffline();
    expect(feed.state).toMatchObject({ connected: false, polling: true });
    stock[A] = 3; // changed while offline; the event was missed
    fetchStock.mockClear();
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(fetchStock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchStock).toHaveBeenCalledTimes(1);
    expect(got).toHaveBeenLastCalledWith([expect.objectContaining({ stock: 3 })]);
  });

  it('on reconnect: resubscribes, refetches once to catch missed events, and stops polling', async () => {
    const feed = makeFeed();
    const got = vi.fn();
    feed.subscribe(A, got);
    socket.goOnline();
    await flush();
    socket.goOffline();
    stock[A] = 0;
    socket.sent.length = 0;
    fetchStock.mockClear();

    socket.goOnline();
    await flush();
    expect(socket.sent).toContainEqual(['stock:subscribe', [A]]);
    expect(fetchStock).toHaveBeenCalledTimes(1);
    expect(got).toHaveBeenLastCalledWith([expect.objectContaining({ stock: 0, status: 'out_of_stock' })]);
    expect(feed.state.polling).toBe(false);
  });

  it('refetches when the tab regains focus or becomes visible; skips polls while hidden', async () => {
    const feed = makeFeed();
    feed.subscribe(A, () => {});
    socket.goOnline();
    await flush();
    fetchStock.mockClear();
    win.emit('focus');
    await flush();
    expect(fetchStock).toHaveBeenCalledTimes(1);
    win.document.emit('visibilitychange');
    await flush();
    expect(fetchStock).toHaveBeenCalledTimes(2);

    socket.goOffline();
    win.document.visibilityState = 'hidden';
    fetchStock.mockClear();
    await vi.advanceTimersByTimeAsync(POLL_MS * 2);
    expect(fetchStock).not.toHaveBeenCalled();
  });

  it('survives a failing poll (server asleep) and keeps polling', async () => {
    fetchStock.mockRejectedValueOnce(new Error('Network Error'));
    const feed = makeFeed();
    const got = vi.fn();
    feed.subscribe(A, got);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(got).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(got).toHaveBeenCalledTimes(1);
  });

  it('requests at most 60 ids per call', async () => {
    const feed = makeFeed();
    const ids = Array.from({ length: 61 }, (_, i) => i.toString(16).padStart(24, '0'));
    for (const id of ids) feed.subscribe(id, () => {});
    await feed.refresh();
    expect(fetchStock.mock.calls.map(([part]) => part.length)).toEqual([60, 1]);
  });
});

describe('stock feed — unsubscribe', () => {
  it('leaves the room, and closes the socket and polling when the last product goes', async () => {
    const feed = makeFeed();
    const offA = feed.subscribe(A, () => {});
    const offB = feed.subscribe(B, () => {});
    socket.goOnline();
    await flush();
    offA();
    expect(socket.sent).toContainEqual(['stock:unsubscribe', [A]]);
    expect(socket.disconnect).not.toHaveBeenCalled();
    offB();
    expect(socket.disconnect).toHaveBeenCalled();
    expect(feed.state).toEqual({ connected: false, polling: false, products: [] });
    fetchStock.mockClear();
    win.emit('focus');
    await vi.advanceTimersByTimeAsync(POLL_MS * 2);
    expect(fetchStock).not.toHaveBeenCalled();
  });
});

describe('withLiveStock', () => {
  const product = { id: A, variants: [{ id: 'v1', stock: 10, stockStatus: 'in_stock' }, { id: 'v2', stock: 2, stockStatus: 'low_stock' }] };

  it('overrides stock and status of the variants that changed only', () => {
    const out = withLiveStock(product, { v1: { stock: 0, status: 'out_of_stock' } });
    expect(out.variants[0]).toEqual({ id: 'v1', stock: 0, stockStatus: 'out_of_stock' });
    expect(out.variants[1]).toBe(product.variants[1]);
    expect(product.variants[0].stock).toBe(10); // not mutated
  });

  it('returns the same object when nothing changed', () => {
    expect(withLiveStock(product, {})).toBe(product);
    expect(withLiveStock(product, { v2: { stock: 2, status: 'low_stock' } })).toBe(product);
    expect(withLiveStock(undefined, { v1: { stock: 1, status: 'in_stock' } })).toBeUndefined();
  });
});
