import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  MapPin,
  Plus,
  QrCode,
  ShoppingBag,
  Store,
  Truck,
  Wallet,
} from 'lucide-react';
import { get, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { AddressForm } from '../account/AddressForm.jsx';
import { openRazorpayCheckout } from '../checkout/razorpay.js';

function createWholesaleIdemKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ws-ord-${crypto.randomUUID()}`;
  }
  return `ws-ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Wholesale / Bulk Checkout Page (/wholesale/checkout).
 * Integrates Cart.wholesaleItems, daily 5 PM IST batch delivery/pickup scheduling,
 * existing Address management, optional returnable crate deposits, and COD/Razorpay payment.
 */
export default function WholesaleCheckoutPage() {
  const { t, i18n } = useTranslation(['wholesale', 'checkout', 'payment']);
  const errorText = useErrorText();
  const navigate = useNavigate();

  const user = useSelector((s) => s.auth.user);
  const storeSettings = useSelector((s) => s.store.settings);

  const [loadingInit, setLoadingInit] = useState(true);
  const [deliveryMethod, setDeliveryMethod] = useState('home_delivery');
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [addingAddress, setAddingAddress] = useState(false);
  const [addrSubmitting, setAddrSubmitting] = useState(false);
  const [addrError, setAddrError] = useState(null);

  const [scheduleData, setScheduleData] = useState(null);
  const [cartData, setCartData] = useState({ items: [], notes: '', summary: {} });
  const [notes, setNotes] = useState('');

  const [paymentConfig, setPaymentConfig] = useState({ enabled: false, keyId: '', codEnabled: true, codMaxAmount: 0 });
  const [paymentMethod, setPaymentMethod] = useState('cod');

  const [placing, setPlacing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const idempotencyRef = useRef(createWholesaleIdemKey());

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('wholesale:checkout.title') });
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

  const refreshScheduleAndCart = useCallback(async () => {
    try {
      const params = { method: deliveryMethod };
      if (activePincode) params.pincode = activePincode;
      const [sched, cartRes] = await Promise.all([
        get('/wholesale/schedule', { params }),
        get('/wholesale/cart', {
          params: { deliveryMethod, ...(activePincode ? { pincode: activePincode } : {}) },
        }),
      ]);
      setScheduleData(sched);
      setCartData(cartRes);
      setNotes((prev) => prev || cartRes.notes || '');
      idempotencyRef.current = createWholesaleIdemKey();
    } catch (err) {
      setSubmitError(errorText(err));
    }
  }, [activePincode, deliveryMethod, errorText]);

  useEffect(() => {
    if (!loadingInit) refreshScheduleAndCart();
  }, [loadingInit, refreshScheduleAndCart]);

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

  if (loadingInit) {
    return (
      <div className="container-page py-8">
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <Skeleton className="h-36 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  const cartItems = cartData?.items || [];
  if (!cartItems.length) {
    return (
      <div className="container-page py-12">
        <EmptyState
          Icon={ShoppingBag}
          title={t('wholesale:cart.empty')}
          message={t('wholesale:cart.emptyHint')}
          action={<Button as={Link} to="/wholesale">{t('wholesale:account.goToBulkCatalog')}</Button>}
        />
      </div>
    );
  }

  const summary = cartData?.summary || {};
  const grandTotal = summary.grandTotal ?? 0;
  const itemsTotal = summary.itemsTotal ?? 0;
  const crateDepositTotal = summary.crateDepositTotal ?? 0;
  const deliveryFee = summary.deliveryFee ?? 0;
  const hasCartIssues = Boolean(summary.hasIssues) || cartItems.some((i) => i.unavailable);
  const notServed = deliveryMethod === 'home_delivery' && scheduleData?.delivery?.code === 'PINCODE_NOT_SERVED';
  const batch = scheduleData?.batch || null;

  const codAllowed =
    paymentConfig.codEnabled !== false && (!paymentConfig.codMaxAmount || grandTotal <= paymentConfig.codMaxAmount);
  const onlineAllowed = Boolean(paymentConfig.enabled && paymentConfig.keyId);
  const upiAllowed = Boolean(paymentConfig.upi?.enabled);

  const canPlace =
    !placing &&
    !verifying &&
    cartItems.length > 0 &&
    !hasCartIssues &&
    !summary.belowMinOrder &&
    !scheduleData?.storeStatus?.ordersPaused &&
    scheduleData?.storeStatus?.acceptingOrders !== false &&
    !notServed &&
    Boolean(batch) &&
    (deliveryMethod === 'store_pickup' || Boolean(selectedAddressId)) &&
    ((paymentMethod === 'cod' && codAllowed) ||
      (paymentMethod === 'razorpay' && onlineAllowed) ||
      (paymentMethod === 'upi' && upiAllowed));

  const placeOrder = async () => {
    setSubmitError('');
    setPlacing(true);
    try {
      const res = await post('/orders', {
        orderType: 'wholesale',
        deliveryMethod,
        ...(deliveryMethod === 'home_delivery' ? { addressId: selectedAddressId } : {}),
        paymentMethod,
        notes: notes.trim(),
        idempotencyKey: idempotencyRef.current,
        customerLanguage: i18n.language === 'hi' ? 'hi' : 'en',
      });
      const order = res.order;

      if (paymentMethod === 'cod') {
        navigate(`/orders/${order.orderId}/success`, { replace: true, state: { order } });
        return;
      }
      if (paymentMethod === 'upi') {
        navigate(`/orders/${order.orderId}`, { replace: true });
        return;
      }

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
        const verifyRes = await post('/payments/verify', { orderId: order.orderId, ...payRes });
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

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold text-ink-900">{t('wholesale:checkout.title')}</h1>
        <Link to="/wholesale" className="text-sm font-bold text-brand-700 hover:underline">
          {t('wholesale:checkout.backToBulkCart')}
        </Link>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px] lg:items-start">
        <div className="space-y-6">
          {/* 1. Delivery Method */}
          <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-bold text-ink-900">{t('checkout:deliveryMethod')}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {storeSettings?.deliveryEnabled !== false && (
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('home_delivery')}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-xl border p-3.5 text-left transition',
                    deliveryMethod === 'home_delivery' ? 'border-brand-700 bg-brand-50/70' : 'border-ink-200 hover:border-ink-300',
                  )}
                >
                  <Truck className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-bold text-ink-900">{t('checkout:homeDelivery')}</span>
                    <span className="block text-xs text-ink-600">{t('checkout:homeDeliveryHint')}</span>
                  </span>
                </button>
              )}
              {storeSettings?.pickupEnabled !== false && (
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('store_pickup')}
                  className={cn(
                    'flex min-h-14 items-center gap-3 rounded-xl border p-3.5 text-left transition',
                    deliveryMethod === 'store_pickup' ? 'border-brand-700 bg-brand-50/70' : 'border-ink-200 hover:border-ink-300',
                  )}
                >
                  <Store className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-bold text-ink-900">{t('checkout:storePickup')}</span>
                    <span className="block text-xs text-ink-600">{storeSettings?.storeAddress || t('checkout:storePickupHint')}</span>
                  </span>
                </button>
              )}
            </div>
          </section>

          {/* 2. Delivery Address */}
          {deliveryMethod === 'home_delivery' && (
            <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-ink-900">{t('checkout:selectAddress')}</h2>
                {!addingAddress && (
                  <Button variant="ghost" size="sm" onClick={() => setAddingAddress(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t('checkout:addNewAddress')}
                  </Button>
                )}
              </div>

              {addingAddress ? (
                <div className="mt-4">
                  <AddressForm
                    submitting={addrSubmitting}
                    error={addrError}
                    onSubmit={handleSaveAddress}
                    onCancel={() => setAddingAddress(false)}
                  />
                </div>
              ) : addresses.length === 0 ? (
                <p className="mt-3 text-sm text-ink-600">{t('checkout:noAddresses')}</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {addresses.map((addr) => (
                    <label
                      key={addr.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition',
                        selectedAddressId === addr.id ? 'border-brand-700 bg-brand-50/60' : 'border-ink-200 hover:border-ink-300',
                      )}
                    >
                      <input
                        type="radio"
                        name="addressId"
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                        className="mt-1 h-4 w-4 text-brand-700"
                      />
                      <span className="text-sm">
                        <span className="font-bold text-ink-900">
                          {addr.name} · {addr.label}
                        </span>
                        <span className="block text-ink-600">
                          {addr.line1}, {addr.city} – <strong className="tabular">{addr.pincode}</strong>
                        </span>
                        <span className="block text-xs text-ink-500">{addr.phone}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {notServed && selectedAddress && (
                <p role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {t('checkout:pincodeNotServed', { pincode: selectedAddress.pincode })}
                </p>
              )}
            </section>
          )}

          {/* 3. Daily 5 PM Batch Schedule + Order Notes */}
          <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
              <CalendarClock className="h-5 w-5 text-brand-700" aria-hidden="true" />
              {t('wholesale:checkout.batchHeading')}
            </h2>
            {batch ? (
              <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50 p-3.5 text-sm">
                <p className="font-extrabold text-brand-900">
                  {t('wholesale:schedule.batchEstimate', { date: batch.date, label: batch.label })}
                </p>
                <p className="mt-1 text-xs text-ink-700">{t('wholesale:schedule.batchRuleHint')}</p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-red-700">{t('wholesale:checkout.batchUnavailable')}</p>
            )}

            <label className="mt-4 block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('wholesale:cart.notesLabel')}</span>
              <textarea
                rows={2}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('wholesale:cart.notesPlaceholder')}
                className="w-full rounded-xl border border-ink-200 p-3 text-sm"
              />
            </label>
          </section>

          {/* 4. Payment Method (Reuses COD / Razorpay only; postpaid disabled by policy) */}
          <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)]">
            <h2 className="text-lg font-bold text-ink-900">{t('checkout:paymentMethod')}</h2>
            <p className="mt-1 text-xs text-ink-600">{t('wholesale:account.paymentTermsNote')}</p>
            <div className="mt-3 space-y-2.5">
              {upiAllowed && (
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition',
                    paymentMethod === 'upi' ? 'border-brand-700 bg-brand-50/70' : 'border-ink-200',
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={paymentMethod === 'upi'}
                    onChange={() => setPaymentMethod('upi')}
                    className="h-4 w-4 text-brand-700"
                  />
                  <QrCode className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  <span className="text-sm">
                    <span className="block font-bold text-ink-900">{t('checkout:payment.upi')}</span>
                    <span className="block text-xs text-ink-600">{t('checkout:payment.upiHint')}</span>
                  </span>
                </label>
              )}
              {onlineAllowed && (
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition',
                    paymentMethod === 'razorpay' ? 'border-brand-700 bg-brand-50/70' : 'border-ink-200',
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={paymentMethod === 'razorpay'}
                    onChange={() => setPaymentMethod('razorpay')}
                    className="h-4 w-4 text-brand-700"
                  />
                  <CreditCard className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  <span className="text-sm font-bold text-ink-900">{t('checkout:payOnline')}</span>
                </label>
              )}
              {paymentConfig.codEnabled !== false && (
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition',
                    paymentMethod === 'cod' ? 'border-brand-700 bg-brand-50/70' : 'border-ink-200',
                    !codAllowed && 'opacity-50',
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={paymentMethod === 'cod'}
                    disabled={!codAllowed}
                    onChange={() => setPaymentMethod('cod')}
                    className="h-4 w-4 text-brand-700"
                  />
                  <Wallet className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  <span className="text-sm">
                    <span className="block font-bold text-ink-900">{t('checkout:payCod')}</span>
                    {!codAllowed && paymentConfig.codMaxAmount > 0 && (
                      <span className="block text-xs text-red-700">
                        {t('checkout:codMaxHint', { max: formatPrice(paymentConfig.codMaxAmount) })}
                      </span>
                    )}
                  </span>
                </label>
              )}
            </div>
          </section>
        </div>

        {/* Sticky Order Summary */}
        <aside className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)] lg:sticky lg:top-24">
          <h2 className="text-lg font-extrabold text-ink-900">{t('checkout:orderSummary')}</h2>
          <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto border-b border-ink-100 pb-3 text-sm">
            {cartItems.map((it) => (
              <li key={it.variantId} className="flex justify-between gap-2">
                <span className="text-ink-700">
                  {it.name} <span className="text-xs text-ink-500">({it.qty} × {it.sellingUnit || it.label})</span>
                </span>
                <span className="shrink-0 font-bold text-ink-900 tabular">{formatPrice(it.lineTotal)}</span>
              </li>
            ))}
          </ul>

          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between text-ink-600">
              <dt>{t('checkout:itemsTotal')}</dt>
              <dd className="font-semibold text-ink-900 tabular">{formatPrice(itemsTotal)}</dd>
            </div>
            {crateDepositTotal > 0 && (
              <div className="flex justify-between text-ink-600">
                <dt>{t('wholesale:cart.crateDepositTotal')}</dt>
                <dd className="font-semibold text-ink-900 tabular">{formatPrice(crateDepositTotal)}</dd>
              </div>
            )}
            <div className="flex justify-between text-ink-600">
              <dt>{t('checkout:deliveryFee')}</dt>
              <dd className="font-semibold text-ink-900 tabular">
                {deliveryFee === 0 ? t('common:free') : formatPrice(deliveryFee)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-ink-100 pt-2.5 text-base font-extrabold text-ink-900">
              <dt>{t('checkout:grandTotal')}</dt>
              <dd className="tabular">{formatPrice(grandTotal)}</dd>
            </div>
          </dl>

          {submitError && (
            <p role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {submitError}
            </p>
          )}

          <Button size="lg" className="mt-4 w-full" disabled={!canPlace} loading={placing || verifying} onClick={placeOrder}>
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {verifying ? t('checkout:verifyingPayment') : t('wholesale:checkout.placeBulkOrder')}
          </Button>
        </aside>
      </div>
    </div>
  );
}
