import { Apple, Baby, Cookie, CupSoda, Droplet, Milk, ShoppingBasket, Snowflake, Sparkles, SprayCan, Wheat } from 'lucide-react';

const ICONS = { Apple, Baby, Cookie, CupSoda, Droplet, Milk, ShoppingBasket, Snowflake, Sparkles, SprayCan, Wheat };

export function CategoryIcon({ name, ...props }) {
  const Icon = ICONS[name] || ShoppingBasket;
  return <Icon aria-hidden="true" {...props} />;
}
