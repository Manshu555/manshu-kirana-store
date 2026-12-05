import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { BadgeCheck, CircleCheck, Clock, Heart, MapPin, PackageX, Plus, ShieldCheck, Star, Store, Truck } from 'lucide-react';
import { get } from '../../api/client.js';
import { ProductImage } from '../../components/product/ProductImage.jsx';
import { ProductRail } from '../../components/product/ProductRail.jsx';
import { QuantityStepper } from '../../components/ui/QuantityStepper.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { addItem, decrementItem, incrementItem, MAX_PER_ITEM, selectQtyByVariant } from '../cart/cartSlice.js';
import { toggleWishlist } from '../wishlist/wishlistSlice.js';
import { cn, formatPrice } from '../../utils/format.js';

function Gallery({ images, name, tint }) {
  const [active, setActive] = useState(0);
  const src = images[active] || images[0];
  return (
    <div>
      <ProductImage src={src} alt={name} tint={tint} className="aspect-square w-full rounded-3xl" imgClassName="p-8 sm:p-12" />
      {images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {images.map((img, i) => (
            <button
              key={img}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Show image ${i + 1}`}
              aria-current={i === active}
              className={cn('h-16 w-16 overflow-hidden rounded-xl ring-2 transition', i === active ? 'ring-brand-500' : 'ring-transparent hover:ring-ink-200')}
            >
              <ProductImage src={img} alt="" tint={tint} size="sm" className="h-full w-full" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StockLine({ variant }) {
  if (variant.stockStatus === 'out_of_stock')
    return (
      <p className="flex items-center gap-1.5 text-sm font-semibold text-red-600">
        <PackageX className="h-4 w-4" aria-hidden="true" /> Out of stock
      </p>
    );
  if (variant.stockStatus === 'low_stock')
    return <p className="text-sm font-semibold text-saffron-700">Hurry — only {variant.stock} left in stock</p>;
  return (
    <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-700">
      <CircleCheck className="h-4 w-4" aria-hidden="true" /> In stock
    </p>
  );
}

function DeliveryBox() {
  const location = useSelector((s) => s.store.location);
  const s = useSelector((st) => st.store.settings);
  if (!s) return null;
  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4 text-sm">
      <p className="flex items-start gap-2.5">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        {location ? (
          location.deliverable ? (
            <span>
              Delivers to <span className="font-semibold">{location.area || location.pincode}</span>
            </span>
          ) : (
            <span>
              We don’t deliver to <span className="font-semibold">{location.pincode}</span> yet
              {s.pickupEnabled ? ' — store pickup is available.' : '.'}
            </span>
          )
        ) : (
          <span className="text-ink-500">Select your pincode (top of the page) to check delivery.</span>
        )}
      </p>
      {s.deliveryWindows?.length > 0 && (
        <p className="mt-2.5 flex items-start gap-2.5">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          <span>Choose a slot at checkout: {s.deliveryWindows.map((w) => w.label).join(', ')}</span>
        </p>
      )}
      <p className="mt-2.5 flex items-start gap-2.5">
        <Truck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <span>
          Free delivery above {formatPrice(s.freeDeliveryAbove)} · otherwise {formatPrice(s.deliveryFee)}
        </span>
      </p>
      {s.pickupEnabled && (
        <p className="mt-2.5 flex items-start gap-2.5">
          <Store className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          <span>Or pick up from the store counter</span>
        </p>
      )}
    </div>
  );
}

function Reviews({ slug }) {
  const [state, setState] = useState({ status: 'loading', data: null });
  useEffect(() => {
    get(`/products/${slug}/reviews`)
      .then((data) => setState({ status: 'succeeded', data }))
      .catch(() => setState({ status: 'failed', data: null }));
  }, [slug]);
  if (state.status === 'loading') return <Skeleton className="h-24 w-full" />;
  if (state.status === 'failed') return <p className="text-sm text-ink-500">Reviews couldn’t be loaded right now.</p>;
  const { items, summary } = state.data;
  if (!summary.count)
    return (
      <p className="rounded-2xl bg-ink-100/50 px-4 py-5 text-sm text-ink-500">
        No reviews yet. Only customers who received this product can review it.
      </p>
    );
  return (
    <div>
      <p className="flex items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2 py-0.5 font-bold text-white">
          {summary.average} <Star className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
        </span>
        <span className="text-ink-500">{summary.count} verified review{summary.count === 1 ? '' : 's'}</span>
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
            <p className="mt-1 flex items-center gap-1 text-xs text-ink-400">
              {r.authorName} · {new Date(r.createdAt).toLocaleDateString('en-IN')}
              {r.verifiedPurchase && (
                <span className="inline-flex items-center gap-0.5 text-brand-700">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified purchase
                </span>
              )}
            </p>
          </li>
        ))}
      </ul>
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
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const dispatch = useDispatch();
  const [state, setState] = useState({ status: 'loading', data: null, error: null, notFound: false });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: null, notFound: false }));
    get(`/products/${slug}`, { signal: ctrl.signal })
      .then((data) => setState({ status: 'succeeded', data, error: null, notFound: false }))
      .catch((e) => {
        if (e.message === 'canceled') return;
        setState({ status: 'failed', data: null, error: e.message, notFound: e.status === 404 || e.status === 400 });
      });
    return () => ctrl.abort();
  }, [slug, reload]);

  const product = state.data?.product;
  const requested = params.get('v');
  const variant =
    product?.variants.find((v) => v.id === requested) ||
    product?.variants.find((v) => v.id === product.defaultVariantId) ||
    product?.variants[0];

  const qty = useSelector(selectQtyByVariant(variant?.id));
  const wished = useSelector((s) => (product ? s.wishlist.ids.includes(product.id) : false));

  useEffect(() => {
    if (!product) return;
    document.title = `${product.name}${variant ? ` ${variant.label}` : ''} — Manshu Kirana Store`;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', product.description.slice(0, 155));
  }, [product, variant]);

  if (state.status === 'loading' && !product) return <PageSkeleton />;
  if (state.status === 'failed') {
    return (
      <div className="container-page py-10">
        {state.notFound ? (
          <EmptyState
            icon={PackageX}
            title="Product not found"
            message="This product may have been removed or renamed."
            action={<Button as={Link} to="/products">Browse all products</Button>}
          />
        ) : (
          <ErrorState message={state.error} onRetry={() => setReload((n) => n + 1)} />
        )}
      </div>
    );
  }
  if (!product || !variant) return null;

  const out = variant.stockStatus === 'out_of_stock';
  const max = Math.min(variant.stock, MAX_PER_ITEM);
  const selectVariant = (id) => {
    const next = new URLSearchParams(params);
    next.set('v', id);
    setParams(next, { replace: true });
  };
  const add = () => dispatch(addItem({ product, variant }));

  const buyControls = (big) =>
    qty > 0 ? (
      <QuantityStepper
        qty={qty}
        max={max}
        label={product.name}
        className={big ? 'h-12 w-40 text-base' : 'w-32'}
        onIncrement={() => dispatch(incrementItem(variant.id))}
        onDecrement={() => dispatch(decrementItem(variant.id))}
      />
    ) : (
      <Button size="lg" onClick={add} disabled={out} className={big ? 'min-w-40' : 'min-w-32'}>
        {out ? 'Out of stock' : (<><Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" /> Add to cart</>)}
      </Button>
    );

  return (
    <div className="pb-24 md:pb-0">
      <div className="container-page py-5 sm:py-6">
        <nav aria-label="Breadcrumb" className="truncate text-xs text-ink-500">
          <Link to="/" className="hover:text-brand-700">Home</Link>
          <span className="mx-1.5">/</span>
          {product.category && (
            <>
              <Link to={`/category/${product.category.slug}`} className="hover:text-brand-700">{product.category.name}</Link>
              <span className="mx-1.5">/</span>
            </>
          )}
          <span className="text-ink-700">{product.name}</span>
        </nav>

        <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-10">
          <div className="md:sticky md:top-[150px] md:self-start">
            <div className="relative">
              <Gallery images={product.images} name={product.name} tint={product.category?.color} />
              {variant.discountPct > 0 && (
                <span className="absolute left-4 top-4 rounded-lg bg-saffron-500 px-2 py-1 text-sm font-bold text-white shadow-sm">
                  {variant.discountPct}% OFF
                </span>
              )}
            </div>
          </div>

          <div>
            {product.brand && (
              <Link to={`/products?brand=${encodeURIComponent(product.brand)}`} className="text-sm font-semibold uppercase tracking-wide text-brand-700 hover:underline">
                {product.brand}
              </Link>
            )}
            <h1 className="mt-1 text-2xl font-extrabold leading-tight sm:text-3xl">{product.name}</h1>
            {product.rating && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-sm">
                <span className="inline-flex items-center gap-0.5 rounded bg-brand-600 px-1.5 py-0.5 text-xs font-bold text-white">
                  {product.rating.avg} <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                </span>
                <span className="text-ink-500">{product.rating.count} reviews</span>
              </p>
            )}

            <div className="mt-5">
              <p className="text-sm font-semibold text-ink-700">Pack size</p>
              <div role="radiogroup" aria-label="Pack size" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {product.variants.map((v) => {
                  const selected = v.id === variant.id;
                  const sold = v.stockStatus === 'out_of_stock';
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => selectVariant(v.id)}
                      className={cn(
                        'relative rounded-xl border-2 px-3 py-2.5 text-left transition',
                        selected ? 'border-brand-600 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300',
                        sold && 'opacity-60',
                      )}
                    >
                      <span className="block text-sm font-bold text-ink-900">{v.label}</span>
                      <span className="mt-0.5 block text-sm tabular">
                        <span className="font-semibold">{formatPrice(v.price)}</span>
                        {v.mrp > v.price && <span className="ml-1.5 text-xs text-ink-400 line-through">{formatPrice(v.mrp)}</span>}
                      </span>
                      {v.unitPrice && <span className="block text-[11px] text-ink-500">{formatPrice(v.unitPrice.value)}/{v.unitPrice.per}</span>}
                      {sold && <span className="block text-[11px] font-semibold text-red-600">Sold out</span>}
                      {v.discountPct > 0 && !sold && (
                        <span className="absolute right-2 top-2 rounded bg-saffron-100 px-1 text-[10px] font-bold text-saffron-700">{v.discountPct}%</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 flex items-end gap-3">
              <p className="text-3xl font-extrabold tabular">{formatPrice(variant.price)}</p>
              {variant.mrp > variant.price && (
                <>
                  <p className="pb-1 text-base text-ink-400 tabular">
                    MRP <span className="line-through">{formatPrice(variant.mrp)}</span>
                  </p>
                  <p className="pb-1 text-sm font-bold text-brand-700">Save {formatPrice(variant.mrp - variant.price)}</p>
                </>
              )}
            </div>
            <p className="mt-0.5 text-xs text-ink-400">Inclusive of all taxes</p>
            <div className="mt-3">
              <StockLine variant={variant} />
            </div>

            <div className="mt-5 hidden items-center gap-3 md:flex">
              {buyControls(true)}
              <Button
                variant="secondary"
                size="lg"
                onClick={() => dispatch(toggleWishlist(product.id))}
                aria-pressed={wished}
                className={wished ? 'text-red-500' : undefined}
              >
                <Heart className="h-5 w-5" fill={wished ? 'currentColor' : 'none'} aria-hidden="true" />
                {wished ? 'Saved' : 'Save'}
              </Button>
            </div>
            {qty >= max && max > 0 && <p className="mt-2 text-xs text-ink-500">You’ve added the maximum available quantity.</p>}

            <div className="mt-6">
              <DeliveryBox />
            </div>

            <section className="mt-8">
              <h2 className="text-lg font-bold">About this product</h2>
              <p className="mt-2 whitespace-pre-line text-[15px] leading-7 text-ink-700">{product.description}</p>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-2xl border border-ink-100 bg-white p-4 text-sm">
                {product.brand && (<><dt className="text-ink-500">Brand</dt><dd className="font-medium">{product.brand}</dd></>)}
                {product.category && (<><dt className="text-ink-500">Category</dt><dd className="font-medium">{product.category.name}</dd></>)}
                <dt className="text-ink-500">Pack size</dt>
                <dd className="font-medium">{variant.label}</dd>
                {variant.unitPrice && (<><dt className="text-ink-500">Price per {variant.unitPrice.per}</dt><dd className="font-medium tabular">{formatPrice(variant.unitPrice.value)}</dd></>)}
                <dt className="text-ink-500">Item code</dt>
                <dd className="font-mono text-xs leading-5">{variant.sku}</dd>
              </dl>
              <p className="mt-3 flex items-start gap-2 text-xs text-ink-500">
                <ShieldCheck className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                Product images are for representation. Check the pack for ingredients, allergens and the best-before date.
              </p>
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-bold">Ratings & reviews</h2>
              <div className="mt-3">
                <Reviews slug={product.slug} />
              </div>
            </section>
          </div>
        </div>

        {state.data.related.length > 0 && (
          <div className="mt-8">
            <ProductRail title={`More in ${product.category?.name || 'this category'}`} products={state.data.related} viewAllHref={product.category ? `/category/${product.category.slug}` : undefined} />
          </div>
        )}
        {state.data.moreFromBrand.length > 0 && (
          <ProductRail title={`More from ${product.brand}`} products={state.data.moreFromBrand} viewAllHref={`/products?brand=${encodeURIComponent(product.brand)}`} />
        )}
      </div>

      {/* Mobile sticky buy bar (sits above the bottom navigation) */}
      <div className="fixed inset-x-0 bottom-[57px] z-30 border-t border-ink-100 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-ink-500">{variant.label}</p>
            <p className="text-lg font-extrabold leading-tight tabular">
              {formatPrice(variant.price)}
              {variant.mrp > variant.price && <span className="ml-1.5 text-xs font-normal text-ink-400 line-through">{formatPrice(variant.mrp)}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch(toggleWishlist(product.id))}
              aria-pressed={wished}
              aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'}
              className={cn('grid h-12 w-12 place-items-center rounded-xl border border-ink-200', wished ? 'text-red-500' : 'text-ink-500')}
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
