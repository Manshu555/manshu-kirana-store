import { createSlice } from '@reduxjs/toolkit';
import { load } from '../../utils/storage.js';

/** Local wishlist (product ids). Synced to the account in Phase 3. */
const slice = createSlice({
  name: 'wishlist',
  initialState: { ids: load('mks.wishlist', []) },
  reducers: {
    toggleWishlist(state, { payload: productId }) {
      state.ids = state.ids.includes(productId)
        ? state.ids.filter((id) => id !== productId)
        : [...state.ids, productId];
    },
  },
});

export const { toggleWishlist } = slice.actions;
export default slice.reducer;
