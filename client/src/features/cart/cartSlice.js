import { createSlice, createSelector } from '@reduxjs/toolkit';
import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { lineMrp, linePrice, sumPaise } from '@mks/shared/pricing';
import { validateLooseQty } from '@mks/shared/looseRules';
import { load } from '../../utils/storage.js';

export const MAX_PER_ITEM = LIMITS.PACKS_PER_LINE_MAX;

const looseMaxFor = (item) => {
  const ceiling = LIMITS.LOOSE_QTY_MAX[item.loose?.baseUnit] ?? 50_000;
  return Math.min(item.stock ?? ceiling, item.loose?.maxQty ?? ceiling, ceiling);
};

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
        if (!isSafeInt(targetQty) || validateLooseQty(loose, targetQty) !== null) {
          return;
        }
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
    },
    setLooseQty(state, { payload }) {
      const { variantId, qty } = payload;
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item || item.kind !== 'loose' || !item.loose) return;
      const max = looseMaxFor(item);
      if (!isSafeInt(qty) || qty < item.loose.minQty || qty > max) return;
      if (validateLooseQty(item.loose, qty) !== null) return;
      item.qty = qty;
      item.maxQty = max;
    },
    decrementItem(state, { payload: variantId }) {
      const item = state.items.find((i) => i.variantId === variantId);
      if (!item) return;
      if (item.kind === 'loose' && item.loose) {
        if (!item.loose.allowCustomQty) {
          const presets = (item.loose.presetQtys || []).filter((q) => q < item.qty);
          if (!presets.length) {
            state.items = state.items.filter((i) => i.variantId !== variantId);
          } else {
            item.qty = presets[presets.length - 1];
          }
          return;
        }
        const next = item.qty - item.loose.stepQty;
        if (next < item.loose.minQty) {
          state.items = state.items.filter((i) => i.variantId !== variantId);
        } else {
          item.qty = next;
        }
        return;
      }
      item.qty -= 1;
      if (item.qty <= 0) state.items = state.items.filter((i) => i.variantId !== variantId);
    },
    incrementItem(state, { payload: variantId }) {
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

export const { addItem, setLooseQty, decrementItem, incrementItem, removeItem, clearCart, openCart, closeCart, dismissNotice } =
  slice.actions;
export default slice.reducer;

export function itemLinePrice(item) {
  try {
    return linePrice(item, item.qty);
  } catch {
    return (item.price || 0) * (item.qty || 0);
  }
}

export function itemLineMrp(item) {
  try {
    return lineMrp(item, item.qty) ?? itemLinePrice(item);
  } catch {
    return (item.mrp || item.price || 0) * (item.qty || 0);
  }
}

export const selectCartItems = (s) => s.cart.items;
export const selectCartCount = createSelector(selectCartItems, (items) =>
  items.reduce((n, i) => n + (i.kind === 'loose' ? 1 : i.qty), 0),
);
export const selectCartTotals = createSelector(selectCartItems, (items) => {
  try {
    const subtotal = sumPaise(items.map((i) => itemLinePrice(i)));
    const mrpTotal = sumPaise(items.map((i) => itemLineMrp(i)));
    return { subtotal, mrpTotal, savings: Math.max(0, mrpTotal - subtotal) };
  } catch {
    return { subtotal: 0, mrpTotal: 0, savings: 0 };
  }
});
export const selectQtyByVariant = (variantId) => (s) => s.cart.items.find((i) => i.variantId === variantId)?.qty || 0;
