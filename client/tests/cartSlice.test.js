import { describe, expect, it } from 'vitest';
import reducer, {
  addItem,
  decrementItem,
  incrementItem,
  selectCartCount,
  selectCartTotals,
  setLooseQty,
} from '../src/features/cart/cartSlice.js';

const sugarProduct = { id: 'p1', name: 'Loose Pure Sugar', nameHi: 'खुली शुद्ध चीनी', brand: 'Manshu Staples', slug: 'loose-pure-sugar' };
const sugarVariant = {
  id: 'v-sugar',
  kind: 'loose',
  label: '1 kg',
  price: 5000,
  mrp: 5600,
  stock: 5000,
  loose: {
    baseUnit: 'g',
    displayUnit: 'kg',
    rate: { pricePaise: 5000, perQty: 1000 },
    mrpRate: { pricePaise: 5600, perQty: 1000 },
    minQty: 250,
    stepQty: 50,
    maxQty: 10000,
    presetQtys: [250, 500, 750, 1000, 2000, 5000],
    allowCustomQty: true,
  },
};

const packedProduct = { id: 'p2', name: 'Tata Salt', nameHi: 'टाटा नमक', brand: 'Tata', slug: 'tata-salt' };
const packedVariant = { id: 'v-salt', kind: 'packaged', label: '1 kg', price: 2800, mrp: 3000, stock: 10 };

describe('cartSlice loose & packaged support', () => {
  it('adds loose items in base units, counts as 1 item and calculates exact BigInt totals', () => {
    let state = reducer(undefined, { type: 'init' });
    state = reducer(state, addItem({ product: sugarProduct, variant: sugarVariant, qty: 250 }));
    expect(state.items[0].qty).toBe(250);
    expect(selectCartCount({ cart: state })).toBe(1);
    expect(selectCartTotals({ cart: state })).toEqual({ subtotal: 1250, mrpTotal: 1400, savings: 150 });

    // Replacing loose quantity with 750g
    state = reducer(state, setLooseQty({ variantId: 'v-sugar', qty: 750 }));
    expect(state.items[0].qty).toBe(750);
    expect(selectCartTotals({ cart: state })).toEqual({ subtotal: 3750, mrpTotal: 4200, savings: 450 });

    // Mixed cart with packaged item
    state = reducer(state, addItem({ product: packedProduct, variant: packedVariant }));
    expect(selectCartCount({ cart: state })).toBe(2);
    expect(selectCartTotals({ cart: state })).toEqual({ subtotal: 3750 + 2800, mrpTotal: 4200 + 3000, savings: 650 });
  });

  it('steps loose items by stepQty and rejects invalid quantities', () => {
    let state = reducer(undefined, { type: 'init' });
    state = reducer(state, addItem({ product: sugarProduct, variant: sugarVariant, qty: 250 }));
    state = reducer(state, incrementItem('v-sugar'));
    expect(state.items[0].qty).toBe(300);

    // Invalid step ignored
    state = reducer(state, setLooseQty({ variantId: 'v-sugar', qty: 275 }));
    expect(state.items[0].qty).toBe(300);

    // Decrement below minQty removes item
    state = reducer(state, setLooseQty({ variantId: 'v-sugar', qty: 250 }));
    state = reducer(state, decrementItem('v-sugar'));
    expect(state.items).toHaveLength(0);
  });
});
