import { GROCERY_ICONS, ShoppingBasketIcon } from './GroceryIcons.jsx';

export function CategoryIcon({ name, ...props }) {
  const Icon = GROCERY_ICONS[name] || ShoppingBasketIcon;
  return <Icon aria-hidden="true" {...props} />;
}
