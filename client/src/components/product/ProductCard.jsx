import { memo, useState } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { ChevronDown, Heart, Plus } from 'lucide-react';
import { ProductImage } from './ProductImage.jsx';
import { QuantityStepper } from '../ui/QuantityStepper.jsx';
import { addItem, decrementItem, incrementItem, selectQtyByVariant } from '../../features/cart/cartSlice.js';
import { toggleWishlist } from '../../features/wishlist/wishlistSlice.js';
import { cn, formatPrice } from '../../utils/format.js';

function ProductCardBase({ product, className }) {
  const dispatch = useDispatch();
  const [variantId, setVariantId] = useState(product.defaultVariantId);
  const variant = product.variants.find((v) => v.id === variantId) || product.variants[0];
  const qty = useSelector(selectQtyByVariant(variant?.id));
  const wished = useSelector((s) => s.wishlist.ids.includes(product.id));
  if (!variant) return null;

  const out = variant.stockStatus === 'out_of_stock';
  const low = variant.stockStatus === 'low_stock';
  const href = `/product/${product.slug}`;

  return (
    <article
      className={cn(
        'group relative flex flex-col rounded-[var(--radius-card)] border border-ink-100 bg-white p-2.5 shadow-[var(--shadow-card)] transition-[box-shadow,transform,border-color] duration-200 sm:p-3',
        'hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-[var(--shadow-lift)]',
        className,
      )}
    >
      <div className="relative">
        <Link to={href} tabIndex={-1} aria-hidden="true">
          <ProductImage
            src={product.image}
            alt={product.name}
            tint={product.category?.color}
            className={cn('aspect-square w-full rounded-xl', out && 'opacity-60 grayscale-[40%]')}
            imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
          />
        </Link>
        {variant.discountPct > 0 && (
          <span className="absolute left-2 top-2 rounded-md bg-saffron-500 px-1.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
            {variant.discountPct}% OFF
          </span>
        )}
        <button
          type="button"
          onClick={() => dispatch(toggleWishlist(product.id))}
          aria-pressed={wished}
          aria-label={wished ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          className={cn(
            'absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/90 shadow-sm backdrop-blur transition',
            wished ? 'text-red-500' : 'text-ink-400 hover:text-red-500',
          )}
        >
          <Heart className="h-4 w-4" fill={wished ? 'currentColor' : 'none'} />
        </button>
        {out && (
          <span className="absolute inset-x-2 bottom-2 rounded-md bg-ink-900/75 py-1 text-center text-xs font-semibold text-white">
            Out of stock
          </span>
        )}
      </div>

      <div className="mt-2.5 flex flex-1 flex-col">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink-400">{product.brand}</p>
        <h3 className="mt-0.5 line-clamp-2 min-h-[2.5rem] text-[13.5px] font-semibold leading-5 text-ink-900 sm:text-sm">
          <Link to={href} className="hover:text-brand-700">
            {product.name}
          </Link>
        </h3>

        <div className="mt-2">
          {product.variants.length > 1 ? (
            <label className="relative block">
              <span className="sr-only">Choose pack size for {product.name}</span>
              <select
                value={variant.id}
                onChange={(e) => setVariantId(e.target.value)}
                className="h-8 w-full appearance-none truncate rounded-lg border border-ink-200 bg-white pl-2.5 pr-7 text-xs font-medium text-ink-700 hover:border-ink-300 focus:border-brand-500 focus:outline-none"
              >
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {formatPrice(v.price)}
                    {v.stockStatus === 'out_of_stock' ? ' (out of stock)' : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-ink-400" aria-hidden="true" />
            </label>
          ) : (
            <p className="flex h-8 items-center rounded-lg bg-ink-100/60 px-2.5 text-xs font-medium text-ink-700">{variant.label}</p>
          )}
        </div>

        <div className="mt-2.5 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[15px] font-bold leading-none text-ink-900 tabular">{formatPrice(variant.price)}</p>
            {variant.mrp > variant.price && (
              <p className="mt-1 text-xs text-ink-400 tabular">
                MRP <span className="line-through">{formatPrice(variant.mrp)}</span>
              </p>
            )}
            {low && <p className="mt-1 text-[11px] font-semibold text-saffron-700">Only {variant.stock} left</p>}
          </div>

          <div className="w-[88px] shrink-0">
            {qty > 0 ? (
              <QuantityStepper
                size="sm"
                qty={qty}
                max={Math.min(variant.stock, 20)}
                label={product.name}
                onIncrement={() => dispatch(incrementItem(variant.id))}
                onDecrement={() => dispatch(decrementItem(variant.id))}
              />
            ) : (
              <button
                type="button"
                disabled={out}
                onClick={() => dispatch(addItem({ product, variant }))}
                className="flex h-8 w-full items-center justify-center gap-1 rounded-xl border border-brand-600 bg-white text-sm font-bold text-brand-700 transition hover:bg-brand-600 hover:text-white disabled:border-ink-200 disabled:bg-ink-100 disabled:text-ink-400"
                aria-label={out ? `${product.name} is out of stock` : `Add ${product.name} ${variant.label} to cart`}
              >
                {out ? 'Sold out' : (<><Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" /> Add</>)}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardBase);
