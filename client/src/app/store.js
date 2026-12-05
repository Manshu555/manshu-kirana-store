import { configureStore } from '@reduxjs/toolkit';
import storeReducer, { setServerWaking } from '../features/store/storeSlice.js';
import catalogReducer from '../features/catalog/catalogSlice.js';
import cartReducer from '../features/cart/cartSlice.js';
import wishlistReducer from '../features/wishlist/wishlistSlice.js';
import { onServerWaking } from '../api/client.js';
import { save } from '../utils/storage.js';

export const store = configureStore({
  reducer: {
    store: storeReducer,
    catalog: catalogReducer,
    cart: cartReducer,
    wishlist: wishlistReducer,
  },
});

onServerWaking((waking) => store.dispatch(setServerWaking(waking)));

// Persist cart & wishlist (cart persists across refreshes)
let prev = {};
store.subscribe(() => {
  const { cart, wishlist } = store.getState();
  if (cart.items !== prev.cart) save('mks.cart', cart.items);
  if (wishlist.ids !== prev.wishlist) save('mks.wishlist', wishlist.ids);
  prev = { cart: cart.items, wishlist: wishlist.ids };
});
