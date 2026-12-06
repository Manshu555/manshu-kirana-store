import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowLeft, CreditCard, KeyRound, MessageCircle, RefreshCw, XCircle } from 'lucide-react';
import { get, post, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { buildOrderWhatsappUrl } from '../../utils/whatsappLinks.js';
import { fetchServerCart, openCart } from '../cart/cartSlice.js';
import { openRazorpayCheckout } from '../checkout/razorpay.js';
import { UpiPaymentStatus, UpiPayPanel } from './UpiPayPanel.jsx';

const CANCEL_REASONS = ['changed_mind', 'ordered_by_mistake', 'delivery_slot_unsuitable', 'want_to_change_items', 'other'];

export default function OrderDetailPage() {
  const { orderId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { t, i18n } = useTranslation('orders');
  const errorText = useErrorText();
  const user = useSelector((s) => s.auth.user);
  const storeSettings = useSelector((s) => s.store.settings);

  const [state, setState] = useState({ status: 'loading', order: null, error: null });
  const [notice, setNotice] = useState(location.state?.paymentNotice || '');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState('changed_mind');
  const [reasonNote, setReasonNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelErr, setCancelErr] = useState('');

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.order ? 'ready' : 'loading', error: null }));
    try {
      const res = await get(`/orders/${orderId}`);
      setState({ status: 'ready', order: res.order, error: null });
    } catch (err) {
      setState({ status: 'error', order: null, error: err });
    }
  }, [orderId]);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('detail.title', { orderId }) });
    load();
  }, [t, orderId, load]);

  const handleCancel = async (e) => {
    e.preventDefault();
    setCancelErr('');
    setBusy(true);
    try {
      const res = await post(`/orders/${orderId}/cancel`, { reasonCode, reasonNote: reasonNote.trim() });
      setState({ status: 'ready', order: res.order, error: null });
      setCancelOpen(false);
    } catch (err) {
      setCancelErr(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRetryPayment = async () => {
    setNotice('');
    setBusy(true);
    try {
      const initRes = await post(`/orders/${orderId}/retry-payment`, {});
      const payRes = await openRazorpayCheckout({
        keyId: initRes.keyId,
        razorpayOrderId: initRes.razorpayOrderId,
        amountPaise: initRes.amountPaise,
        storeName: storeSettings?.storeName,
        prefill: { name: user?.name || '', email: user?.email || '', contact: user?.phone || '' },
      });
      const verifyRes = await post('/payments/verify', { orderId, ...payRes });
      navigate(`/orders/${orderId}/success`, {
        replace: true,
        state: { order: verifyRes.order, lateCaptureRefunded: verifyRes.lateCaptureRefunded },
      });
    } catch (err) {
      setNotice(err?.code === 'PAYMENT_DISMISSED' ? t('payment:dismissed') : errorText(err));
      load();
    } finally {
      setBusy(false);
    }
  };

  const handleBuyAgain = async () => {
    if (!state.order) return;
    setBusy(true);
    try {
      if (state.order.orderType === 'wholesale') {
        for (const it of state.order.items || []) {
          await post('/wholesale/cart/items', { variantId: it.variantId, qty: it.qty }).catch(() => null);
        }
        navigate('/wholesale');
        return;
      }
      await put('/cart', {
        items: state.order.items.map((it) => ({ variantId: it.variantId, qty: it.qty })),
      });
      await dispatch(fetchServerCart());
      dispatch(openCart());
    } finally {
      setBusy(false);
    }
  };

  if (state.status === 'loading') {
    return (
      <div className="container-page py-8">
        <Skeleton className="mx-auto h-72 max-w-2xl rounded-3xl" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="container-page py-8">
        <ErrorState message={errorText(state.error)} onRetry={load} />
      </div>
    );
  }

  const o = state.order;
  if (!o) return null;
  const isHi = i18n.language === 'hi';
  const dateFmt = new Intl.DateTimeFormat(isHi ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });
  const waUrl = buildOrderWhatsappUrl({
    storeWhatsapp: storeSettings?.whatsappNumber,
    order: o,
    language: i18n.language,
  });

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <Link to="/orders" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('detail.backToOrders')}
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold text-ink-900 tabular">{t('detail.title', { orderId: o.orderId })}</h1>
              {o.orderType === 'wholesale' && (
                <span className="rounded-full bg-saffron-100 px-2.5 py-0.5 text-xs font-extrabold text-ink-900">
                  {t('wholesale:badgeLabel')}
                </span>
              )}
            </div>
            <p className="text-sm text-ink-600">{t('detail.placedAt', { date: dateFmt.format(new Date(o.createdAt)) })}</p>
          </div>
          <span className="rounded-full bg-brand-100 px-3 py-1 text-sm font-extrabold text-brand-800">
            {t(`statuses.${o.status}`)}
          </span>
        </div>

        {notice && (
          <p role="alert" className="flex items-start gap-2 rounded-2xl border border-saffron-300 bg-saffron-50 p-4 text-sm font-semibold text-ink-900">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </p>
        )}

        {o.status === 'pending_payment' && o.payment?.method === 'razorpay' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-saffron-300 bg-saffron-50 p-4">
            <p className="text-sm font-bold text-ink-900">{t('statuses.pending_payment')}</p>
            <Button onClick={handleRetryPayment} loading={busy}>
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              {t('detail.retryPayment')}
            </Button>
          </div>
        )}

        {o.status === 'pending_payment' && o.payment?.method === 'upi' && (
          <UpiPayPanel
            order={o}
            onUpdated={(next) => (next ? setState({ status: 'ready', order: next, error: null }) : load())}
          />
        )}
        <UpiPaymentStatus order={o} />

        {o.deliveryOtp?.code && (
          <section
            data-testid="detail-delivery-otp"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-brand-200 bg-brand-50 p-4"
          >
            <div className="flex items-start gap-2.5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-brand-900">{t('deliveryOtp.title')}</h2>
                <p className="mt-0.5 text-xs text-brand-800">{t('deliveryOtp.hint')}</p>
              </div>
            </div>
            <span className="rounded-xl border border-brand-300 bg-white px-4 py-2 text-2xl font-black tracking-[0.25em] text-brand-900 tabular">
              {o.deliveryOtp.code}
            </span>
          </section>
        )}

        {o.deliveryOtp?.verified && (
          <p className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-bold text-brand-800">
            {t('deliveryOtp.verified')}
          </p>
        )}

        {o.refund?.status && o.refund.status !== 'not_applicable' && (
          <section className="rounded-2xl border border-ink-200 bg-white p-4">
            <h2 className="font-bold text-ink-900">{t('detail.refundTitle')}</h2>
            <p className="mt-1 text-sm font-semibold text-brand-800">
              {t(`detail.refundStatuses.${o.refund.status}`, { ref: o.refund.reference || '—' })}
            </p>
            {o.refund.confirmedVia === 'admin_manual_confirmation' && (
              <p className="mt-1 text-xs text-ink-600">{t('detail.refundManualNote')}</p>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)]">
          <div className="grid gap-4 sm:grid-cols-2 text-sm">
            <div>
              <h2 className="font-bold text-ink-900">
                {t(o.deliveryMethod === 'store_pickup' ? 'detail.pickupLocation' : 'detail.deliveryAddress')}
              </h2>
              {o.deliveryMethod === 'store_pickup' ? (
                <p className="mt-1 text-ink-700">{o.pickupDetails?.address}</p>
              ) : (
                <p className="mt-1 text-ink-700">
                  {o.shippingAddress?.name} ({o.shippingAddress?.phone})<br />
                  {o.shippingAddress?.line1}, {o.shippingAddress?.city} – {o.shippingAddress?.pincode}
                </p>
              )}
            </div>
            <div>
              <h2 className="font-bold text-ink-900">{t('detail.slot')}</h2>
              <p className="mt-1 text-ink-700">
                {o.deliverySlot?.date} · {o.deliverySlot?.label}
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="font-bold text-ink-900">{t('detail.itemsTitle')}</h2>
          <ul className="mt-2 divide-y divide-ink-100 text-sm">
            {(o.items || []).map((it) => (
              <li key={it.variantId} className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-semibold text-ink-900">{isHi && it.nameHi ? it.nameHi : it.name}</p>
                  <p className="text-xs text-ink-600">{isHi && it.qtyLabelHi ? it.qtyLabelHi : it.qtyLabel}</p>
                </div>
                <span className="font-bold tabular">{formatPrice(it.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1.5 border-t border-ink-100 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink-600">{t('detail.itemsTotal')}</dt>
              <dd className="tabular">{formatPrice(o.pricing?.itemsTotal)}</dd>
            </div>
            {o.pricing?.crateDepositTotal > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-600">{t('wholesale:cart.crateDepositTotal')}</dt>
                <dd className="tabular">{formatPrice(o.pricing.crateDepositTotal)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-ink-600">{t('detail.deliveryFee')}</dt>
              <dd className="tabular">{formatPrice(o.pricing?.deliveryFee)}</dd>
            </div>
            <div className="flex justify-between text-base font-extrabold">
              <dt>{t('detail.grandTotal')}</dt>
              <dd className="tabular">{formatPrice(o.pricing?.grandTotal)}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)]">
          <h2 className="font-bold text-ink-900">{t('detail.timelineTitle')}</h2>
          <ul className="mt-2 space-y-2 text-xs text-ink-700">
            {(o.statusHistory || []).map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 rounded-lg bg-surface px-3 py-2">
                <span className="font-semibold">{t(`statuses.${h.status}`)}</span>
                <span className="text-ink-500">{h.at ? dateFmt.format(new Date(h.at)) : ''}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="flex flex-wrap gap-3">
          {waUrl && (
            <Button as="a" href={waUrl} target="_blank" rel="noopener noreferrer" variant="secondary">
              <MessageCircle className="h-4 w-4 text-brand-700" aria-hidden="true" />
              {t('detail.sendWhatsapp')}
            </Button>
          )}
          <Button variant="secondary" loading={busy} onClick={handleBuyAgain}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t('buyAgain')}
          </Button>
          {o.canCancel && (
            <Button variant="secondary" onClick={() => setCancelOpen(true)}>
              <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
              {t('detail.cancelBtn')}
            </Button>
          )}
        </div>
      </div>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title={t('detail.cancelTitle')}>
        <form onSubmit={handleCancel} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('detail.cancelReason')}</span>
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
            >
              {CANCEL_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`detail.cancelReasons.${r}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('detail.cancelNote')}</span>
            <textarea
              rows={2}
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value)}
              required={reasonCode === 'other'}
              className="w-full rounded-xl border border-ink-200 p-3 text-sm"
            />
          </label>
          {cancelErr && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
              {cancelErr}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={busy}>
              {t('detail.cancelConfirm')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
