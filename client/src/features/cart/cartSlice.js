import { createSlice, createSelector } from '@reduxjs/toolkit';
import { LIMITS } from '@mks/shared/limits';
import { load } from '../../utils/storage.js';

export const MAX_PER_ITEM = LIMITS.PACKS_PER_LINE_MAX;

/**
 * Guest cart kept in localStorage. Prices here are a display snapshot only —
 * the server recalculates every amount at checkout (never trusted from the client).
 * `notice` is { code, params } and is translated by the toast.
 */
const slice = createSlice({
  name: 'cart',
  initialState: { items: load('mks.cart', []), drawerOpen: false, notice: null },
  reducers: {
    addItem(state, { payload }) {
      const { product, variant } = payload;
      const names = { name: product.name, nameHi: product.nameHi || '' };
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
        qty: 1,
        maxQty: max,
        name: product.name,
        nameHi: product.nameHi || '',
        brand: product.brand,
        slug: product.slug,
        image: product.image,
        categoryColor: product.category?.color || null,
        label: variant.label,
        price: variant.price,
        mrp: variant.mrp,
      });
      state.notice = { code: 'ADDED', params: names };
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
        state.notice = { code: 'MAX_QTY', params: { name: item.name, nameHi: item.nameHi, max: item.maxQty, label: item.label } };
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
