import { useEffect } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Info, MessageCircle, ShoppingBasket, Trash2, Truck, X } from 'lucide-react';
import { buildCartWhatsappUrl } from '../../utils/whatsappLinks.js';
import { SpeakButton } from '../../accessibility/SpeakButton.jsx';
import { Drawer } from '../../components/ui/Modal.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { QuantityStepper } from '../../components/ui/QuantityStepper.jsx';
import { ProductImage } from '../../components/product/ProductImage.jsx';
import { EmptyState } from '../../components/ui/States.jsx';
import { useLocalized } from '../../i18n/localized.js';
import { useVariantLabel } from '../../i18n/variantLabel.js';
import { useQuantityLabel } from '../../i18n/formatters.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import {
  closeCart,
  dismissMergeInfo,
  dismissPriceNotices,
  fetchServerCart,
  itemLineMrp,
  itemLinePrice,
  revalidateGuestCart,
  revertCartMergeThunk,
  selectCartCount,
  selectCartItems,
  selectCartTotals,
  syncDecrementItem,
  syncIncrementItem,
  syncRemoveItem,
  syncSetLooseQty,
} from './cartSlice.js';
import { formatPrice } from '../../utils/format.js';

export function CartDrawer() {
  const dispatch = useDispatch();
  const { t, i18n } = useTranslation('cart');
  const l = useLocalized();
  const vl = useVariantLabel();
  const ql = useQuantityLabel();
  const errorText = useErrorText();
  const open = useSelector((s) => s.cart.drawerOpen);
  const user = useSelector((s) => s.auth.user);
  const items = useSelector(selectCartItems);
  const summary = useSelector((s) => s.cart.summary);
  const priceNotices = useSelector((s) => s.cart.priceNotices);
  const mergeInfo = useSelector((s) => s.cart.mergeInfo);
  const mergeLoading = useSelector((s) => s.cart.mergeLoading);
  const syncing = useSelector((s) => s.cart.syncing > 0);
  const count = useSelector(selectCartCount);
  const { subtotal, savings } = useSelector(selectCartTotals);
  const settings = useSelector((s) => s.store.settings);
  const close = () => dispatch(closeCart());

  useEffect(() => {
    if (!open || mergeLoading) return;
    if (user) dispatch(fetchServerCart());
    else if (items.length > 0) dispatch(revalidateGuestCart());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, Boolean(user)]);

  const freeAbove = summary?.freeDeliveryAbove ?? settings?.freeDeliveryAbove ?? 0;
  const fee = settings?.deliveryFee ?? 0;
  const deliveryFee = summary ? summary.deliveryFee : subtotal >= freeAbove ? 0 : fee;
  const toFree = summary ? summary.toFreeDelivery : Math.max(0, freeAbove - subtotal);
  const minOrder = summary?.minOrderAmount ?? settings?.minOrderAmount ?? 0;
  const belowMin = summary ? summary.belowMinOrder : subtotal > 0 && subtotal < minOrder;
  const hasIssues = summary ? summary.hasIssues : items.some((i) => !i.available && i.available !== undefined);
  const grandTotal = summary ? summary.grandTotal : subtotal + deliveryFee;
  // Wait for pending signed-in cart changes to be saved, so checkout never loads an older cart.
  const blocked = belowMin || hasIssues || syncing;

  return (
    <Drawer
      open={open}
      onClose={close}
      title={count ? t('titleCount', { count }) : t('title')}
      footer={
        items.length > 0 && (
          <div>
            <dl className="space-y-1.5 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-ink-500">{t('itemsTotal')}</dt>
                <dd className="font-semibold tabular">{formatPrice(subtotal)}</dd>
              </div>
              {savings > 0 && (
                <div className="flex justify-between text-brand-700">
                  <dt>{t('youSave')}</dt>
                  <dd className="font-semibold tabular">−{formatPrice(savings)}</dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-500">{t('deliveryEstimate')}</dt>
                <dd className="flex items-center gap-2 font-semibold tabular">
                  <span>{deliveryFee ? formatPrice(deliveryFee) : t('common:free')}</span>
                  <SpeakButton text={`${t('proceed', { total: formatPrice(grandTotal) })}`} />
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs leading-5 text-ink-500">{t('recheck')}</p>
            {hasIssues && (
              <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('fixIssues')}</span>
              </p>
            )}
            {belowMin && !hasIssues && (
              <p className="mt-3 rounded-lg bg-saffron-50 px-3 py-2 text-sm font-medium text-ink-900">
                {t('minOrder', { min: formatPrice(minOrder), more: formatPrice(minOrder - subtotal) })}
              </p>
            )}
            <Button
              as={Link}
              to="/checkout"
              onClick={close}
              size="lg"
              className="mt-3 w-full"
              aria-disabled={blocked}
              tabIndex={blocked ? -1 : 0}
              style={blocked ? { pointerEvents: 'none', opacity: 0.5 } : undefined}
            >
              {t('proceed', { total: formatPrice(grandTotal) })}
            </Button>
            {(() => {
              const waUrl = buildCartWhatsappUrl({
                storeWhatsapp: settings?.whatsappNumber,
                items,
                grandTotal,
                language: i18n.language,
              });
              if (!waUrl) return null;
              return (
                <Button as="a" href={waUrl} target="_blank" rel="noopener noreferrer" variant="secondary" size="md" className="mt-2 w-full">
                  <MessageCircle className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  {t('shareWhatsapp')}
                </Button>
              );
            })()}
          </div>
        )
      }
    >
      {items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={ShoppingBasket}
            title={t('emptyTitle')}
            message={t('emptyText')}
            action={
              <Button as={Link} to="/" onClick={close}>
                {t('common:startShopping')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {mergeInfo && (
            <section
              aria-label={t('merge.heading')}
              data-testid="cart-merge-summary"
              className="rounded-2xl border border-brand-200 bg-brand-50/80 p-3.5 text-sm text-ink-900"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold text-ink-900">
                  {mergeInfo.savedCount > 0 ? t('merge.combinedTitle') : t('merge.adoptedTitle')}
                </p>
                <button
                  type="button"
                  onClick={() => dispatch(dismissMergeInfo())}
                  aria-label={t('common:dismiss')}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-600 hover:bg-brand-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="mt-2 space-y-1 text-[13px] leading-5 text-ink-800">
                {(mergeInfo.summary?.merged || []).map((m) => {
                  const fmt = (q) => (m.kind === 'loose' && m.baseUnit ? ql(q, m.baseUnit) : `${q}`);
                  return (
                    <li key={`m-${m.variantId}`}>
                      {t('merge.lineMerged', {
                        name: l(m),
                        saved: fmt(m.prevSavedQty),
                        guest: fmt(m.guestQty),
                        final: fmt(m.finalQty),
                      })}
                    </li>
                  );
                })}
                {(mergeInfo.summary?.added || []).map((a) => {
                  const fmt = (q) => (a.kind === 'loose' && a.baseUnit ? ql(q, a.baseUnit) : `${q}`);
                  return (
                    <li key={`a-${a.variantId}`}>
                      {t('merge.lineAdded', { name: l(a), qty: fmt(a.qty) })}
                    </li>
                  );
                })}
                {(mergeInfo.summary?.adjusted || []).map((adj) => {
                  const fmt = (q) => (adj.kind === 'loose' && adj.baseUnit ? ql(q, adj.baseUnit) : `${q}`);
                  return (
                    <li key={`adj-${adj.variantId}`} className="font-semibold text-saffron-900">
                      {t('merge.lineAdjusted', {
                        name: l(adj),
                        requested: fmt(adj.requestedQty),
                        final: fmt(adj.finalQty),
                        max: fmt(adj.maxQty),
                      })}
                    </li>
                  );
                })}
                {(mergeInfo.summary?.insufficientStock || []).map((st) => {
                  const fmt = (q) => (st.kind === 'loose' && st.baseUnit ? ql(q, st.baseUnit) : `${q}`);
                  return (
                    <li key={`st-${st.variantId}`} className="font-semibold text-red-700">
                      {t('merge.lineStock', { name: l(st), available: fmt(st.available) })}
                    </li>
                  );
                })}
                {(mergeInfo.summary?.unavailable || []).map((un) => (
                  <li key={`un-${un.variantId}`} className="font-semibold text-red-700">
                    {t('merge.lineUnavailable', { name: l(un) })}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => dispatch(dismissMergeInfo())} disabled={mergeLoading}>
                  {t('merge.ok')}
                </Button>
                {mergeInfo.canUndo && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={mergeLoading}
                      onClick={() => dispatch(revertCartMergeThunk({ mergeId: mergeInfo.mergeId, keep: 'saved' }))}
                    >
                      {t('merge.keepSaved')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={mergeLoading}
                      onClick={() => dispatch(revertCartMergeThunk({ mergeId: mergeInfo.mergeId, keep: 'device' }))}
                    >
                      {t('merge.keepDevice')}
                    </Button>
                  </>
                )}
              </div>
            </section>
          )}

          {priceNotices.length > 0 && (
            <div role="status" className="flex items-start gap-2 rounded-2xl border border-saffron-300 bg-saffron-50 px-3.5 py-2.5 text-sm font-medium text-ink-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-saffron-700" aria-hidden="true" />
              <span className="flex-1">{t('priceUpdated')}</span>
              <button
                type="button"
                onClick={() => dispatch(dismissPriceNotices())}
                aria-label={t('common:dismiss')}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-600 hover:bg-saffron-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {freeAbove > 0 && (
            <div className="rounded-2xl bg-white p-3.5 shadow-[var(--shadow-card)]">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-ink-900" aria-live="polite">
                <Truck className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                {toFree > 0 ? t('addMoreFree', { amount: formatPrice(toFree) }) : t('gotFree')}
              </p>
              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-ink-100">
                <div className="h-full rounded-full bg-brand-600 transition-[width] duration-500" style={{ width: `${Math.min(100, (subtotal / freeAbove) * 100)}%` }} />
              </div>
            </div>
          )}

          <ul className="divide-y divide-ink-100 rounded-2xl bg-white shadow-[var(--shadow-card)]">
            {items.map((i) => {
              const isLoose = i.kind === 'loose' && i.loose;
              const lineTotal = itemLinePrice(i);
              const lineMrpVal = itemLineMrp(i);
              const displayQty = isLoose ? ql(i.qty, i.loose.baseUnit) : undefined;
              const subLabel = isLoose
                ? `${displayQty} · ${t('product:perUnit', { price: formatPrice(i.price), unit: t(`units:${i.loose.displayUnit}`) })}`
                : vl(i.label);
              const stockFlag = i.flags?.find((f) => f.code === 'INSUFFICIENT_STOCK');
              const availNum = stockFlag?.params?.available ?? i.stock ?? 0;
              const availLabel = isLoose ? ql(availNum, i.loose.baseUnit) : availNum;
              const canUseAvail = isLoose
                ? i.loose.allowCustomQty && availNum >= i.loose.minQty && availNum - (availNum % i.loose.stepQty) >= i.loose.minQty
                : availNum >= 1;
              const fallbackQty = isLoose ? availNum - (availNum % i.loose.stepQty) : availNum;

              return (
                <li key={i.variantId} className="flex gap-3 p-3">
                  <Link to={i.slug ? `/product/${i.slug}` : '#'} onClick={close} className="shrink-0" tabIndex={-1} aria-hidden="true">
                    <ProductImage src={i.image} alt="" tint={i.categoryColor || undefined} icon={i.categoryIcon || undefined} size="sm" className="h-16 w-16 rounded-xl" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={i.slug ? `/product/${i.slug}` : '#'} onClick={close} className="line-clamp-2 text-[15px] font-semibold leading-snug hover:text-brand-700">
                      {l(i)}
                    </Link>
                    {subLabel && <p className="text-sm text-ink-500">{subLabel}</p>}

                    {i.unavailable ? (
                      <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('unavailableLine')}</span>
                      </p>
                    ) : (
                      <>
                        <p className="mt-1 text-base font-bold tabular">
                          {formatPrice(lineTotal)}
                          {lineMrpVal > lineTotal && (
                            <span className="ml-1.5 text-sm font-normal text-ink-500 line-through">{formatPrice(lineMrpVal)}</span>
                          )}
                        </p>
                        {stockFlag && (
                          <div role="alert" className="mt-1.5 space-y-1 text-sm font-semibold text-red-700">
                            <p className="flex items-center gap-1.5">
                              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>{t('stockChanged', { available: availLabel })}</span>
                            </p>
                            {canUseAvail && (
                              <button
                                type="button"
                                onClick={() => dispatch(syncSetLooseQty({ variantId: i.variantId, qty: fallbackQty }))}
                                className="min-h-11 rounded-lg border border-red-300 bg-red-50 px-3 text-xs font-bold text-red-800 hover:bg-red-100"
                              >
                                {t('updateToAvailable', { qty: isLoose ? ql(fallbackQty, i.loose.baseUnit) : fallbackQty })}
                              </button>
                            )}
                          </div>
                        )}
                        {(i.flags || [])
                          .filter((f) => f.code !== 'INSUFFICIENT_STOCK' && f.code !== 'UNAVAILABLE')
                          .map((f) => (
                            <p key={f.code} role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-red-700">
                              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>{errorText(f)}</span>
                            </p>
                          ))}
                      </>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button
                        onClick={() => dispatch(syncRemoveItem(i.variantId))}
                        className="grid h-11 w-11 place-items-center rounded-xl text-ink-500 hover:bg-red-50 hover:text-red-700"
                        aria-label={t('remove', { name: l(i) })}
                      >
                        <Trash2 className="h-5 w-5" />
                      </button>
                      {!i.unavailable && (
                        <QuantityStepper
                          className={isLoose ? 'min-w-[10.5rem]' : 'w-36'}
                          qty={i.qty}
                          display={displayQty}
                          max={i.maxQty}
                          label={l(i)}
                          onIncrement={() => dispatch(syncIncrementItem(i.variantId))}
                          onDecrement={() => dispatch(syncDecrementItem(i.variantId))}
                        />
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
