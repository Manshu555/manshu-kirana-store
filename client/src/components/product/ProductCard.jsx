import { memo, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Heart, PackageX, Plus } from 'lucide-react';
import { isSafeInt } from '@mks/shared/limits';
import { lineMrp, linePrice } from '@mks/shared/pricing';
import { validateLooseQty } from '@mks/shared/looseRules';
import { ProductImage } from './ProductImage.jsx';
import { LooseQuantityPicker } from './LooseQuantityPicker.jsx';
import { QuantityStepper } from '../ui/QuantityStepper.jsx';
import { useVisualMode } from '../../context/VisualModeContext.jsx';
import {
  MAX_PER_ITEM,
  selectQtyByVariant,
  syncAddItem,
  syncDecrementItem,
  syncIncrementItem,
  syncSetLooseQty,
} from '../../features/cart/cartSlice.js';
import { syncToggleWishlist } from '../../features/wishlist/wishlistSlice.js';
import { useLocalized } from '../../i18n/localized.js';
import { useVariantLabel } from '../../i18n/variantLabel.js';
import { useQuantityLabel } from '../../i18n/formatters.js';
import { cn, formatPrice } from '../../utils/format.js';

function ProductCardBase({ product, className, allowPictureMode = false }) {
  const dispatch = useDispatch();
  const { t } = useTranslation('product');
  const l = useLocalized();
  const vl = useVariantLabel();
  const ql = useQuantityLabel();
  const { visualMode } = useVisualMode();
  const pictureMode = allowPictureMode && visualMode;

  const [variantId, setVariantId] = useState(product.defaultVariantId);
  const variant = product.variants.find((v) => v.id === variantId) || product.variants[0];
  const cartQty = useSelector(selectQtyByVariant(variant?.id));
  const wished = useSelector((s) => s.wishlist.ids.includes(product.id));

  const isLoose = (variant?.kind || 'packaged') === 'loose' && Boolean(variant?.loose);
  const defaultLooseQty = isLoose
    ? (variant.loose.presetQtys?.find((q) => q <= variant.stock) ?? variant.loose.minQty)
    : 1;
  const [selectedLooseQty, setSelectedLooseQty] = useState(cartQty > 0 && isLoose ? cartQty : defaultLooseQty);

  useEffect(() => {
    if (isLoose) {
      setSelectedLooseQty(cartQty > 0 ? cartQty : defaultLooseQty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant?.id, cartQty]);

  if (!variant) return null;

  const name = l(product);
  const out = variant.stockStatus === 'out_of_stock';
  const low = variant.stockStatus === 'low_stock';
  const href = `/product/${product.slug}`;

  const looseValid = isLoose && isSafeInt(selectedLooseQty) && validateLooseQty(variant.loose, selectedLooseQty) === null && selectedLooseQty <= variant.stock;
  const displayPrice = isLoose
    ? looseValid
      ? linePrice(variant, selectedLooseQty)
      : variant.price
    : variant.price;
  const displayMrp = isLoose
    ? looseValid
      ? (lineMrp(variant, selectedLooseQty) ?? displayPrice)
      : variant.mrp
    : variant.mrp;

  const rateText = isLoose
    ? t('perUnit', { price: formatPrice(variant.price), unit: t(`units:${variant.loose.displayUnit}`) })
    : '';
  const stockDisplay = isLoose ? ql(variant.stock, variant.loose.baseUnit) : variant.stock;

  const handleLooseChange = (q) => {
    setSelectedLooseQty(q);
  };

  return (
    <article
      data-testid="product-card"
      className={cn(
        'group relative flex flex-col rounded-[var(--radius-card)] border border-ink-100 bg-white p-2.5 shadow-[var(--shadow-card)] transition-[box-shadow,transform,border-color] duration-200 sm:p-3',
        'hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-[var(--shadow-lift)]',
        pictureMode && 'p-3.5 sm:p-4',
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
            icon={product.category?.icon}
            className={cn('aspect-square w-full rounded-xl', out && 'grayscale-[60%]')}
            imgClassName="transition-transform duration-300 group-hover:scale-[1.04]"
          />
        </Link>
        {!pictureMode && variant.discountPct > 0 && (
          <span className="absolute left-2 top-2 rounded-md bg-saffron-500 px-1.5 py-0.5 text-xs font-bold text-ink-900 shadow-sm">
            {t('off', { pct: variant.discountPct })}
          </span>
        )}
        {isLoose && (
          <span className="absolute bottom-2 left-2 rounded-md bg-brand-700/90 px-2 py-0.5 text-xs font-bold text-white shadow-sm">
            {rateText}
          </span>
        )}
        <button
          type="button"
          onClick={() => dispatch(syncToggleWishlist(product))}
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
        {!pictureMode && product.brand && (
          <p className="truncate text-xs font-semibold uppercase tracking-wide text-ink-500">{product.brand}</p>
        )}
        <h3
          className={cn(
            'mt-0.5 line-clamp-2 font-semibold leading-snug text-ink-900',
            pictureMode ? 'text-lg font-bold' : 'min-h-[2.6em] text-[15px]',
          )}
        >
          <Link to={href} className="hover:text-brand-700">
            {name}
          </Link>
        </h3>

        {!pictureMode && (
          <div className="mt-2">
            {product.variants.length > 1 && (
              <label className="relative mb-2 block">
                <span className="sr-only">{t('choosePack', { name })}</span>
                <select
                  value={variant.id}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="h-11 w-full appearance-none truncate rounded-lg border border-ink-300 bg-white pl-2.5 pr-8 text-sm font-medium text-ink-900 hover:border-ink-400 focus:border-brand-600 focus:outline-none"
                >
                  {product.variants.map((v) => {
                    const vLabel = v.kind === 'loose' ? `${t('looseTag')} (${t(`units:${v.loose.displayUnit}`)})` : vl(v.label);
                    return (
                      <option key={v.id} value={v.id}>
                        {t(v.stockStatus === 'out_of_stock' ? 'packOptionOut' : 'packOption', { label: vLabel, price: formatPrice(v.price) })}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-3.5 h-4 w-4 text-ink-500" aria-hidden="true" />
              </label>
            )}

            {isLoose ? (
              <LooseQuantityPicker
                variant={variant}
                value={selectedLooseQty}
                onChange={handleLooseChange}
                compact
              />
            ) : (
              product.variants.length === 1 && (
                <p className="flex h-11 items-center rounded-lg bg-ink-100/60 px-2.5 text-sm font-medium text-ink-700">{vl(variant.label)}</p>
              )
            )}
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2">
          <p className={cn('font-bold leading-none text-ink-900 tabular', pictureMode ? 'text-xl' : 'text-lg')}>
            {formatPrice(displayPrice)}
          </p>
          {isLoose && (
            <span className="text-xs font-semibold text-ink-600">
              {ql(selectedLooseQty, variant.loose.baseUnit)}
            </span>
          )}
          {!pictureMode && displayMrp > displayPrice && (
            <p className="text-sm text-ink-500 tabular">
              {t('mrp')} <span className="line-through">{formatPrice(displayMrp)}</span>
            </p>
          )}
        </div>
        {low && !pictureMode && <p className="mt-1 text-sm font-semibold text-saffron-700">{t('onlyLeft', { qty: stockDisplay })}</p>}

        <div className="mt-auto pt-2.5">
          {isLoose ? (
            cartQty > 0 && cartQty === selectedLooseQty ? (
              <QuantityStepper
                qty={cartQty}
                display={ql(cartQty, variant.loose.baseUnit)}
                max={Math.min(variant.stock, variant.loose.maxQty)}
                label={name}
                onIncrement={() => dispatch(syncIncrementItem(variant.id))}
                onDecrement={() => dispatch(syncDecrementItem(variant.id))}
              />
            ) : (
              <button
                type="button"
                disabled={out || !looseValid}
                onClick={() =>
                  cartQty > 0
                    ? dispatch(syncSetLooseQty({ variantId: variant.id, qty: selectedLooseQty }))
                    : dispatch(syncAddItem({ product, variant, qty: selectedLooseQty }))
                }
                className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl border-2 border-brand-700 bg-white px-2 text-[15px] font-bold text-brand-700 transition hover:bg-brand-700 hover:text-white disabled:border-ink-200 disabled:bg-ink-100 disabled:text-ink-500"
                aria-label={
                  out
                    ? `${t('soldOut')}: ${name}`
                    : t('addAria', { name, label: ql(selectedLooseQty, variant.loose.baseUnit) })
                }
              >
                {out ? (
                  t('soldOut')
                ) : cartQty > 0 ? (
                  <span>{t('updateCart')}</span>
                ) : (
                  <>
                    <Plus className="h-5 w-5 shrink-0" strokeWidth={2.75} aria-hidden="true" /> {t('add')}
                  </>
                )}
              </button>
            )
          ) : cartQty > 0 ? (
            <QuantityStepper
              qty={cartQty}
              max={Math.min(variant.stock, MAX_PER_ITEM)}
              label={name}
              onIncrement={() => dispatch(syncIncrementItem(variant.id))}
              onDecrement={() => dispatch(syncDecrementItem(variant.id))}
            />
          ) : (
            <button
              type="button"
              disabled={out}
              onClick={() => dispatch(syncAddItem({ product, variant }))}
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
