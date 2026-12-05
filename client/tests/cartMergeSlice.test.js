import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';

const memoryStorage = vi.hoisted(() => new Map());

vi.mock('../src/utils/storage.js', () => ({
  load: (key, fallback) => (memoryStorage.has(key) ? memoryStorage.get(key) : fallback),
  save: (key, val) => memoryStorage.set(key, val),
}));

vi.mock('../src/api/client.js', () => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  onAuthExpired: vi.fn(),
  onServerWaking: vi.fn(),
}));

import * as api from '../src/api/client.js';
import authReducer, { loginUser, logoutUser } from '../src/features/auth/authSlice.js';
import cartReducer, {
  dismissMergeInfo,
  mergeGuestCart,
  revertCartMergeThunk,
  syncIncrementItem,
} from '../src/features/cart/cartSlice.js';

function makeStore(preloadedState) {
  return configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState,
  });
}

const attaLine = {
  productId: 'p-atta',
  variantId: 'v-atta',
  kind: 'packaged',
  qty: 3,
  maxQty: 50,
  stock: 20,
  name: 'Atta',
  price: 6600,
  mrp: 7000,
  lineTotal: 19800,
  lineMrp: 21000,
  available: true,
  unavailable: false,
  flags: [],
};

const sugarLine = {
  productId: 'p-sugar',
  variantId: 'v-sugar',
  kind: 'loose',
  qty: 1250,
  maxQty: 10000,
  stock: 5000,
  name: 'Sugar',
  price: 5000,
  mrp: 5600,
  lineTotal: 6250,
  lineMrp: 7000,
  loose: { baseUnit: 'g', displayUnit: 'kg', minQty: 250, stepQty: 50, maxQty: 10000, presetQtys: [250, 500], allowCustomQty: true },
  available: true,
  unavailable: false,
  flags: [],
};

describe('cartSlice merge & undo integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryStorage.clear();
  });

  it('merges guest cart on login, clears storage only after success, and handles undo/invalidation', async () => {
    memoryStorage.set('mks.cart', [{ variantId: 'v-sugar', productId: 'p-sugar', qty: 500 }]);
    const store = makeStore();

    store.dispatch(loginUser.fulfilled({ id: 'user-1', name: 'Asha' }));
    expect(store.getState().cart.mode).toBe('server');

    api.post.mockResolvedValueOnce({
      mergeId: 'm-1',
      hasChanges: true,
      savedCount: 1,
      canUndo: true,
      undoExpiresAt: '2030-01-01T00:00:00.000Z',
      summary: {
        added: [],
        merged: [{ variantId: 'v-sugar', name: 'Sugar', kind: 'loose', baseUnit: 'g', prevSavedQty: 750, guestQty: 500, finalQty: 1250 }],
        adjusted: [],
        insufficientStock: [],
        unavailable: [],
      },
      adjustments: [],
      flags: [],
      cart: {
        items: [attaLine, sugarLine],
        summary: { itemCount: 4, itemsTotal: 26050, mrpTotal: 28000, savings: 1950, deliveryFee: 3000, freeDeliveryAbove: 49900, toFreeDelivery: 23850, minOrderAmount: 19900, belowMinOrder: false, grandTotal: 29050, hasIssues: false, canCheckout: true },
      },
    });

    await store.dispatch(mergeGuestCart());
    expect(api.post).toHaveBeenCalledWith('/cart/merge', expect.objectContaining({
      items: [{ variantId: 'v-sugar', productId: 'p-sugar', qty: 500 }],
    }));
    expect(memoryStorage.get('mks.cart')).toEqual([]);
    expect(memoryStorage.get('mks.pendingMergeId')).toBeNull();
    expect(store.getState().cart.drawerOpen).toBe(true);
    expect(store.getState().cart.mergeInfo.canUndo).toBe(true);

    // Subsequent cart edit disables canUndo immediately on client
    api.patch.mockResolvedValueOnce({
      items: [{ ...attaLine, qty: 4 }, sugarLine],
      summary: { itemCount: 5, itemsTotal: 32650, mrpTotal: 35000, savings: 2350, deliveryFee: 3000, freeDeliveryAbove: 49900, toFreeDelivery: 17250, minOrderAmount: 19900, belowMinOrder: false, grandTotal: 35650, hasIssues: false, canCheckout: true },
    });
    await store.dispatch(syncIncrementItem('v-atta'));
    expect(store.getState().cart.mergeInfo.canUndo).toBe(false);

    store.dispatch(dismissMergeInfo());
    expect(store.getState().cart.mergeInfo).toBeNull();
  });

  it('preserves guest localStorage when merge fails, supports revert, and clears session cleanly on logout/account switch', async () => {
    const guestSnapshot = [{ variantId: 'v-sugar', productId: 'p-sugar', qty: 500 }];
    memoryStorage.set('mks.cart', guestSnapshot);
    const store = makeStore({ auth: { user: { id: 'u1' }, status: 'succeeded', checked: true } });

    api.post.mockRejectedValueOnce({ status: 500, code: 'SERVER_ERROR', message: 'Network failed' });
    await store.dispatch(mergeGuestCart());
    // Guest storage untouched on failure, and pendingMergeId preserved for idempotent retry
    expect(memoryStorage.get('mks.cart')).toEqual(guestSnapshot);
    const savedMergeId = memoryStorage.get('mks.pendingMergeId');
    expect(typeof savedMergeId).toBe('string');

    // Retry uses identical mergeId and succeeds
    api.post.mockResolvedValueOnce({
      mergeId: savedMergeId,
      hasChanges: true,
      savedCount: 1,
      canUndo: true,
      summary: { added: [], merged: [{ variantId: 'v-sugar' }], adjusted: [], insufficientStock: [], unavailable: [] },
      adjustments: [],
      flags: [],
      cart: { items: [sugarLine], summary: { itemCount: 1, itemsTotal: 6250, mrpTotal: 7000, savings: 750, deliveryFee: 3000, grandTotal: 9250 } },
    });
    await store.dispatch(mergeGuestCart());
    expect(api.post).toHaveBeenLastCalledWith('/cart/merge', {
      mergeId: savedMergeId,
      items: guestSnapshot,
    });
    expect(memoryStorage.get('mks.cart')).toEqual([]);

    // Revert merge -> restores saved cart
    api.post.mockResolvedValueOnce({
      mergeId: savedMergeId,
      revertedKeep: 'saved',
      cart: { items: [attaLine], summary: { itemCount: 3, itemsTotal: 19800, mrpTotal: 21000, savings: 1200, deliveryFee: 3000, grandTotal: 22800 } },
    });
    await store.dispatch(revertCartMergeThunk({ mergeId: savedMergeId, keep: 'saved' }));
    expect(store.getState().cart.items).toEqual([attaLine]);
    expect(store.getState().cart.mergeInfo).toBeNull();
    expect(store.getState().cart.notice.code).toBe('MERGE_KEPT_SAVED');

    // Logout & switch account leaves zero residue from previous user
    store.dispatch(logoutUser.fulfilled());
    expect(store.getState().cart.mode).toBe('guest');
    expect(store.getState().cart.items).toEqual([]);

    store.dispatch(loginUser.fulfilled({ id: 'user-2', name: 'Ravi' }));
    expect(store.getState().cart.items).toEqual([]);
    expect(store.getState().cart.mergeInfo).toBeNull();
  });
});
