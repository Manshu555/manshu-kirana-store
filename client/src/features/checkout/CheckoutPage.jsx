import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, CreditCard, MapPin, Plus, QrCode, ShoppingBag, Store, Truck, Wallet } from 'lucide-react';
import { get, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { AddressForm } from '../account/AddressForm.jsx';
import { fetchServerCart, selectCartItems } from '../cart/cartSlice.js';
import { openRazorpayCheckout } from './razorpay.js';

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord-${crypto.randomUUID()}`;
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function CheckoutPage() {
  const { t, i18n } = useTranslation('checkout');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const user = useSelector((s) => s.auth.user);
  const storeSettings = useSelector((s) => s.store.settings);
  const cartItems = useSelector(selectCartItems);
  const cartSummary = useSelector((s) => s.cart.summary);

  const [loadingInit, setLoadingInit] = useState(true);
  const [deliveryMethod, setDeliveryMethod] = useState('home_delivery');
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [addingAddress, setAddingAddress] = useState(false);
  const [addrSubmitting, setAddrSubmitting] = useState(false);
  const [addrError, setAddrError] = useState(null);

  const [slotsData, setSlotsData] = useState(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);

  const [paymentConfig, setPaymentConfig] = useState({ enabled: false, keyId: '', codEnabled: true, codMaxAmount: 0 });
  const [paymentMethod, setPaymentMethod] = useState('cod');

  const [quote, setQuote] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Keep one idempotency key per checkout session; reset if cart changes.
  const idempotencyRef = useRef(createIdempotencyKey());
  useEffect(() => {
    idempotencyRef.current = createIdempotencyKey();
  }, [cartItems.length]);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('title') });
  }, [t]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingInit(true);
      try {
        const [addrRes, payCfg] = await Promise.all([
          get('/users/me/addresses'),
          get('/payments/config').catch(() => ({ enabled: false, codEnabled: true, codMaxAmount: 0 })),
        ]);
        if (!active) return;
        const list = addrRes.addresses || [];
        setAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0];
        if (def) setSelectedAddressId(def.id);
        setPaymentConfig(payCfg);
        if (storeSettings?.deliveryEnabled === false && storeSettings?.pickupEnabled !== false) {
          setDeliveryMethod('store_pickup');
        }
        if (payCfg.codEnabled === false && payCfg.upi?.enabled) {
          setPaymentMethod('upi');
        } else if (payCfg.codEnabled === false && payCfg.enabled) {
          setPaymentMethod('razorpay');
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [storeSettings?.deliveryEnabled, storeSettings?.pickupEnabled]);

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId) || null;
  const activePincode = deliveryMethod === 'home_delivery' ? selectedAddress?.pincode : undefined;

  const refreshSlotsAndQuote = useCallback(async () => {
    setSlotsLoading(true);
    try {
      const slotParams = { method: deliveryMethod };
      if (activePincode) slotParams.pincode = activePincode;
      const [slotsRes, cartRes] = await Promise.all([
        get('/store/slots', { params: slotParams }),
        get('/cart', { params: { deliveryMethod, ...(activePincode ? { pincode: activePincode } : {}) } }),
      ]);
      setSlotsData(slotsRes);
      setQuote(cartRes.summary || null);
      const firstAvail = (slotsRes.slots || []).find((s) => s.available);
      setSelectedSlot((prev) => {
        if (prev && (slotsRes.slots || []).some((s) => s.date === prev.date && s.windowId === prev.windowId && s.available)) {
          return prev;
        }
        return firstAvail ? { date: firstAvail.date, windowId: firstAvail.windowId, label: firstAvail.label } : null;
      });
    } catch {
      setSlotsData(null);
    } finally {
      setSlotsLoading(false);
    }
  }, [deliveryMethod, activePincode]);

  useEffect(() => {
    if (!loadingInit) refreshSlotsAndQuote();
  }, [loadingInit, refreshSlotsAndQuote]);

  const handleSaveAddress = async (payload) => {
    setAddrError(null);
    setAddrSubmitting(true);
    try {
      const res = await post('/users/me/addresses', payload);
      setAddresses(res.addresses || []);
      if (res.address?.id) setSelectedAddressId(res.address.id);
      setAddingAddress(false);
    } catch (err) {
      setAddrError(err);
    } finally {
      setAddrSubmitting(false);
    }
  };

  const summary = quote || cartSummary;
  const grandTotal = summary?.grandTotal ?? 0;
  const itemsTotal = summary?.itemsTotal ?? 0;
  const deliveryFee = summary?.deliveryFee ?? 0;
  const minOrder = summary?.minOrderAmount ?? storeSettings?.minOrderAmount ?? 0;
  const belowMin = itemsTotal > 0 && itemsTotal < minOrder;
  const hasCartIssues = Boolean(summary?.hasIssues) || cartItems.some((i) => i.unavailable);

  const codAllowed =
    paymentConfig.codEnabled !== false &&
    (!paymentConfig.codMaxAmount || grandTotal <= paymentConfig.codMaxAmount);
  const onlineAllowed = Boolean(paymentConfig.enabled && paymentConfig.keyId);
  const upiAllowed = Boolean(paymentConfig.upi?.enabled);

  const notServed = deliveryMethod === 'home_delivery' && slotsData?.delivery?.code === 'PINCODE_NOT_SERVED';
  const pincodeServed = !notServed;
  // Server-computed from the saved pin (the order is checked again on the server)
  const geo = deliveryMethod === 'home_delivery' ? selectedAddress?.serviceability : null;
  const geoBlocked = Boolean(geo?.active && geo.deliverable === false);
  const canPlace =
    !placing &&
    !verifying &&
    cartItems.length > 0 &&
    !hasCartIssues &&
    !belowMin &&
    !slotsData?.paused &&
    pincodeServed &&
    !geoBlocked &&
    (deliveryMethod === 'store_pickup' || Boolean(selectedAddressId)) &&
    Boolean(selectedSlot) &&
    ((paymentMethod === 'cod' && codAllowed) ||
      (paymentMethod === 'razorpay' && onlineAllowed) ||
      (paymentMethod === 'upi' && upiAllowed));

  const placeOrder = async () => {
    setSubmitError('');
    setPlacing(true);
    try {
      const res = await post('/orders', {
        deliveryMethod,
        ...(deliveryMethod === 'home_delivery' ? { addressId: selectedAddressId } : {}),
        slot: { date: selectedSlot.date, windowId: selectedSlot.windowId },
        paymentMethod,
        idempotencyKey: idempotencyRef.current,
        customerLanguage: i18n.language === 'hi' ? 'hi' : 'en',
      });
      const order = res.order;
      dispatch(fetchServerCart());

      if (paymentMethod === 'cod') {
        navigate(`/orders/${order.orderId}/success`, { replace: true, state: { order } });
        return;
      }
      if (paymentMethod === 'upi') {
        // The order page shows the QR, UPI ID and the UTR box until the payment is reported
        navigate(`/orders/${order.orderId}`, { replace: true });
        return;
      }

      // Online payment via Razorpay Checkout.js
      try {
        const initRes = await post('/payments/init', { orderId: order.orderId });
        const payRes = await openRazorpayCheckout({
          keyId: initRes.keyId,
          razorpayOrderId: initRes.razorpayOrderId,
          amountPaise: initRes.amountPaise,
          storeName: storeSettings?.storeName,
          prefill: { name: user?.name || '', email: user?.email || '', contact: user?.phone || '' },
        });
        setVerifying(true);
        const verifyRes = await post('/payments/verify', {
          orderId: order.orderId,
          ...payRes,
        });
        navigate(`/orders/${order.orderId}/success`, {
          replace: true,
          state: { order: verifyRes.order, lateCaptureRefunded: verifyRes.lateCaptureRefunded },
        });
      } catch (payErr) {
        const msg =
          payErr?.code === 'PAYMENT_DISMISSED'
            ? t('payment:dismissed')
            : payErr?.message === 'RAZORPAY_LOAD_FAILED'
              ? t('payment:loadFailed')
              : errorText(payErr);
        navigate(`/orders/${order.orderId}`, {
          replace: true,
          state: { paymentNotice: msg },
        });
      }
    } catch (err) {
      setSubmitError(errorText(err));
    } finally {
      setPlacing(false);
      setVerifying(false);
    }
  };

  if (loadingInit) {
    return (
      <div className="container-page py-8">
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="container-page py-10">
        <EmptyState
          icon={ShoppingBag}
          title={t('emptyTitle')}
          message={t('emptyMessage')}
          action={
            <Button as={Link} to="/">
              {t('browseStore')}
            </Button>
          }
        />
      </div>
    );
  }

  // One option only: the next slot that can take this order (today's run, or the next day's).
  const nextSlot = (slotsData?.slots || []).find((s) => s.available) || null;
  const slots = nextSlot ? [nextSlot] : [];
  const dayWord = (s) => (s.dayOffset === 0 ? t('slot.today') : s.dayOffset === 1 ? t('slot.tomorrow') : s.date);
  const isHi = i18n.language === 'hi';

  return (
    <div className="container-page pb-24 pt-6 sm:py-8">
      <h1 className="text-2xl font-extrabold text-ink-900 sm:text-3xl">{t('title')}</h1>

      {slotsData?.paused && (
        <div role="alert" className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-800">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{t('storePaused')}</span>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
        <div className="space-y-5">
          {/* Step 1: Delivery or Pickup + Address */}
          <section className="rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-extrabold text-ink-900">{t('steps.delivery')}</h2>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {storeSettings?.deliveryEnabled !== false && (
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('home_delivery')}
                  aria-pressed={deliveryMethod === 'home_delivery'}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                    deliveryMethod === 'home_delivery'
                      ? 'border-brand-700 bg-brand-50 text-ink-900'
                      : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100/50',
                  )}
                >
                  <Truck className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t('method.home_delivery')}</p>
                    <p className="text-xs text-ink-600">{t('method.home_deliveryHint')}</p>
                  </div>
                </button>
              )}
              {storeSettings?.pickupEnabled !== false && (
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('store_pickup')}
                  aria-pressed={deliveryMethod === 'store_pickup'}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                    deliveryMethod === 'store_pickup'
                      ? 'border-brand-700 bg-brand-50 text-ink-900'
                      : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100/50',
                  )}
                >
                  <Store className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t('method.store_pickup')}</p>
                    <p className="text-xs text-ink-600">{t('method.store_pickupHint')}</p>
                  </div>
                </button>
              )}
            </div>

            {deliveryMethod === 'home_delivery' ? (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-ink-800">{t('address.choose')}</p>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setAddingAddress((v) => !v)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t('address.addNew')}
                  </Button>
                </div>

                {addingAddress && (
                  <div className="rounded-2xl border border-ink-200 bg-surface p-4">
                    <AddressForm
                      defaultName={user?.name}
                      defaultPhone={user?.phone}
                      submitting={addrSubmitting}
                      error={addrError}
                      onSubmit={handleSaveAddress}
                      onCancel={() => setAddingAddress(false)}
                    />
                  </div>
                )}

                {addresses.length === 0 && !addingAddress && (
                  <p className="rounded-xl bg-surface p-3 text-sm text-ink-600">{t('address.none')}</p>
                )}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {addresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelectedAddressId(a.id)}
                      aria-pressed={selectedAddressId === a.id}
                      className={cn(
                        'flex min-h-14 flex-col items-start rounded-2xl border p-3.5 text-left transition-colors',
                        selectedAddressId === a.id
                          ? 'border-brand-700 bg-brand-50/70'
                          : 'border-ink-200 bg-white hover:border-ink-300',
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-bold text-ink-900">
                        <MapPin className="h-4 w-4 text-brand-700" aria-hidden="true" />
                        {a.label} · {a.name}
                      </span>
                      <span className="mt-1 text-xs text-ink-600">
                        {a.line1}, {a.city} – {a.pincode}
                      </span>
                      <span className="mt-0.5 text-xs text-ink-500">{a.phone}</span>
                      {a.serviceability?.active && (
                        <span
                          className={cn(
                            'mt-1.5 rounded-full px-2 py-0.5 text-xs font-semibold',
                            a.serviceability.deliverable ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-800',
                          )}
                        >
                          {a.serviceability.code === 'LOCATION_REQUIRED'
                            ? t('address.geo.pinMissing')
                            : a.serviceability.deliverable
                              ? t('address.geo.inside', { distance: a.serviceability.distanceKm })
                              : t('address.geo.outside', { distance: a.serviceability.distanceKm })}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                {selectedAddress && geoBlocked && (
                  <div role="alert" className="space-y-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">
                    <p className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {geo.code === 'LOCATION_REQUIRED'
                          ? t('address.geo.needPin', { radius: geo.radiusKm })
                          : t('address.geo.blocked', { distance: geo.distanceKm, radius: geo.radiusKm })}
                      </span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {storeSettings?.pickupEnabled !== false && (
                        <Button type="button" size="sm" onClick={() => setDeliveryMethod('store_pickup')}>
                          {t('address.geo.switchToPickup')}
                        </Button>
                      )}
                      {geo.code === 'LOCATION_REQUIRED' && (
                        <Link to="/account/addresses" className="inline-flex min-h-9 items-center rounded-xl px-2 text-sm font-semibold text-brand-800 underline">
                          {t('address.geo.addPin')}
                        </Link>
                      )}
                    </div>
                  </div>
                )}
                {selectedAddress && notServed && (
                  <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('address.notServed', { pincode: selectedAddress.pincode })}</span>
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-2 rounded-2xl bg-brand-50/70 p-4 text-sm">
                <p className="font-bold text-ink-900">{t('pickup.addressTitle')}</p>
                <p className="text-ink-800">{storeSettings?.pickupAddress || storeSettings?.address}</p>
                {(isHi ? storeSettings?.pickupInstructionsHi || storeSettings?.pickupInstructions : storeSettings?.pickupInstructions) && (
                  <p className="text-xs font-semibold text-brand-800">
                    {t('pickup.instructionsTitle')}:{' '}
                    {isHi ? storeSettings?.pickupInstructionsHi || storeSettings?.pickupInstructions : storeSettings?.pickupInstructions}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Step 2: Time slot */}
          <section className="rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-extrabold text-ink-900">{t('steps.slot')}</h2>
            {slotsLoading && <p className="mt-3 text-sm text-ink-500">{t('slot.loading')}</p>}
            {!slotsLoading && slots.length === 0 && (
              <p className="mt-3 rounded-xl bg-surface p-3 text-sm text-ink-600">
                {notServed && selectedAddress ? t('address.notServed', { pincode: selectedAddress.pincode }) : t('slot.none')}
              </p>
            )}
            {slots.length > 0 && (
              <div className="mt-3 grid gap-2.5">
                {slots.map((s) => {
                  const active = selectedSlot?.date === s.date && selectedSlot?.windowId === s.windowId;
                  return (
                    <button
                      key={`${s.date}-${s.windowId}`}
                      type="button"
                      disabled={!s.available}
                      onClick={() => setSelectedSlot({ date: s.date, windowId: s.windowId, label: s.label })}
                      aria-pressed={active}
                      className={cn(
                        'flex min-h-14 items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-left text-sm transition-colors',
                        active
                          ? 'border-brand-700 bg-brand-700 font-bold text-white'
                          : s.available
                            ? 'border-ink-200 bg-white font-semibold text-ink-900 hover:border-brand-600'
                            : 'cursor-not-allowed border-ink-100 bg-ink-100/60 text-ink-400',
                      )}
                    >
                      <span>
                        {dayWord(s)} · {s.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 3: Payment */}
          <section className="rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-extrabold text-ink-900">{t('steps.payment')}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {paymentConfig.codEnabled !== false && (
                <button
                  type="button"
                  disabled={!codAllowed}
                  onClick={() => setPaymentMethod('cod')}
                  aria-pressed={paymentMethod === 'cod'}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                    paymentMethod === 'cod'
                      ? 'border-brand-700 bg-brand-50 text-ink-900'
                      : 'border-ink-200 bg-white text-ink-700',
                    !codAllowed && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <Wallet className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t('payment.cod')}</p>
                    <p className="text-xs text-ink-600">
                      {codAllowed
                        ? t('payment.codHint')
                        : t('payment.codLimitExceeded', { max: formatPrice(paymentConfig.codMaxAmount) })}
                    </p>
                  </div>
                </button>
              )}
              {upiAllowed && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('upi')}
                  aria-pressed={paymentMethod === 'upi'}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                    paymentMethod === 'upi'
                      ? 'border-brand-700 bg-brand-50 text-ink-900'
                      : 'border-ink-200 bg-white text-ink-700',
                  )}
                >
                  <QrCode className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t('payment.upi')}</p>
                    <p className="text-xs text-ink-600">{t('payment.upiHint')}</p>
                  </div>
                </button>
              )}
              {onlineAllowed && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('razorpay')}
                  aria-pressed={paymentMethod === 'razorpay'}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                    paymentMethod === 'razorpay'
                      ? 'border-brand-700 bg-brand-50 text-ink-900'
                      : 'border-ink-200 bg-white text-ink-700',
                  )}
                >
                  <CreditCard className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t('payment.razorpay')}</p>
                    <p className="text-xs text-ink-600">{t('payment.razorpayHint')}</p>
                  </div>
                </button>
              )}
            </div>
            {!codAllowed && !onlineAllowed && !upiAllowed && (
              <p className="mt-3 text-sm font-semibold text-red-700">{t('payment.unavailable')}</p>
            )}
          </section>
        </div>

        {/* Summary Card */}
        <aside className="rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)] lg:sticky lg:top-24">
          <h2 className="text-lg font-extrabold text-ink-900">{t('summary.title')}</h2>
          <dl className="mt-4 space-y-2 text-[15px]">
            <div className="flex justify-between">
              <dt className="text-ink-600">{t('summary.items', { count: cartItems.length })}</dt>
              <dd className="font-semibold tabular">{formatPrice(itemsTotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-600">{t('summary.deliveryFee')}</dt>
              <dd className="font-semibold tabular">{deliveryFee ? formatPrice(deliveryFee) : t('summary.free')}</dd>
            </div>
            {summary?.savings > 0 && (
              <div className="flex justify-between text-brand-700">
                <dt>{t('summary.savings')}</dt>
                <dd className="font-semibold tabular">−{formatPrice(summary.savings)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-ink-100 pt-3 text-lg font-extrabold text-ink-900">
              <dt>{t('summary.grandTotal')}</dt>
              <dd className="tabular">{formatPrice(grandTotal)}</dd>
            </div>
          </dl>

          {belowMin && (
            <p role="alert" className="mt-3 rounded-xl bg-saffron-50 px-3 py-2 text-sm font-semibold text-ink-900">
              {t('belowMin', { min: formatPrice(minOrder) })}
            </p>
          )}
          {submitError && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </p>
          )}

          <Button
            size="lg"
            className="mt-5 w-full"
            disabled={!canPlace}
            loading={placing || verifying}
            onClick={placeOrder}
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {verifying
              ? t('summary.verifyingPayment')
              : placing
                ? t('summary.placing')
                : t('summary.placeOrder', { total: formatPrice(grandTotal) })}
          </Button>
        </aside>
      </div>
    </div>
  );
}
