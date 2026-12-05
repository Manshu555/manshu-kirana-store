import { memo, useState } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Heart, PackageX, Plus } from 'lucide-react';
import { ProductImage } from './ProductImage.jsx';
import { QuantityStepper } from '../ui/QuantityStepper.jsx';
import { addItem, decrementItem, incrementItem, MAX_PER_ITEM, selectQtyByVariant } from '../../features/cart/cartSlice.js';
import { toggleWishlist } from '../../features/wishlist/wishlistSlice.js';
import { useLocalized } from '../../i18n/localized.js';
import { useVariantLabel } from '../../i18n/variantLabel.js';
import { cn, formatPrice } from '../../utils/format.js';

function ProductCardBase({ product, className }) {
  const dispatch = useDispatch();
  const { t } = useTranslation('product');
  const l = useLocalized();
  const vl = useVariantLabel();
  const [variantId, setVariantId] = useState(product.defaultVariantId);
  const variant = product.variants.find((v) => v.id === variantId) || product.variants[0];
  const qty = useSelector(selectQtyByVariant(variant?.id));
  const wished = useSelector((s) => s.wishlist.ids.includes(product.id));
  if (!variant) return null;

  const name = l(product);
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
            alt=""
            label={name}
            tint={product.category?.color}
            className={cn('aspect-square w-full rounded-xl', out && 'grayscale-[60%]')}
            imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
          />
        </Link>
        {variant.discountPct > 0 && (
          <span className="absolute left-2 top-2 rounded-md bg-saffron-500 px-1.5 py-0.5 text-xs font-bold text-ink-900 shadow-sm">
            {t('off', { pct: variant.discountPct })}
          </span>
        )}
        <button
          type="button"
          onClick={() => dispatch(toggleWishlist(product.id))}
          aria-pressed={wished}
          aria-label={wished ? t('wishRemove', { name }) : t('wishAdd', { name })}
          className={cn(
            'absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full transition',
            wished ? 'text-red-600' : 'text-ink-500 hover:text-red-600',
          )}
        >
          <span className="grid h-8 w-8 place-items-center rounded-full bg-white/90 shadow-sm backdrop-blur">
            <Heart className="h-4 w-4" fill={wished ? 'currentColor' : 'none'} />
          </span>
        </button>
        {out && (
          <span className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1 rounded-md bg-ink-900/80 py-1 text-center text-xs font-semibold text-white">
            <PackageX className="h-3.5 w-3.5" aria-hidden="true" /> {t('outOfStock')}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex flex-1 flex-col">
        <p className="truncate text-xs font-semibold uppercase tracking-wide text-ink-500">{product.brand}</p>
        <h3 className="mt-0.5 line-clamp-2 min-h-[2.6em] text-[15px] font-semibold leading-snug text-ink-900">
          <Link to={href} className="hover:text-brand-700">
            {name}
          </Link>
        </h3>

        <div className="mt-2">
          {product.variants.length > 1 ? (
            <label className="relative block">
              <span className="sr-only">{t('choosePack', { name })}</span>
              <select
                value={variant.id}
                onChange={(e) => setVariantId(e.target.value)}
                className="h-11 w-full appearance-none truncate rounded-lg border border-ink-300 bg-white pl-2.5 pr-8 text-sm font-medium text-ink-900 hover:border-ink-400 focus:border-brand-600 focus:outline-none"
              >
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {t(v.stockStatus === 'out_of_stock' ? 'packOptionOut' : 'packOption', { label: vl(v.label), price: formatPrice(v.price) })}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-3.5 h-4 w-4 text-ink-500" aria-hidden="true" />
            </label>
          ) : (
            <p className="flex h-11 items-center rounded-lg bg-ink-100/60 px-2.5 text-sm font-medium text-ink-700">{vl(variant.label)}</p>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2">
          <p className="text-lg font-bold leading-none text-ink-900 tabular">{formatPrice(variant.price)}</p>
          {variant.mrp > variant.price && (
            <p className="text-sm text-ink-500 tabular">
              {t('mrp')} <span className="line-through">{formatPrice(variant.mrp)}</span>
            </p>
          )}
        </div>
        {low && <p className="mt-1 text-sm font-semibold text-saffron-700">{t('onlyLeft', { qty: variant.stock })}</p>}

        <div className="mt-auto pt-2.5">
          {qty > 0 ? (
            <QuantityStepper
              qty={qty}
              max={Math.min(variant.stock, MAX_PER_ITEM)}
              label={name}
              onIncrement={() => dispatch(incrementItem(variant.id))}
              onDecrement={() => dispatch(decrementItem(variant.id))}
            />
          ) : (
            <button
              type="button"
              disabled={out}
              onClick={() => dispatch(addItem({ product, variant }))}
              className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl border-2 border-brand-700 bg-white text-[15px] font-bold text-brand-700 transition hover:bg-brand-700 hover:text-white disabled:border-ink-200 disabled:bg-ink-100 disabled:text-ink-500"
              aria-label={out ? `${t('soldOut')}: ${name}` : t('addAria', { name, label: vl(variant.label) })}
            >
              {out ? t('soldOut') : (<><Plus className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" /> {t('add')}</>)}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardBase);
