import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('../../api/client.js', () => api);

const { default: cartReducer, syncDecrementItem, syncIncrementItem, syncRemoveItem } = await import('./cartSlice.js');

const serverLine = (qty) => ({
  variantId: 'v1',
  productId: 'p1',
  kind: 'packaged',
  name: 'Atta',
  nameHi: 'आटा',
  label: '1 kg',
  price: 5000,
  mrp: 5500,
  qty,
  stock: 20,
  maxQty: 10,
  lineTotal: 5000 * qty,
  lineMrp: 5500 * qty,
});
const serverCart = (qty) => ({
  items: qty > 0 ? [serverLine(qty)] : [],
  summary: { itemsTotal: 5000 * qty, mrpTotal: 5500 * qty, savings: 500 * qty },
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeStore(qty = 1) {
  return configureStore({
    reducer: { cart: cartReducer, auth: (s = { user: { id: 'u1' } }) => s },
    preloadedState: {
      cart: {
        mode: 'server',
        items: serverCart(qty).items,
        summary: serverCart(qty).summary,
        loading: false,
        mergeLoading: false,
        mergeInfo: null,
        drawerOpen: false,
        notice: null,
        priceNotices: [],
        syncing: 0,
        latestServerCart: null,
      },
    },
  });
}

const qtyOnScreen = (store) => store.getState().cart.items.find((i) => i.variantId === 'v1')?.qty ?? 0;

describe('signed-in cart changes are optimistic', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the new quantity before the server answers, then applies the server cart', async () => {
    const store = makeStore(1);
    const reply = deferred();
    api.patch.mockReturnValueOnce(reply.promise);

    const done = store.dispatch(syncIncrementItem('v1'));
    expect(qtyOnScreen(store)).toBe(2);
    expect(store.getState().cart.summary).toBeNull(); // totals recalculated locally meanwhile
    expect(store.getState().cart.items[0].lineTotal).toBeUndefined();

    reply.resolve(serverCart(2));
    await done;
    expect(api.patch).toHaveBeenCalledWith('/cart/items/v1', { qty: 2 });
    expect(store.getState().cart.syncing).toBe(0);
    expect(store.getState().cart.summary.itemsTotal).toBe(10000);
  });

  it('sends rapid taps one at a time, in order, without the quantity jumping back', async () => {
    const store = makeStore(1);
    const first = deferred();
    const second = deferred();
    api.patch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const a = store.dispatch(syncIncrementItem('v1'));
    const b = store.dispatch(syncIncrementItem('v1'));
    expect(qtyOnScreen(store)).toBe(3);
    await Promise.resolve();
    expect(api.patch).toHaveBeenCalledTimes(1); // the second waits for the first

    first.resolve(serverCart(2));
    await a;
    expect(qtyOnScreen(store)).toBe(3); // the older reply is not applied while a change is pending

    second.resolve(serverCart(3));
    await b;
    expect(api.patch).toHaveBeenNthCalledWith(2, '/cart/items/v1', { qty: 3 });
    expect(qtyOnScreen(store)).toBe(3);
    expect(store.getState().cart.summary.itemsTotal).toBe(15000);
  });

  it('removes the line at zero with a delete', async () => {
    const store = makeStore(1);
    api.del.mockResolvedValueOnce(serverCart(0));
    const done = store.dispatch(syncDecrementItem('v1'));
    expect(qtyOnScreen(store)).toBe(0);
    await done;
    expect(api.del).toHaveBeenCalledWith('/cart/items/v1');
    expect(store.getState().cart.items).toEqual([]);
  });

  it('reloads the server cart and shows the reason when the server refuses a change', async () => {
    const store = makeStore(2);
    api.patch.mockRejectedValueOnce(Object.assign(new Error('Only 2 left'), { status: 409, code: 'INSUFFICIENT_STOCK' }));
    api.get.mockResolvedValueOnce(serverCart(2));

    await store.dispatch(syncIncrementItem('v1'));
    expect(store.getState().cart.notice.code).toBe('INSUFFICIENT_STOCK');
    await vi.waitFor(() => expect(qtyOnScreen(store)).toBe(2));
    expect(api.get).toHaveBeenCalledWith('/cart');
  });

  it('does not call the server when nothing changed', async () => {
    const store = makeStore(10); // already at maxQty
    await store.dispatch(syncIncrementItem('v1'));
    expect(api.patch).not.toHaveBeenCalled();
    expect(store.getState().cart.notice.code).toBe('MAX_QTY');
    expect(store.getState().cart.syncing).toBe(0);
  });

  it('removes a line instantly', async () => {
    const store = makeStore(3);
    api.del.mockResolvedValueOnce(serverCart(0));
    const done = store.dispatch(syncRemoveItem('v1'));
    expect(store.getState().cart.items).toEqual([]);
    await done;
    expect(api.del).toHaveBeenCalledTimes(1);
  });
});
