import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { del, get, post } from '../../api/client.js';
import { load } from '../../utils/storage.js';
import { clearAuth, fetchMe, loginUser, logoutUser, registerUser } from '../auth/authSlice.js';

const errPayload = (e) => ({
  status: e.status,
  code: e.code || 'SERVER_ERROR',
  params: e.params || {},
  message: e.message,
});

const getProductId = (arg) => (typeof arg === 'string' ? arg : arg?.id);

export const fetchServerWishlist = createAsyncThunk(
  'wishlist/fetchServer',
  async (_, { rejectWithValue }) => {
    try {
      return await get('/wishlist');
    } catch (e) {
      return rejectWithValue(errPayload(e));
    }
  },
);

export const syncToggleWishlist = createAsyncThunk(
  'wishlist/syncToggle',
  async (productOrId, { dispatch, getState, rejectWithValue }) => {
    const productId = getProductId(productOrId);
    if (!productId) return null;

    const { auth, wishlist } = getState();
    if (!auth.user) {
      dispatch(toggleWishlist(productId));
      return null;
    }

    const wasSaved = wishlist.ids.includes(productId);
    try {
      return wasSaved ? await del(`/wishlist/${productId}`) : await post(`/wishlist/${productId}`);
    } catch (e) {
      return rejectWithValue({ ...errPayload(e), productId });
    }
  },
  {
    condition: (productOrId, { getState }) => {
      const productId = getProductId(productOrId);
      if (!productId) return false;
      const { wishlist } = getState();
      return !wishlist.pendingIds.includes(productId);
    },
  },
);

export const syncClearUnavailableWishlist = createAsyncThunk(
  'wishlist/clearUnavailable',
  async (_, { getState, rejectWithValue }) => {
    const { auth, wishlist } = getState();
    if (!auth.user || !wishlist.unavailableIds?.length) return null;
    try {
      await Promise.all(wishlist.unavailableIds.map((id) => del(`/wishlist/${id}`)));
      return await get('/wishlist');
    } catch (e) {
      return rejectWithValue(errPayload(e));
    }
  },
);

function applyServerWishlist(state, data) {
  if (!data) return;
  state.mode = 'server';
  state.ids = Array.isArray(data.ids) ? data.ids : [];
  state.items = Array.isArray(data.items) ? data.items : [];
  state.unavailableIds = Array.isArray(data.unavailableIds) ? data.unavailableIds : [];
  state.unavailableCount = data.unavailableCount ?? state.unavailableIds.length;
  state.status = 'succeeded';
  state.error = null;
}

/**
 * Wishlist state supporting both guest localStorage wishlist and
 * authenticated server-side persistent wishlist.
 */
const slice = createSlice({
  name: 'wishlist',
  initialState: {
    mode: 'guest',
    ids: load('mks.wishlist', []),
    items: [],
    unavailableIds: [],
    unavailableCount: 0,
    status: 'idle',
    error: null,
    pendingIds: [],
    notice: null,
  },
  reducers: {
    toggleWishlist(state, { payload: productId }) {
      if (!productId) return;
      state.ids = state.ids.includes(productId)
        ? state.ids.filter((id) => id !== productId)
        : [...state.ids, productId];
    },
    dismissWishlistNotice(state) {
      state.notice = null;
    },
  },
  extraReducers: (b) => {
    const resetToServerIdle = (s) => {
      s.mode = 'server';
      s.ids = [];
      s.items = [];
      s.unavailableIds = [];
      s.unavailableCount = 0;
      s.status = 'idle';
      s.error = null;
      s.pendingIds = [];
      s.notice = null;
    };
    const resetToGuest = (s) => {
      s.mode = 'guest';
      s.ids = load('mks.wishlist', []);
      s.items = [];
      s.unavailableIds = [];
      s.unavailableCount = 0;
      s.status = 'idle';
      s.error = null;
      s.pendingIds = [];
      s.notice = null;
    };

    b.addCase(loginUser.fulfilled, resetToServerIdle)
      .addCase(registerUser.fulfilled, resetToServerIdle)
      .addCase(fetchMe.fulfilled, (s, { payload }) => {
        if (payload) s.mode = 'server';
      })
      .addCase(logoutUser.fulfilled, resetToGuest)
      .addCase(clearAuth, resetToGuest)
      .addCase(fetchServerWishlist.pending, (s) => {
        s.status = 'loading';
        s.error = null;
      })
      .addCase(fetchServerWishlist.fulfilled, (s, { payload }) => {
        applyServerWishlist(s, payload);
      })
      .addCase(fetchServerWishlist.rejected, (s, { payload }) => {
        s.status = 'failed';
        s.error = payload || { code: 'SERVER_ERROR' };
      })
      .addCase(syncToggleWishlist.pending, (s, { meta }) => {
        const id = getProductId(meta.arg);
        if (id && !s.pendingIds.includes(id)) s.pendingIds.push(id);
      })
      .addCase(syncToggleWishlist.fulfilled, (s, { meta, payload }) => {
        const id = getProductId(meta.arg);
        s.pendingIds = s.pendingIds.filter((x) => x !== id);
        if (payload) applyServerWishlist(s, payload);
      })
      .addCase(syncToggleWishlist.rejected, (s, { meta, payload }) => {
        const id = getProductId(meta.arg);
        s.pendingIds = s.pendingIds.filter((x) => x !== id);
        if (payload) {
          s.notice = {
            code: payload.code || 'SERVER_ERROR',
            params: payload.params || {},
            message: payload.message,
            isApiError: true,
          };
        }
      })
      .addCase(syncClearUnavailableWishlist.fulfilled, (s, { payload }) => {
        if (payload) applyServerWishlist(s, payload);
      })
      .addCase(syncClearUnavailableWishlist.rejected, (s, { payload }) => {
        if (payload) {
          s.notice = {
            code: payload.code || 'SERVER_ERROR',
            params: payload.params || {},
            message: payload.message,
            isApiError: true,
          };
        }
      });
  },
});

export const { toggleWishlist, dismissWishlistNotice } = slice.actions;
export default slice.reducer;
