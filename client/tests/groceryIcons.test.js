import { describe, expect, it } from 'vitest';
import { CATEGORY_ICON_CHOICES, GROCERY_ICONS, resolveProductFallbackIcon } from '../src/components/ui/GroceryIcons.jsx';

describe('GroceryIcons standard product & category resolution', () => {
  it('resolves distinct vegetable & staple icons instead of repeating Apple on missing product photos', () => {
    expect(resolveProductFallbackIcon('Potato', 'Apple')).toBe('Potato');
    expect(resolveProductFallbackIcon('Onion', 'Apple')).toBe('Onion');
    expect(resolveProductFallbackIcon('Lemon', 'Apple')).toBe('Lemon');
    expect(resolveProductFallbackIcon('Fresh Tomato Hybrid', 'Vegetables')).toBe('Tomato');
    expect(resolveProductFallbackIcon('ताज़ा आलू', 'Vegetables')).toBe('Potato');
    expect(resolveProductFallbackIcon('Toor Dal', 'Wheat')).toBe('Dal');
    expect(resolveProductFallbackIcon('Amul Milk', 'Milk')).toBe('Milk');
    expect(resolveProductFallbackIcon('Unknown Item', 'Vegetables')).toBe('Vegetables');
  });

  it('registers SVG icon components for every category icon choice and fallback matcher', () => {
    for (const choice of CATEGORY_ICON_CHOICES) {
      expect(typeof GROCERY_ICONS[choice]).toBe('function');
    }
    expect(typeof GROCERY_ICONS.Potato).toBe('function');
    expect(typeof GROCERY_ICONS.Onion).toBe('function');
    expect(typeof GROCERY_ICONS.Lemon).toBe('function');
  });
});
