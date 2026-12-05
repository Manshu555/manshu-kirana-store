import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { BadgeCheck, CircleCheck, Clock, Heart, MapPin, PackageX, Plus, ShieldCheck, Star, Store, Truck } from 'lucide-react';
import { isSafeInt } from '@mks/shared/limits';
import { lineMrp, linePrice } from '@mks/shared/pricing';
import { validateLooseQty } from '@mks/shared/looseRules';
import { get, post } from '../../api/client.js';
import { ProductImage } from '../../components/product/ProductImage.jsx';
import { ProductRail } from '../../components/product/ProductRail.jsx';
import { LooseQuantityPicker } from '../../components/product/LooseQuantityPicker.jsx';
import { QuantityStepper } from '../../components/ui/QuantityStepper.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { MAX_PER_ITEM, selectQtyByVariant, syncAddItem, syncDecrementItem, syncIncrementItem, syncSetLooseQty } from '../cart/cartSlice.js';
import { syncToggleWishlist } from '../wishlist/wishlistSlice.js';
import { cn, formatPrice } from '../../utils/format.js';
import { Trans, useTranslation } from 'react-i18next';
import { useLocalized } from '../../i18n/localized.js';
import { useVariantLabel } from '../../i18n/variantLabel.js';
import { useQuantityLabel, formatWindow } from '../../i18n/formatters.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useLiveStock } from '../../realtime/useLiveStock.js';
import { withLiveStock } from '../../realtime/stockFeed.js';
import { SpeakButton } from '../../accessibility/SpeakButton.jsx';

function Gallery({ images, alts, name, tint, icon }) {
  const { t, i18n } = useTranslation('product');
  const [active, setActive] = useState(0);
  const src = images[active] || images[0];
  return (
    <div>
      <ProductImage
        src={src}
        alt={(i18n.language === 'hi' ? alts?.[active]?.hi : alts?.[active]?.en) || name}
        label={name}
        tint={tint}
        icon={icon}
        className="aspect-square w-full rounded-3xl"
        imgClassName="p-8 sm:p-12"
      />
      {images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {images.map((img, i) => (
            <button
              key={img}
              type="button"
              onClick={() => setActive(i)}
              aria-label={t('showImage', { n: i + 1 })}
              aria-current={i === active}
              className={cn('h-16 w-16 overflow-hidden rounded-xl ring-2 transition', i === active ? 'ring-brand-700' : 'ring-transparent hover:ring-ink-300')}
            >
              <ProductImage src={img} alt="" tint={tint} icon={icon} size="sm" className="h-full w-full" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StockLine({ variant }) {
  const { t } = useTranslation('product');
  const ql = useQuantityLabel();
  if (variant.stockStatus === 'out_of_stock')
    return (
      <p className="flex items-center gap-1.5 text-base font-semibold text-red-700">
        <PackageX className="h-5 w-5" aria-hidden="true" /> {t('outOfStock')}
      </p>
    );
  if (variant.stockStatus === 'low_stock') {
    const qtyLabel = variant.kind === 'loose' && variant.loose ? ql(variant.stock, variant.loose.baseUnit) : variant.stock;
    return <p className="text-base font-semibold text-saffron-700">{t('hurry', { qty: qtyLabel })}</p>;
  }
  return (
    <p className="flex items-center gap-1.5 text-base font-semibold text-brand-700">
      <CircleCheck className="h-5 w-5" aria-hidden="true" /> {t('inStock')}
    </p>
  );
}

function DeliveryBox() {
  const { t, i18n } = useTranslation('product');
  const location = useSelector((s) => s.store.location);
  const s = useSelector((st) => st.store.settings);
  if (!s) return null;
  const b = <span className="font-semibold" />;
  return (
    <div className="rounded-2xl border border-ink-200 bg-white p-4 text-base">
      <p className="flex items-start gap-2.5">
        <MapPin className="mt-1 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
        {location ? (
          location.deliverable ? (
            <span><Trans t={t} i18nKey="delivery.deliversTo" values={{ place: location.area || location.pincode }} components={{ b }} /></span>
          ) : (
            <span><Trans t={t} i18nKey={s.pickupEnabled ? 'delivery.notServedPickup' : 'delivery.notServed'} values={{ pincode: location.pincode }} components={{ b }} /></span>
          )
        ) : (
          <span className="text-ink-700">{t('delivery.selectPincode')}</span>
        )}
      </p>
      {s.deliveryWindows?.length > 0 && (
        <p className="mt-2.5 flex items-start gap-2.5">
          <Clock className="mt-1 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
          <span>{t('delivery.slots', { slots: s.deliveryWindows.map((w) => formatWindow(w, i18n.language)).join(', ') })}</span>
        </p>
      )}
      <p className="mt-2.5 flex items-start gap-2.5">
        <Truck className="mt-1 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
        <span>{t('delivery.free', { amount: formatPrice(s.freeDeliveryAbove), fee: formatPrice(s.deliveryFee) })}</span>
      </p>
      {s.pickupEnabled && (
        <p className="mt-2.5 flex items-start gap-2.5">
          <Store className="mt-1 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
          <span>{t('delivery.pickup')}</span>
        </p>
      )}
    </div>
  );
}

function Reviews({ slug, productId }) {
  const { t, i18n } = useTranslation('product');
  const errorText = useErrorText();
  const user = useSelector((s) => s.auth.user);
  const [state, setState] = useState({ status: 'loading', data: null });
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [formSuccess, setFormSuccess] = useState(false);

  const loadReviews = () => {
    get(`/products/${slug}/reviews`)
      .then((data) => setState({ status: 'succeeded', data }))
      .catch(() => setState({ status: 'failed', data: null }));
  };

  useEffect(() => {
    loadReviews();
  }, [slug]);

  const submitReview = async (e) => {
    e.preventDefault();
    setFormErr('');
    setFormSuccess(false);
    setSubmitting(true);
    try {
      await post(`/products/${productId}/reviews`, {
        rating: Number(rating),
        title: title.trim(),
        comment: comment.trim(),
      });
      setFormSuccess(true);
      setFormOpen(false);
      setTitle('');
      setComment('');
      loadReviews();
    } catch (err) {
      setFormErr(errorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (state.status === 'loading') return <Skeleton className="h-24 w-full" />;
  if (state.status === 'failed') return <p className="text-base text-ink-700">{t('reviewsError')}</p>;
  const { items, summary } = state.data;
  return (
    <div className="space-y-4">
      {user && (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen((v) => !v)}>
            {t('writeReview')}
          </Button>
          {formSuccess && <p className="mt-2 text-sm font-semibold text-brand-700">{t('reviewSubmitted')}</p>}
          {formOpen && (
            <form onSubmit={submitReview} className="mt-3 space-y-3 rounded-2xl border border-ink-200 bg-surface p-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-ink-700">{t('reviewRating')}</span>
                <select
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} ★
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="text"
                placeholder={t('reviewTitle')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
              />
              <textarea
                rows={2}
                placeholder={t('reviewComment')}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={1000}
                className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm"
              />
              {formErr && (
                <p role="alert" className="text-sm font-semibold text-red-700">
                  {formErr}
                </p>
              )}
              <Button type="submit" size="sm" loading={submitting}>
                {t('reviewSubmit')}
              </Button>
            </form>
          )}
        </div>
      )}
      {!summary.count ? (
        <p className="rounded-2xl bg-ink-100/60 px-4 py-5 text-base text-ink-700">{t('noReviews')}</p>
      ) : (
        <div>
          <p className="flex items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2 py-0.5 font-bold text-white">
              {summary.average} <Star className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
            </span>
            <span className="text-ink-700">{t('verifiedCount', { count: summary.count })}</span>
          </p>
          <ul className="mt-4 space-y-4">
            {items.map((r) => (
              <li key={r.id} className="border-t border-ink-100 pt-4">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="inline-flex items-center gap-0.5 rounded bg-brand-50 px-1.5 text-brand-800">
                    {r.rating} <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                  </span>
                  {r.title}
                </p>
                {r.comment && <p className="mt-1 text-sm text-ink-700">{r.comment}</p>}
                <p className="mt-1 flex flex-wrap items-center gap-1 text-sm text-ink-500">
                  {r.authorName} · {new Date(r.createdAt).toLocaleDateString(i18n.language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN')}
                  {r.verifiedPurchase && (
                    <span className="inline-flex items-center gap-0.5 text-brand-700">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> {t('verifiedPurchase')}
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="container-page py-6">
      <Skeleton className="h-4 w-60" />
      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <Skeleton className="aspect-square w-full rounded-3xl" />
        <div className="space-y-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-4/5" />
          <div className="flex gap-2">
            <Skeleton className="h-16 w-28" />
            <Skeleton className="h-16 w-28" />
          </div>
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}

export default function ProductDetailPage() {
  const { t, i18n } = useTranslation('product');
  const l = useLocalized();
  const variantLabel = useVariantLabel();
  const ql = useQuantityLabel();
  const errorText = useErrorText();
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const dispatch = useDispatch();
  const [state, setState] = useState({ status: 'loading', data: null, error: null, notFound: false });
  const [reload, setReload] = useState(0);
  const [serverQuote, setServerQuote] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: null, notFound: false }));
    get(`/products/${slug}`, { signal: ctrl.signal })
      .then((data) => setState({ status: 'succeeded', data, error: null, notFound: false }))
      .catch((e) => {
        if (e.message === 'canceled') return;
        setState({ status: 'failed', data: null, error: e, notFound: e.status === 404 || e.status === 400 });
      });
    return () => ctrl.abort();
  }, [slug, reload]);

  const fetchedProduct = state.data?.product;
  // Stock changes from other shoppers / the admin arrive live (socket, or polling while offline).
  const liveStock = useLiveStock(fetchedProduct?.id, state.data);
  const product = useMemo(() => withLiveStock(fetchedProduct, liveStock), [fetchedProduct, liveStock]);
  const requested = params.get('v');
  const variant =
    product?.variants.find((v) => v.id === requested) ||
    product?.variants.find((v) => v.id === product.defaultVariantId) ||
    product?.variants[0];

  const qty = useSelector(selectQtyByVariant(variant?.id));
  const wished = useSelector((s) => (product ? s.wishlist.ids.includes(product.id) : false));

  const isLoose = (variant?.kind || 'packaged') === 'loose' && Boolean(variant?.loose);
  const defaultLooseQty = isLoose
    ? (variant.loose.presetQtys?.find((q) => q <= variant.stock) ?? variant.loose.minQty)
    : 1;
  const [looseQty, setLooseQty] = useState(qty > 0 && isLoose ? qty : defaultLooseQty);

  useEffect(() => {
    if (isLoose) {
      setLooseQty(qty > 0 ? qty : defaultLooseQty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant?.id, qty]);

  useEffect(() => {
    if (!product) return;
    const suffix = variant
      ? isLoose
        ? ` ${t('perUnit', { price: formatPrice(variant.price), unit: t(`units:${variant.loose.displayUnit}`) })}`
        : ` ${variantLabel(variant.label)}`
      : '';
    document.title = t('common:pageTitle', { title: `${l(product)}${suffix}` });
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', (l(product, 'description') || '').slice(0, 155));
  }, [product, variant, i18n.language]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state.status === 'loading' && !product) return <PageSkeleton />;
  if (state.status === 'failed') {
    return (
      <div className="container-page py-10">
        {state.notFound ? (
          <EmptyState
            icon={PackageX}
            title={t('notFoundTitle')}
            message={t('notFoundText')}
            action={<Button as={Link} to="/products">{t('common:browseAllProducts')}</Button>}
          />
        ) : (
          <ErrorState message={errorText(state.error)} onRetry={() => setReload((n) => n + 1)} />
        )}
      </div>
    );
  }
  if (!product || !variant) return null;

  const out = variant.stockStatus === 'out_of_stock';
  const max = isLoose ? Math.min(variant.stock, variant.loose.maxQty) : Math.min(variant.stock, MAX_PER_ITEM);
  const looseValid =
    isLoose && isSafeInt(looseQty) && validateLooseQty(variant.loose, looseQty) === null && looseQty <= variant.stock;

  const displayPrice = isLoose
    ? serverQuote?.qty === looseQty
      ? serverQuote.lineTotal
      : looseValid
        ? linePrice(variant, looseQty)
        : variant.price
    : variant.price;
  const displayMrp = isLoose
    ? serverQuote?.qty === looseQty
      ? (serverQuote.lineMrp ?? displayPrice)
      : looseValid
        ? (lineMrp(variant, looseQty) ?? displayPrice)
        : variant.mrp
    : variant.mrp;

  const rateText = isLoose
    ? t('perUnit', { price: formatPrice(variant.price), unit: t(`units:${variant.loose.displayUnit}`) })
    : '';
  const selectedLabel = isLoose ? ql(looseQty, variant.loose.baseUnit) : variantLabel(variant.label);

  const selectVariant = (id) => {
    const next = new URLSearchParams(params);
    next.set('v', id);
    setParams(next, { replace: true });
  };
  const add = () => dispatch(syncAddItem({ product, variant, qty: isLoose ? looseQty : undefined }));
  const updateLoose = () => dispatch(syncSetLooseQty({ variantId: variant.id, qty: looseQty }));

  const buyControls = (big) => {
    if (isLoose) {
      if (qty > 0 && qty === looseQty) {
        return (
          <QuantityStepper
            qty={qty}
            display={ql(qty, variant.loose.baseUnit)}
            max={max}
            label={l(product)}
            className={big ? 'h-12 min-w-44 text-base' : 'min-w-36'}
            onIncrement={() => dispatch(syncIncrementItem(variant.id))}
            onDecrement={() => dispatch(syncDecrementItem(variant.id))}
          />
        );
      }
      return (
        <Button
          size="lg"
          onClick={qty > 0 ? updateLoose : add}
          disabled={out || !looseValid}
          className={big ? 'min-w-44' : 'min-w-36'}
        >
          {out ? (
            t('outOfStock')
          ) : qty > 0 ? (
            t('updateCart')
          ) : (
            <>
              <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" /> {t('addToCart')}
            </>
          )}
        </Button>
      );
    }

    return qty > 0 ? (
      <QuantityStepper
        qty={qty}
        max={max}
        label={l(product)}
        className={big ? 'h-12 w-40 text-base' : 'w-32'}
        onIncrement={() => dispatch(syncIncrementItem(variant.id))}
        onDecrement={() => dispatch(syncDecrementItem(variant.id))}
      />
    ) : (
      <Button size="lg" onClick={add} disabled={out} className={big ? 'min-w-40' : 'min-w-32'}>
        {out ? t('outOfStock') : (<><Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" /> {t('addToCart')}</>)}
      </Button>
    );
  };

  return (
    <div className="pb-24 md:pb-0">
      <div className="container-page py-5 sm:py-6">
        <nav aria-label={t('breadcrumb')} className="truncate text-sm text-ink-600">
          <Link to="/" className="inline-block py-2 hover:text-brand-700">{t('common:home')}</Link>
          <span className="mx-1.5">/</span>
          {product.category && (
            <>
              <Link to={`/category/${product.category.slug}`} className="inline-block py-2 hover:text-brand-700">{l(product.category)}</Link>
              <span className="mx-1.5">/</span>
            </>
          )}
          <span className="text-ink-800">{l(product)}</span>
        </nav>

        <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-10">
          <div className="md:sticky md:top-[150px] md:self-start">
            <div className="relative">
              <Gallery images={product.images} alts={product.imageAlts} name={l(product)} tint={product.category?.color} icon={product.category?.icon} />
              {variant.discountPct > 0 && (
                <span className="absolute left-4 top-4 rounded-lg bg-saffron-400 px-2 py-1 text-sm font-bold text-ink-900 shadow-sm">
                  {t('off', { pct: variant.discountPct })}
                </span>
              )}
            </div>
          </div>

          <div>
            {product.brand && (
              <Link to={`/products?brand=${encodeURIComponent(product.brand)}`} className="inline-block py-1 text-sm font-semibold uppercase tracking-wide text-brand-700 hover:underline">
                {product.brand}
              </Link>
            )}
            <div className="mt-1 flex items-start justify-between gap-3">
              <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{l(product)}</h1>
              <SpeakButton text={`${l(product)}, ${selectedLabel}, ${formatPrice(displayPrice)}`} />
            </div>
            {isLoose && (
              <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1 text-base font-bold text-brand-800">
                <span>{t('looseTag')}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular">{rateText}</span>
              </p>
            )}
            {product.rating && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-sm">
                <span className="inline-flex items-center gap-0.5 rounded bg-brand-700 px-1.5 py-0.5 text-sm font-bold text-white">
                  {product.rating.avg} <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                </span>
                <span className="text-ink-700">{t('reviewsCount', { count: product.rating.count })}</span>
              </p>
            )}

            {(product.variants.length > 1 || !isLoose) && (
              <div className="mt-5">
                <p className="text-base font-semibold text-ink-800">{t('packSize')}</p>
                <div role="radiogroup" aria-label={t('packSize')} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {product.variants.map((v) => {
                    const selected = v.id === variant.id;
                    const sold = v.stockStatus === 'out_of_stock';
                    const vTitle = v.kind === 'loose' ? t('looseTag') : variantLabel(v.label);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => selectVariant(v.id)}
                        className={cn(
                          'relative min-h-16 rounded-xl border-2 px-3 py-2.5 text-left transition',
                          selected ? 'border-brand-700 bg-brand-50' : 'border-ink-300 bg-white hover:border-ink-400',
                          sold && 'opacity-60',
                        )}
                      >
                        <span className="block pr-9 text-base font-bold text-ink-900">{vTitle}</span>
                        <span className="mt-0.5 block text-sm tabular">
                          <span className="font-semibold">
                            {v.kind === 'loose'
                              ? t('perUnit', { price: formatPrice(v.price), unit: t(`units:${v.loose.displayUnit}`) })
                              : formatPrice(v.price)}
                          </span>
                          {v.mrp > v.price && <span className="ml-1.5 text-sm text-ink-500 line-through">{formatPrice(v.mrp)}</span>}
                        </span>
                        {v.kind !== 'loose' && v.unitPrice && (
                          <span className="block text-xs text-ink-600">
                            {t('perUnit', { price: formatPrice(v.unitPrice.value), unit: t(`units:${v.unitPrice.per}`, { defaultValue: v.unitPrice.per }) })}
                          </span>
                        )}
                        {sold && <span className="block text-xs font-semibold text-red-700">{t('soldOut')}</span>}
                        {v.discountPct > 0 && !sold && (
                          <span className="absolute right-2 top-2 rounded bg-saffron-100 px-1.5 text-xs font-bold text-ink-900">{v.discountPct}%</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {isLoose && (
              <div className="mt-5">
                <LooseQuantityPicker
                  variant={variant}
                  value={looseQty}
                  onChange={setLooseQty}
                  verifyServer
                  onQuote={setServerQuote}
                />
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-end gap-3" aria-live="polite">
              <p data-testid="pdp-price" className="text-3xl font-extrabold tabular">{formatPrice(displayPrice)}</p>
              {isLoose && isSafeInt(looseQty) && looseQty > 0 && (
                <p className="pb-1 text-base font-bold text-brand-800">{ql(looseQty, variant.loose.baseUnit)}</p>
              )}
              {displayMrp > displayPrice && (
                <>
                  <p className="pb-1 text-base text-ink-500 tabular">
                    {t('mrp')} <span className="line-through">{formatPrice(displayMrp)}</span>
                  </p>
                  <p className="pb-1 text-base font-bold text-brand-700">{t('save', { amount: formatPrice(displayMrp - displayPrice) })}</p>
                </>
              )}
            </div>
            <p className="mt-0.5 text-sm text-ink-500">{t('common:inclusiveTaxes')}</p>
            <div className="mt-3">
              <StockLine variant={variant} />
            </div>

            <div className="mt-5 hidden items-center gap-3 md:flex">
              {buyControls(true)}
              <Button
                variant="secondary"
                size="lg"
                onClick={() => dispatch(syncToggleWishlist(product))}
                aria-pressed={wished}
                className={wished ? 'text-red-700' : undefined}
              >
                <Heart className="h-5 w-5" fill={wished ? 'currentColor' : 'none'} aria-hidden="true" />
                {wished ? t('savedItem') : t('saveItem')}
              </Button>
            </div>
            {qty >= max && max > 0 && <p className="mt-2 text-sm text-ink-600">{t('maxReached')}</p>}

            <div className="mt-6">
              <DeliveryBox />
            </div>

            <section className="mt-8">
              <h2 className="text-lg font-bold">{t('about')}</h2>
              <p className="mt-2 whitespace-pre-line text-base leading-7 text-ink-700">{l(product, 'description')}</p>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-2xl border border-ink-200 bg-white p-4 text-base">
                {product.brand && (<><dt className="text-ink-600">{t('details.brand')}</dt><dd className="font-medium">{product.brand}</dd></>)}
                {product.category && (<><dt className="text-ink-600">{t('details.category')}</dt><dd className="font-medium">{l(product.category)}</dd></>)}
                <dt className="text-ink-600">{isLoose ? t('rateLabel') : t('details.packSize')}</dt>
                <dd className="font-medium">{isLoose ? rateText : variantLabel(variant.label)}</dd>
                {!isLoose && variant.unitPrice && (
                  <>
                    <dt className="text-ink-600">{t('details.pricePer', { unit: t(`units:${variant.unitPrice.per}`, { defaultValue: variant.unitPrice.per }) })}</dt>
                    <dd className="font-medium tabular">{formatPrice(variant.unitPrice.value)}</dd>
                  </>
                )}
                <dt className="text-ink-600">{t('details.itemCode')}</dt>
                <dd className="font-mono text-xs leading-5">{variant.sku}</dd>
              </dl>
              <p className="mt-3 flex items-start gap-2 text-sm text-ink-600">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                {t('imageNote')}
              </p>
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-bold">{t('reviews')}</h2>
              <div className="mt-3">
                <Reviews slug={product.slug} productId={product.id} />
              </div>
            </section>
          </div>
        </div>

        {state.data.related.length > 0 && (
          <div className="mt-8">
            <ProductRail title={product.category ? t('moreIn', { category: l(product.category) }) : t('moreInFallback')} products={state.data.related} viewAllHref={product.category ? `/category/${product.category.slug}` : undefined} />
          </div>
        )}
        {state.data.moreFromBrand.length > 0 && (
          <ProductRail title={t('moreFrom', { brand: product.brand })} products={state.data.moreFromBrand} viewAllHref={`/products?brand=${encodeURIComponent(product.brand)}`} />
        )}
      </div>

      {/* Mobile sticky buy bar (sits above the bottom navigation) */}
      <div role="region" aria-label={t('buyBar', { name: l(product) })} className="fixed inset-x-0 bottom-[57px] z-30 border-t border-ink-100 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm text-ink-600">{selectedLabel}</p>
            <p className="text-lg font-extrabold leading-tight tabular">
              {formatPrice(displayPrice)}
              {displayMrp > displayPrice && <span className="ml-1.5 text-sm font-normal text-ink-500 line-through">{formatPrice(displayMrp)}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch(syncToggleWishlist(product))}
              aria-pressed={wished}
              aria-label={wished ? t('wishRemoveShort') : t('wishAddShort')}
              className={cn('grid h-12 w-12 place-items-center rounded-xl border border-ink-300', wished ? 'text-red-700' : 'text-ink-600')}
            >
              <Heart className="h-5 w-5" fill={wished ? 'currentColor' : 'none'} />
            </button>
            {buyControls(false)}
          </div>
        </div>
      </div>
    </div>
  );
}
