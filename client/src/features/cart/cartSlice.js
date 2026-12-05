import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { lineMrp, linePrice, sumPaise } from '@mks/shared/pricing';
import { validateLooseQty } from '@mks/shared/looseRules';
import { del, get, patch, post } from '../../api/client.js';
import { load, save } from '../../utils/storage.js';
import { clearAuth, fetchMe, loginUser, logoutUser, registerUser } from '../auth/authSlice.js';

export const MAX_PER_ITEM = LIMITS.PACKS_PER_LINE_MAX;

const looseMaxFor = (item) => {
  const ceiling = LIMITS.LOOSE_QTY_MAX[item.loose?.baseUnit] ?? 50_000;
  return Math.min(item.stock ?? ceiling, item.loose?.maxQty ?? ceiling, ceiling);
};

function createMergeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `merge-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function detectPriceChanges(prevItems, nextItems) {
  if (!prevItems?.length || !nextItems?.length) return [];
  const prevByVid = new Map(prevItems.map((i) => [i.variantId, i]));
  const changes = [];
  for (const next of nextItems) {
    const prev = prevByVid.get(next.variantId);
    if (prev && prev.price !== next.price && !next.unavailable) {
      changes.push({ variantId: next.variantId, name: next.name, nameHi: next.nameHi, from: prev.price, to: next.price });
    }
  }
  return changes;
}

const errPayload = (e) => ({ status: e.status, code: e.code || 'SERVER_ERROR', params: e.params || {}, message: e.message });

/*
 * Signed-in cart changes are optimistic: the screen updates the moment the customer taps, and the
 * server is told afterwards. Writes go through one queue so a quick run of taps reaches the server
 * in order, and each write sends the line's latest quantity (not "+1"), so the server ends up
 * matching the screen. The server still validates every write; if it refuses one, the cart is
 * reloaded from the server and the reason is shown.
 */
let cartWriteQueue = Promise.resolve();
let queuedWrites = 0;
function queueCartRequest(task) {
  queuedWrites += 1;
  const run = cartWriteQueue.then(task);
  cartWriteQueue = run.then(
    () => {},
    () => {},
  );
  return run.finally(() => {
    queuedWrites -= 1;
  });
}

const lineQty = (state, variantId) => state.cart.items.find((i) => i.variantId === variantId)?.qty ?? 0;

/** Sends one line's current on-screen quantity to the server (0 removes it). */
function pushLineToServer(variantId, getState) {
  const qty = lineQty(getState(), variantId);
  return qty > 0 ? patch(`/cart/items/${variantId}`, { qty }) : del(`/cart/items/${variantId}`);
}

async function applyCartChange({ dispatch, getState, rejectWithValue }, variantId, localAction, names = {}) {
  if (!getState().auth.user) {
    save('mks.pendingMergeId', null);
    dispatch(localAction);
    return null;
  }
  const before = lineQty(getState(), variantId);
  dispatch(localAction);
  if (lineQty(getState(), variantId) === before) return null; // nothing changed (e.g. already at the maximum)
  try {
    return await queueCartRequest(() => pushLineToServer(variantId, getState));
  } catch (e) {
    if (queuedWrites === 0) dispatch(fetchServerCart());
    return rejectWithValue({ ...errPayload(e), ...names });
  }
}

export const fetchServerCart = createAsyncThunk('cart/fetchServer', async (_, { rejectWithValue }) => {
  try {
    return await queueCartRequest(() => get('/cart'));
  } catch (e) {
    return rejectWithValue(errPayload(e));
  }
});

export const mergeGuestCart = createAsyncThunk(
  'cart/mergeGuest',
  async (_, { rejectWithValue }) => {
    const guestItems = load('mks.cart', []);
    if (!Array.isArray(guestItems) || guestItems.length === 0) {
      return null;
    }
    let mergeId = load('mks.pendingMergeId', null);
    if (!mergeId || typeof mergeId !== 'string') {
      mergeId = createMergeId();
      save('mks.pendingMergeId', mergeId);
    }
    try {
      const data = await post('/cart/merge', {
        mergeId,
        items: guestItems.map((i) => ({
          variantId: i.variantId,
          ...(i.productId ? { productId: i.productId } : {}),
          qty: i.qty,
        })),
      });
      // Clear local guest cart only after the server confirms the merge (§5.6)
      save('mks.cart', []);
      save('mks.pendingMergeId', null);
      return data;
    } catch (e) {
      return rejectWithValue(errPayload(e));
    }
  },
  {
    condition: (_, { getState }) => !getState().cart.mergeLoading,
  },
);

export const revertCartMergeThunk = createAsyncThunk(
  'cart/revertMerge',
  async ({ mergeId, keep = 'saved' }, { rejectWithValue }) => {
    try {
      return await post(`/cart/merge/${mergeId}/revert`, { keep });
    } catch (e) {
      return rejectWithValue(errPayload(e));
    }
  },
);

export const revalidateGuestCart = createAsyncThunk('cart/revalidateGuest', async (_, { getState, rejectWithValue }) => {
  const { items } = getState().cart;
  if (!items.length) return { items: [], summary: null };
  try {
    return await post('/cart/quote', {
      items: items.map((i) => ({ variantId: i.variantId, qty: i.qty })),
    });
  } catch (e) {
    return rejectWithValue(errPayload(e));
  }
});

const namesOf = (item) => (item ? { name: item.name, nameHi: item.nameHi || '' } : {});

export const syncAddItem = createAsyncThunk('cart/syncAdd', async (payload, api) =>
  applyCartChange(api, payload.variant.id, addItem(payload), {
    name: payload.product.name,
    nameHi: payload.product.nameHi || '',
  }),
);

export const syncSetLooseQty = createAsyncThunk('cart/syncSetLoose', async ({ variantId, qty }, api) =>
  applyCartChange(api, variantId, setLooseQty({ variantId, qty })),
);

export const syncIncrementItem = createAsyncThunk('cart/syncInc', async (variantId, api) => {
  const item = api.getState().cart.items.find((i) => i.variantId === variantId);
  return applyCartChange(api, variantId, incrementItem(variantId), namesOf(item));
});

export const syncDecrementItem = createAsyncThunk('cart/syncDec', async (variantId, api) =>
  applyCartChange(api, variantId, decrementItem(variantId)),
);

export const syncRemoveItem = createAsyncThunk('cart/syncRemove', async (variantId, api) =>
  applyCartChange(api, variantId, removeItem(variantId)),
);

/**
 * Wraps a local cart reducer. For a signed-in cart, a changed line drops its server-computed totals
 * (and the server summary) so the screen recalculates them until the server replies.
 */
function localEdit(variantIdOf, reducer) {
  return (state, action) => {
    const variantId = variantIdOf(action.payload);
    const before = state.items.find((i) => i.variantId === variantId)?.qty ?? 0;
    reducer(state, action);
    if (state.mode !== 'server') return;
    const item = state.items.find((i) => i.variantId === variantId);
    if ((item?.qty ?? 0) === before) return;
    if (item) {
      delete item.lineTotal;
      delete item.lineMrp;
    }
    state.summary = null;
  };
}

/**
 * Cart state supporting both guest localStorage cart and server-side persistent cart.
 * Server recalculates every amount; client values are display only.
 */
const slice = createSlice({
  name: 'cart',
  initialState: {
    mode: 'guest',
    items: load('mks.cart', []),
    summary: null,
    loading: false,
    mergeLoading: false,
    mergeInfo: null,
    drawerOpen: false,
    notice: null,
    priceNotices: [],
    /** Signed-in cart changes shown on screen but not yet answered by the server. */
    syncing: 0,
    /** Newest server cart received while other changes were still pending. */
    latestServerCart: null,
  },
  reducers: {
    addItem: localEdit((p) => p.variant.id, (state, { payload }) => {
      const { product, variant, qty: requestedQty } = payload;
      const names = { name: product.name, nameHi: product.nameHi || '' };
      const isLoose = (variant.kind || 'packaged') === 'loose' && variant.loose;

      if (isLoose) {
        const loose = variant.loose;
        const ceiling = LIMITS.LOOSE_QTY_MAX[loose.baseUnit] ?? 50_000;
        const max = Math.min(variant.stock, loose.maxQty, ceiling);
        if (variant.stock < loose.minQty || max < loose.minQty) {
          state.notice = { code: 'OUT_OF_STOCK', params: names };
          return;
        }
        const targetQty = requestedQty ?? loose.presetQtys?.find((q) => q <= max) ?? loose.minQty;
        if (!isSafeInt(targetQty) || validateLooseQty(loose, targetQty) !== null) return;
        if (targetQty > max) {
          state.notice = { code: 'MAX_QTY', params: { ...names, max, label: variant.label } };
          return;
        }
        const existing = state.items.find((i) => i.variantId === variant.id);
        if (existing) {
          existing.qty = targetQty;
          existing.maxQty = max;
          existing.stock = variant.stock;
          existing.loose = loose;
          existing.price = variant.price;
          existing.mrp = variant.mrp;
        } else {
          state.items.push({
            productId: product.id,
            variantId: variant.id,
            kind: 'loose',
            qty: targetQty,
            maxQty: max,
            stock: variant.stock,
            name: product.name,
            nameHi: product.nameHi || '',
            brand: product.brand,
            slug: product.slug,
            image: product.image,
            categoryColor: product.category?.color || null,
            categoryIcon: product.category?.icon || null,
            label: variant.label,
            loose,
            price: variant.price,
            mrp: variant.mrp,
          });
        }
        state.notice = { code: 'ADDED', params: names };
        return;
      }

      const max = Math.min(variant.stock, MAX_PER_ITEM);
      if (max <= 0) {
        state.notice = { code: 'OUT_OF_STOCK', params: names };
        return;
      }
      const existing = state.items.find((i) => i.variantId === variant.id);
      if (existing) {
        if (existing.qty >= max) {
          state.notice = { code: 'MAX_QTY', params: { ...names, max, label: variant.label } };
          return;
        }
        existing.qty += 1;
        existing.maxQty = max;
        state.notice = null;
        return;
      }
      state.items.push({
        productId: product.id,
        variantId: variant.id,
        kind: 'packaged',
        qty: 1,
        maxQty: max,
        name: product.name,
        nameHi: product.nameHi || '',
        brand: product.brand,
        slug: product.slug,
        image: product.image,
        categoryColor: product.category?.color || null,
        categoryIcon: product.category?.icon || null,
        label: variant.label,
        price: variant.price,
        mrp: variant.mrp,
      });
      state.notice = { code: 'ADDED', params: names };
    }),
    setLooseQty: localEdit((p) => p.variantId, (state, { payload }) => {
      const { variantId, qty } = payload;
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      if (item.kind === 'loose' && item.loose) {
        const max = looseMaxFor(item);
        if (!isSafeInt(qty) || qty < item.loose.minQty || qty > max) return;
        if (validateLooseQty(item.loose, qty) !== null) return;
        item.qty = qty;
        item.maxQty = max;
        return;
      }
      const max = Math.min(item.stock ?? MAX_PER_ITEM, MAX_PER_ITEM);
      if (!isSafeInt(qty) || qty <= 0 || qty > max) return;
      item.qty = qty;
      item.maxQty = max;
    }),
    decrementItem: localEdit((p) => p, (state, { payload: variantId }) => {
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      if (item.kind === 'loose' && item.loose) {
        if (!item.loose.allowCustomQty) {
          const presets = (item.loose.presetQtys || []).filter((q) => q < item.qty);
          if (!presets.length) state.items = state.items.filter((i) => i.variantId !== variantId);
          else item.qty = presets[presets.length - 1];
          return;
        }
        const next = item.qty - item.loose.stepQty;
        if (next < item.loose.minQty) state.items = state.items.filter((i) => i.variantId !== variantId);
        else item.qty = next;
        return;
      }
      item.qty -= 1;
      if (item.qty <= 0) state.items = state.items.filter((i) => i.variantId !== variantId);
    }),
    incrementItem: localEdit((p) => p, (state, { payload: variantId }) => {
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      if (item.kind === 'loose' && item.loose) {
        const max = looseMaxFor(item);
        if (!item.loose.allowCustomQty) {
          const nextPreset = (item.loose.presetQtys || []).find((q) => q > item.qty && q <= max);
          if (!nextPreset) {
            state.notice = { code: 'MAX_QTY', params: { name: item.name, nameHi: item.nameHi, max, label: item.label } };
            return;
          }
          item.qty = nextPreset;
          return;
        }
        const next = item.qty + item.loose.stepQty;
        if (next > max) {
          state.notice = { code: 'MAX_QTY', params: { name: item.name, nameHi: item.nameHi, max, label: item.label } };
          return;
        }
        item.qty = next;
        return;
      }
      if (item.qty >= item.maxQty) {
        state.notice = { code: 'MAX_QTY', params: { name: item.name, nameHi: item.nameHi, max: item.maxQty, label: item.label } };
        return;
      }
      item.qty += 1;
    }),
    removeItem: localEdit((p) => p, (state, { payload: variantId }) => {
      state.items = state.items.filter((i) => i.variantId !== variantId);
    }),
    clearCart(state) {
      state.items = [];
      state.summary = null;
      state.priceNotices = [];
    },
    openCart(state) {
      state.drawerOpen = true;
    },
    closeCart(state) {
      state.drawerOpen = false;
    },
    dismissNotice(state) {
      state.notice = null;
    },
    dismissPriceNotices(state) {
      state.priceNotices = [];
    },
    dismissMergeInfo(state) {
      state.mergeInfo = null;
    },
  },
  extraReducers: (b) => {
    const applyServerCart = (s, data, { invalidateUndo = false } = {}) => {
      if (!data) return;
      const changes = s.mode === 'server' ? detectPriceChanges(s.items, data.items) : [];
      if (changes.length) s.priceNotices = changes;
      s.mode = 'server';
      s.items = data.items;
      s.summary = data.summary;
      s.loading = false;
      if (invalidateUndo && s.mergeInfo) {
        s.mergeInfo = { ...s.mergeInfo, canUndo: false };
      }
    };
    const setErrorNotice = (s, payload) => {
      s.loading = false;
      s.mergeLoading = false;
      if (!payload) return;
      if (payload.isNotice) {
        s.notice = { code: payload.code, params: payload.params };
      } else {
        s.notice = { code: payload.code, params: payload.params || {}, isApiError: true, message: payload.message };
      }
    };

    const resetServerPending = (s) => {
      s.latestServerCart = null;
      s.mode = 'server';
      s.items = [];
      s.summary = null;
      s.priceNotices = [];
      s.mergeInfo = null;
      s.mergeLoading = false;
    };
    const resetToGuest = (s) => {
      s.latestServerCart = null;
      s.mode = 'guest';
      s.items = load('mks.cart', []);
      s.summary = null;
      s.priceNotices = [];
      s.mergeInfo = null;
      s.mergeLoading = false;
    };

    b.addCase(loginUser.fulfilled, resetServerPending)
      .addCase(registerUser.fulfilled, resetServerPending)
      .addCase(fetchMe.fulfilled, (s, { payload }) => {
        if (payload) s.mode = 'server';
      })
      .addCase(logoutUser.fulfilled, resetToGuest)
      .addCase(clearAuth, resetToGuest)
      .addCase(fetchServerCart.pending, (s) => {
        s.loading = true;
      })
      .addCase(fetchServerCart.fulfilled, (s, { payload }) => {
        if (s.syncing > 0) s.latestServerCart = payload;
        else applyServerCart(s, payload);
      })
      .addCase(fetchServerCart.rejected, (s) => {
        s.loading = false;
      })
      .addCase(mergeGuestCart.pending, (s) => {
        s.mergeLoading = true;
      })
      .addCase(mergeGuestCart.fulfilled, (s, { payload }) => {
        s.mergeLoading = false;
        if (!payload) return;
        applyServerCart(s, payload.cart);
        if (payload.hasChanges) {
          s.mergeInfo = {
            mergeId: payload.mergeId,
            savedCount: payload.savedCount,
            canUndo: payload.canUndo,
            undoExpiresAt: payload.undoExpiresAt,
            summary: payload.summary,
            adjustments: payload.adjustments || [],
            flags: payload.flags || [],
          };
          const hasNotableDiff =
            payload.savedCount > 0 ||
            (payload.summary?.merged?.length || 0) > 0 ||
            (payload.summary?.adjusted?.length || 0) > 0 ||
            (payload.summary?.insufficientStock?.length || 0) > 0 ||
            (payload.summary?.unavailable?.length || 0) > 0;
          if (hasNotableDiff) {
            s.drawerOpen = true;
          } else {
            s.notice = { code: 'CART_MERGED', params: {} };
          }
        }
      })
      .addCase(mergeGuestCart.rejected, (s, { payload }) => setErrorNotice(s, payload))
      .addCase(revertCartMergeThunk.pending, (s) => {
        s.mergeLoading = true;
      })
      .addCase(revertCartMergeThunk.fulfilled, (s, { payload }) => {
        s.mergeLoading = false;
        if (!payload) return;
        applyServerCart(s, payload.cart);
        s.mergeInfo = null;
        s.notice = {
          code: payload.revertedKeep === 'device' ? 'MERGE_KEPT_DEVICE' : 'MERGE_KEPT_SAVED',
          params: {},
        };
      })
      .addCase(revertCartMergeThunk.rejected, (s, { payload }) => {
        if (payload?.code === 'MERGE_UNDO_STALE' || payload?.code === 'MERGE_UNDO_EXPIRED') {
          if (s.mergeInfo) s.mergeInfo = { ...s.mergeInfo, canUndo: false };
        }
        setErrorNotice(s, payload);
      })
      .addCase(revalidateGuestCart.fulfilled, (s, { payload }) => {
        if (!payload || s.mode !== 'guest') return;
        const changes = detectPriceChanges(s.items, payload.items);
        if (changes.length) s.priceNotices = changes;
        s.items = payload.items;
        s.summary = payload.summary;
      });

    // Optimistic signed-in changes: the screen already shows them. Apply the server cart only once the
    // last pending change has answered, so earlier replies cannot make the quantity jump back.
    const syncThunks = [syncAddItem, syncSetLooseQty, syncIncrementItem, syncDecrementItem, syncRemoveItem];
    const settle = (s, serverCart) => {
      s.syncing = Math.max(0, s.syncing - 1);
      if (serverCart) s.latestServerCart = serverCart;
      if (s.syncing === 0 && s.latestServerCart && s.mode === 'server') {
        applyServerCart(s, s.latestServerCart, { invalidateUndo: true });
        s.latestServerCart = null;
      }
    };
    for (const thunk of syncThunks) {
      b.addCase(thunk.pending, (s) => {
        s.syncing += 1;
      })
        .addCase(thunk.fulfilled, (s, { payload }) => settle(s, payload))
        .addCase(thunk.rejected, (s, { payload }) => {
          settle(s, null);
          setErrorNotice(s, payload);
        });
    }
  },
});

export const {
  addItem,
  setLooseQty,
  decrementItem,
  incrementItem,
  removeItem,
  clearCart,
  openCart,
  closeCart,
  dismissNotice,
  dismissPriceNotices,
  dismissMergeInfo,
} = slice.actions;
export default slice.reducer;

export function itemLinePrice(item) {
  if (typeof item.lineTotal === 'number') return item.lineTotal;
  try {
    return linePrice(item, item.qty);
  } catch {
    return (item.price || 0) * (item.qty || 0);
  }
}

export function itemLineMrp(item) {
  if (typeof item.lineMrp === 'number') return item.lineMrp;
  try {
    return lineMrp(item, item.qty) ?? itemLinePrice(item);
  } catch {
    return (item.mrp || item.price || 0) * (item.qty || 0);
  }
}

export const selectCartItems = (s) => s.cart.items;
export const selectCartCount = createSelector(selectCartItems, (items) =>
  items.reduce((n, i) => (i.unavailable ? n : n + (i.kind === 'loose' ? 1 : i.qty)), 0),
);
export const selectCartTotals = createSelector(
  [selectCartItems, (s) => s.cart.summary],
  (items, summary) => {
    if (summary) {
      return { subtotal: summary.itemsTotal, mrpTotal: summary.mrpTotal, savings: summary.savings };
    }
    try {
      const valid = items.filter((i) => !i.unavailable);
      const subtotal = sumPaise(valid.map((i) => itemLinePrice(i)));
      const mrpTotal = sumPaise(valid.map((i) => itemLineMrp(i)));
      return { subtotal, mrpTotal, savings: Math.max(0, mrpTotal - subtotal) };
    } catch {
      return { subtotal: 0, mrpTotal: 0, savings: 0 };
    }
  },
);
export const selectQtyByVariant = (variantId) => (s) => s.cart.items.find((i) => i.variantId === variantId)?.qty || 0;
