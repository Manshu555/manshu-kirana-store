import { createSlice, createSelector } from '@reduxjs/toolkit';
import { load } from '../../utils/storage.js';

export const MAX_PER_ITEM = 20;

/**
 * Guest cart kept in localStorage. Prices here are a display snapshot only —
 * the server recalculates every amount at checkout (never trusted from the client).
 */
const slice = createSlice({
  name: 'cart',
  initialState: { items: load('mks.cart', []), drawerOpen: false, notice: null },
  reducers: {
    addItem(state, { payload }) {
      const { product, variant } = payload;
      const max = Math.min(variant.stock, MAX_PER_ITEM);
      if (max <= 0) {
        state.notice = `${product.name} is out of stock`;
        return;
      }
      const existing = state.items.find((i) => i.variantId === variant.id);
      if (existing) {
        if (existing.qty >= max) {
          state.notice = `Only ${max} of ${product.name} (${variant.label}) can be added`;
          return;
        }
        existing.qty += 1;
        existing.maxQty = max;
      } else {
        state.items.push({
          productId: product.id,
          variantId: variant.id,
          qty: 1,
          maxQty: max,
          name: product.name,
          brand: product.brand,
          slug: product.slug,
          image: product.image,
          categoryColor: product.category?.color || null,
          label: variant.label,
          price: variant.price,
          mrp: variant.mrp,
        });
      }
      state.notice = null;
    },
    decrementItem(state, { payload: variantId }) {
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      item.qty -= 1;
      if (item.qty <= 0) state.items = state.items.filter((i) => i.variantId !== variantId);
    },
    incrementItem(state, { payload: variantId }) {
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      if (item.qty >= item.maxQty) {
        state.notice = `Only ${item.maxQty} of ${item.name} (${item.label}) can be added`;
        return;
      }
      item.qty += 1;
    },
    removeItem(state, { payload: variantId }) {
      state.items = state.items.filter((i) => i.variantId !== variantId);
    },
    clearCart(state) {
      state.items = [];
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
  },
});

export const { addItem, decrementItem, incrementItem, removeItem, clearCart, openCart, closeCart, dismissNotice } =
  slice.actions;
export default slice.reducer;

export const selectCartItems = (s) => s.cart.items;
export const selectCartCount = createSelector(selectCartItems, (items) => items.reduce((n, i) => n + i.qty, 0));
export const selectCartTotals = createSelector(selectCartItems, (items) => {
  const subtotal = items.reduce((t, i) => t + i.price * i.qty, 0);
  const mrpTotal = items.reduce((t, i) => t + i.mrp * i.qty, 0);
  return { subtotal, mrpTotal, savings: mrpTotal - subtotal };
});
export const selectQtyByVariant = (variantId) => (s) => s.cart.items.find((i) => i.variantId === variantId)?.qty || 0;
