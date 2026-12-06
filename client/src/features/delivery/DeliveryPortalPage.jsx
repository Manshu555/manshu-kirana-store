import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  MapPin,
  PackageCheck,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Truck,
  User as UserIcon,
} from 'lucide-react';
import { get, post } from '../../api/client.js';
import { LanguageSwitcher } from '../../components/prefs/LanguageSwitcher.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { logoutUser } from '../auth/authSlice.js';

function mapsUrlFor(addr) {
  const c = addr?.coordinates;
  if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
  }
  const q = [addr?.line1, addr?.city, addr?.pincode].filter(Boolean).join(', ');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
}

function UpiQrModal({ order, upiConfig, busy, error, onClose, onConfirm }) {
  const { t } = useTranslation('driver');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [refNote, setRefNote] = useState('');

  useEffect(() => {
    setRefNote('');
    if (!order?.upiUri) {
      setQrDataUrl('');
      return;
    }
    let alive = true;
    QRCode.toDataURL(order.upiUri, { width: 280, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => alive && setQrDataUrl(url))
      .catch(() => alive && setQrDataUrl(''));
    return () => {
      alive = false;
    };
  }, [order?.id, order?.upiUri]);

  if (!order) return null;
  const amountDue = order.payment?.amountDuePaise ?? order.pricing?.grandTotal ?? 0;
  const hasQr = Boolean(qrDataUrl || upiConfig?.upiQrUrl);

  return (
    <Modal open={Boolean(order)} onClose={onClose} title={t('portal.qrModalTitle')} className="sm:max-w-md">
      <div className="space-y-4">
        <div className="rounded-2xl bg-brand-50 px-4 py-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">{order.orderId}</p>
          <p className="mt-0.5 text-xs text-ink-600">{t('portal.qrPayAmount')}</p>
          <p className="text-3xl font-extrabold text-brand-900 tabular">{formatPrice(amountDue)}</p>
        </div>

        {hasQr ? (
          <div className="flex flex-col items-center rounded-2xl border border-ink-200 bg-white p-4 text-center">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt={`UPI QR ${order.orderId}`} className="h-60 w-60 rounded-xl border border-ink-100 object-contain" />
            ) : (
              <img src={upiConfig.upiQrUrl} alt={t('portal.qrModalTitle')} className="h-60 w-60 rounded-xl border border-ink-100 object-contain" />
            )}
            {upiConfig?.upiPayeeName && (
              <p className="mt-2 text-sm font-bold text-ink-900">
                {t('portal.qrPayeeLabel')}: {upiConfig.upiPayeeName}
              </p>
            )}
            {upiConfig?.upiId && (
              <p className="text-xs font-semibold text-ink-600">
                {t('portal.qrUpiIdLabel')}: <span className="font-mono text-ink-900">{upiConfig.upiId}</span>
              </p>
            )}
            <p className="mt-2 text-xs text-ink-600">{t('portal.qrHint')}</p>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-2xl border border-saffron-300 bg-saffron-50 p-3.5 text-sm text-ink-900">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-saffron-700" aria-hidden="true" />
            <span>{t('portal.qrMissing')}</span>
          </div>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('portal.qrRefLabel')}</span>
          <input
            type="text"
            maxLength={120}
            value={refNote}
            onChange={(e) => setRefNote(e.target.value)}
            placeholder={t('portal.qrRefPlaceholder')}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="secondary" className="sm:flex-1" onClick={onClose} disabled={busy}>
            {t('fail.cancel')}
          </Button>
          <Button
            type="button"
            className="sm:flex-[2]"
            loading={busy}
            disabled={!hasQr}
            onClick={() => onConfirm(order, refNote.trim())}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {t('portal.qrConfirmBtn')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default function DeliveryPortalPage() {
  const { t, i18n } = useTranslation('driver');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);
  const storeSettings = useSelector((s) => s.store.settings);

  const [state, setState] = useState({ status: 'loading', items: [], upiConfig: null, error: null });
  const [busyId, setBusyId] = useState(null);
  const [cashOrder, setCashOrder] = useState(null);
  const [qrOrder, setQrOrder] = useState(null);
  const [otpOrder, setOtpOrder] = useState(null);
  const [otpValue, setOtpValue] = useState('');
  const [modalError, setModalError] = useState('');
  const [bannerNotice, setBannerNotice] = useState('');

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.items.length ? 'ready' : 'loading', error: null }));
    try {
      const res = await get('/delivery-boy/orders');
      setState({ status: 'ready', items: res.items || [], upiConfig: res.upiConfig || null, error: null });
    } catch (err) {
      setState((s) => ({ ...s, status: 'error', error: err }));
    }
  }, []);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('portal.title') });
    load();
  }, [t, load]);

  const startDelivery = async (order) => {
    setBusyId(order.orderId);
    setBannerNotice('');
    try {
      await post(`/delivery-boy/orders/${order.orderId}/out-for-delivery`, {});
      setBannerNotice(t('portal.toastStarted', { orderId: order.orderId }));
      await load();
    } catch (err) {
      setBannerNotice(errorText(err));
    } finally {
      setBusyId(null);
    }
  };

  const deliverOrder = async (order, paymentMode, collectionNote = '', otp = '') => {
    setBusyId(order.orderId);
    setModalError('');
    setBannerNotice('');
    try {
      await post(`/delivery-boy/orders/${order.orderId}/deliver`, {
        ...(paymentMode ? { paymentMode } : {}),
        ...(collectionNote ? { collectionNote } : {}),
        ...(otp ? { otp } : {}),
      });
      setCashOrder(null);
      setQrOrder(null);
      setOtpOrder(null);
      setOtpValue('');
      setBannerNotice(t('portal.toastDelivered', { orderId: order.orderId }));
      await load();
    } catch (err) {
      const msg = errorText(err);
      if (cashOrder || qrOrder || otpOrder) setModalError(msg);
      else setBannerNotice(msg);
    } finally {
      setBusyId(null);
    }
  };

  const activeOrders = state.items.filter((o) => o.status !== 'Delivered');
  const deliveredOrders = state.items.filter((o) => o.status === 'Delivered');
  const isHi = i18n.language === 'hi';

  const logout = async () => {
    await dispatch(logoutUser({}));
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-surface pb-10">
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="container-page flex min-h-16 flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-700 text-white">
              <Truck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-base font-extrabold text-ink-900 sm:text-lg">{t('portal.title')}</h1>
              <p className="text-xs text-ink-600">{storeSettings?.storeName || 'Manshu Kirana Store'} · {user?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageSwitcher />
            <Button variant="secondary" size="sm" onClick={load}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('refresh')}</span>
            </Button>
            <Button as={Link} to="/account" variant="ghost" size="sm">
              <UserIcon className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('portal.backToAccount')}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={logout}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('portal.logout')}</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container-page mt-5 max-w-3xl space-y-5">
        <div className="flex items-start gap-2.5 rounded-2xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-sm text-brand-900">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">{t('portal.subtitle')}</p>
            <p className="text-xs text-brand-800">{t('portal.adminOnlyPackNote')}</p>
          </div>
        </div>

        {bannerNotice && (
          <p role="status" className="rounded-2xl border border-brand-300 bg-white px-4 py-3 text-sm font-semibold text-ink-900 shadow-sm">
            {bannerNotice}
          </p>
        )}

        {state.status === 'loading' && !state.items.length && (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <Skeleton key={n} className="h-44 rounded-3xl" />
            ))}
          </div>
        )}

        {state.status === 'error' && <ErrorState message={errorText(state.error)} onRetry={load} />}

        {state.status === 'ready' && activeOrders.length === 0 && (
          <EmptyState icon={PackageCheck} title={t('portal.emptyTitle')} message={t('portal.emptyMessage')} />
        )}

        {activeOrders.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-ink-900">
              {t('portal.activeHeading', { count: activeOrders.length })}
            </h2>
            {activeOrders.map((o) => {
              const due = o.payment?.amountDuePaise ?? 0;
              const isBusy = busyId === o.orderId;
              const mapHref = mapsUrlFor(o.shippingAddress);
              return (
                <article key={o.id} className="rounded-3xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)] sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-ink-900 tabular">{o.orderId}</span>
                        <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800">
                          {t(`orders:statuses.${o.status}`)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {o.deliverySlot?.date} · {o.deliverySlot?.label} · {t('portal.itemsSummary', { count: o.items?.length || 0 })}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-3 py-1 text-sm font-extrabold tabular',
                        due > 0 ? 'bg-saffron-100 text-ink-900' : 'bg-brand-50 text-brand-800',
                      )}
                    >
                      {due > 0 ? t('portal.collectBadge', { amount: formatPrice(due) }) : t('portal.paidOnlineBadge')}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5 rounded-2xl bg-surface p-3 text-sm">
                    <p className="font-bold text-ink-900">{o.customer?.name}</p>
                    {o.customer?.phone && (
                      <p>
                        <a
                          href={`tel:${o.customer.phone}`}
                          className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-700 hover:underline"
                        >
                          <Phone className="h-4 w-4" aria-hidden="true" />
                          {o.customer.phone}
                        </a>
                      </p>
                    )}
                    {o.shippingAddress && (
                      <p className="flex items-start gap-1.5 text-ink-700">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
                        <span>
                          {o.shippingAddress.line1}
                          {o.shippingAddress.landmark ? ` (${o.shippingAddress.landmark})` : ''}, {o.shippingAddress.city} – {o.shippingAddress.pincode}
                        </span>
                      </p>
                    )}
                    {mapHref && (
                      <p>
                        <a
                          href={mapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
                        >
                          <ExternalLink className="h-4 w-4" aria-hidden="true" />
                          {t('portal.maps')}
                        </a>
                      </p>
                    )}
                  </div>

                  <div className="mt-3 text-xs text-ink-600">
                    {(o.items || []).map((it, idx) => (
                      <span key={idx}>
                        {idx > 0 ? ' · ' : ''}
                        {isHi && it.nameHi ? it.nameHi : it.name} ({isHi && it.qtyLabelHi ? it.qtyLabelHi : it.qtyLabel})
                      </span>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {o.status === 'Packed' && (
                      <Button variant="secondary" loading={isBusy} onClick={() => startDelivery(o)}>
                        <Truck className="h-4 w-4" aria-hidden="true" />
                        {t('portal.startDelivery')}
                      </Button>
                    )}

                    {due > 0 ? (
                      <>
                        <Button
                          loading={isBusy}
                          onClick={() => {
                            setModalError('');
                            setCashOrder(o);
                          }}
                        >
                          <Banknote className="h-4 w-4" aria-hidden="true" />
                          {t('portal.collectCashBtn', { amount: formatPrice(due) })}
                        </Button>
                        <Button
                          variant="secondary"
                          loading={isBusy}
                          onClick={() => {
                            setModalError('');
                            setQrOrder(o);
                          }}
                        >
                          <QrCode className="h-4 w-4 text-brand-700" aria-hidden="true" />
                          {t('portal.showQrBtn')}
                        </Button>
                      </>
                    ) : o.requiresOtp ? (
                      <Button
                        loading={isBusy}
                        onClick={() => {
                          setModalError('');
                          setOtpValue('');
                          setOtpOrder(o);
                        }}
                      >
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                        {t('portal.verifyOtpBtn')}
                      </Button>
                    ) : (
                      <Button loading={isBusy} onClick={() => deliverOrder(o, null)}>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        {t('portal.markDeliveredPaidBtn')}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {deliveredOrders.length > 0 && (
          <section className="space-y-2.5 pt-2">
            <h2 className="text-base font-extrabold text-ink-900">{t('portal.completedHeading')}</h2>
            <div className="space-y-2">
              {deliveredOrders.map((o) => {
                const badge =
                  o.payment?.collectionMethod === 'upi_qr'
                    ? t('portal.collectedQrBadge')
                    : o.payment?.collectionMethod === 'cash'
                      ? t('portal.collectedCashBadge')
                      : t('portal.collectedOnlineBadge');
                return (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink-100 bg-white px-4 py-3 text-sm">
                    <div>
                      <span className="font-bold text-ink-900 tabular">{o.orderId}</span>{' '}
                      <span className="text-ink-600">· {o.customer?.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-800">{badge}</span>
                      <span className="font-extrabold tabular text-ink-900">{formatPrice(o.pricing?.grandTotal)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      <Modal
        open={Boolean(cashOrder)}
        onClose={() => setCashOrder(null)}
        title={t('portal.cashConfirmTitle')}
        className="sm:max-w-md"
      >
        {cashOrder && (
          <div className="space-y-4">
            <p className="text-sm text-ink-700">
              {t('portal.cashConfirmBody', {
                orderId: cashOrder.orderId,
                name: cashOrder.customer?.name || '',
                amount: formatPrice(cashOrder.payment?.amountDuePaise ?? cashOrder.pricing?.grandTotal),
              })}
            </p>
            {modalError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                {modalError}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setCashOrder(null)}>
                {t('fail.cancel')}
              </Button>
              <Button
                type="button"
                className="flex-[2]"
                loading={busyId === cashOrder.orderId}
                onClick={() => deliverOrder(cashOrder, 'cash')}
              >
                <Banknote className="h-4 w-4" aria-hidden="true" />
                {t('portal.cashConfirmBtn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <UpiQrModal
        order={qrOrder}
        upiConfig={state.upiConfig}
        busy={Boolean(qrOrder && busyId === qrOrder.orderId)}
        error={modalError}
        onClose={() => setQrOrder(null)}
        onConfirm={(ord, note) => deliverOrder(ord, 'upi_qr', note)}
      />

      <Modal
        open={Boolean(otpOrder)}
        onClose={() => {
          setOtpOrder(null);
          setOtpValue('');
          setModalError('');
        }}
        title={t('portal.otpModalTitle')}
        className="sm:max-w-md"
      >
        {otpOrder && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              deliverOrder(otpOrder, null, '', otpValue.trim());
            }}
          >
            <p className="text-sm text-ink-700">
              {t('portal.otpModalBody', {
                orderId: otpOrder.orderId,
                name: otpOrder.customer?.name || '',
              })}
            </p>
            <div>
              <label htmlFor="delivery-otp-input" className="mb-1 block text-xs font-bold text-ink-700">
                {t('portal.otpInputLabel')}
              </label>
              <input
                id="delivery-otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={4}
                pattern="[0-9]{4}"
                required
                value={otpValue}
                onChange={(e) => setOtpValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={t('portal.otpPlaceholder')}
                className="min-h-11 w-full rounded-xl border-2 border-brand-400 px-3 py-2 text-center text-2xl font-black tracking-[0.35em] text-ink-900 tabular focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            {modalError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                {modalError}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setOtpOrder(null);
                  setOtpValue('');
                  setModalError('');
                }}
              >
                {t('fail.cancel')}
              </Button>
              <Button
                type="submit"
                className="flex-[2]"
                disabled={otpValue.trim().length !== 4}
                loading={busyId === otpOrder.orderId}
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {t('portal.otpConfirmBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
