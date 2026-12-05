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
import authReducer, { clearAuth, loginUser, logoutUser } from '../src/features/auth/authSlice.js';
import wishlistReducer, {
  dismissWishlistNotice,
  fetchServerWishlist,
  syncClearUnavailableWishlist,
  syncToggleWishlist,
  toggleWishlist,
} from '../src/features/wishlist/wishlistSlice.js';

function makeStore(preloadedState) {
  return configureStore({
    reducer: { auth: authReducer, wishlist: wishlistReducer },
    preloadedState,
  });
}

describe('wishlistSlice guest & server sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryStorage.clear();
  });

  it('toggles local guest IDs without calling the server when logged out', async () => {
    const store = makeStore();
    await store.dispatch(syncToggleWishlist({ id: 'prod-1' }));
    expect(store.getState().wishlist.mode).toBe('guest');
    expect(store.getState().wishlist.ids).toEqual(['prod-1']);
    expect(api.post).not.toHaveBeenCalled();

    store.dispatch(toggleWishlist('prod-1'));
    expect(store.getState().wishlist.ids).toEqual([]);
  });

  it('switches cleanly between server wishlist when signed in and guest wishlist on logout', async () => {
    memoryStorage.set('mks.wishlist', ['guest-item']);
    const store = makeStore();

    // Simulate guest state seeded from storage
    store.dispatch(logoutUser.fulfilled());
    expect(store.getState().wishlist.ids).toEqual(['guest-item']);

    // Login switches to server mode and resets before fetch
    store.dispatch(loginUser.fulfilled({ id: 'u1', name: 'Asha' }));
    expect(store.getState().wishlist.mode).toBe('server');
    expect(store.getState().wishlist.ids).toEqual([]);

    api.get.mockResolvedValueOnce({
      ids: ['srv-1'],
      items: [{ id: 'srv-1', name: 'Loose Sugar', variants: [] }],
      unavailableIds: ['stale-1'],
      unavailableCount: 1,
    });
    await store.dispatch(fetchServerWishlist());
    expect(store.getState().wishlist.ids).toEqual(['srv-1']);
    expect(store.getState().wishlist.unavailableCount).toBe(1);

    // Clear unavailable items via API
    api.del.mockResolvedValueOnce({});
    api.get.mockResolvedValueOnce({
      ids: ['srv-1'],
      items: [{ id: 'srv-1', name: 'Loose Sugar', variants: [] }],
      unavailableIds: [],
      unavailableCount: 0,
    });
    await store.dispatch(syncClearUnavailableWishlist());
    expect(api.del).toHaveBeenCalledWith('/wishlist/stale-1');
    expect(store.getState().wishlist.unavailableCount).toBe(0);

    // Sync add packaged item & remove saved item
    api.post.mockResolvedValueOnce({
      ids: ['srv-1', 'srv-2'],
      items: [
        { id: 'srv-1', name: 'Loose Sugar', variants: [] },
        { id: 'srv-2', name: 'Atta', variants: [] },
      ],
      unavailableIds: [],
      unavailableCount: 0,
    });
    await store.dispatch(syncToggleWishlist({ id: 'srv-2' }));
    expect(api.post).toHaveBeenCalledWith('/wishlist/srv-2');
    expect(store.getState().wishlist.ids).toEqual(['srv-1', 'srv-2']);

    api.del.mockResolvedValueOnce({
      ids: ['srv-2'],
      items: [{ id: 'srv-2', name: 'Atta', variants: [] }],
      unavailableIds: [],
      unavailableCount: 0,
    });
    await store.dispatch(syncToggleWishlist({ id: 'srv-1' }));
    expect(api.del).toHaveBeenCalledWith('/wishlist/srv-1');
    expect(store.getState().wishlist.ids).toEqual(['srv-2']);

    // Logout restores guest wishlist without leaking server items
    store.dispatch(logoutUser.fulfilled());
    expect(store.getState().wishlist.mode).toBe('guest');
    expect(store.getState().wishlist.ids).toEqual(['guest-item']);
    expect(store.getState().wishlist.items).toEqual([]);
  });

  it('records API error notice on failed toggle and clears server state on clearAuth', async () => {
    const store = makeStore({
      auth: { user: { id: 'u1' }, status: 'succeeded', checked: true, error: null },
      wishlist: {
        mode: 'server',
        ids: [],
        items: [],
        unavailableIds: [],
        unavailableCount: 0,
        status: 'succeeded',
        error: null,
        pendingIds: [],
        notice: null,
      },
    });

    api.post.mockRejectedValueOnce({ status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Product not found' });
    await store.dispatch(syncToggleWishlist('missing-id'));
    expect(store.getState().wishlist.notice).toMatchObject({ code: 'PRODUCT_NOT_FOUND', isApiError: true });

    store.dispatch(dismissWishlistNotice());
    expect(store.getState().wishlist.notice).toBeNull();

    store.dispatch(clearAuth());
    expect(store.getState().wishlist.mode).toBe('guest');
  });
});
