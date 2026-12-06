import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, ClipboardList, MessageCircle, QrCode, Search, Truck, Wallet, XCircle } from 'lucide-react';
import { get, patch, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { formatAdminStock } from './rupees.js';

const ALL_STATUSES = ['pending_payment', 'Pending', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'];
const ADMIN_NEXT_STATUS = {
  Pending: { to: 'Confirmed', labelKey: 'orders.actions.confirm' },
  Confirmed: { to: 'Packed', labelKey: 'orders.actions.pack' },
};
const CANCELLABLE = new Set(['Pending', 'Confirmed', 'Packed', 'Out for Delivery']);
const WA_STATUSES = new Set(['Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled']);
const ADMIN_REASONS = [
  'out_of_stock',
  'outside_delivery_area',
  'store_closed',
  'customer_unreachable',
  'delivery_failed',
  'suspected_fraud',
  'customer_request',
  'other',
];

function StatusBadge({ status, t }) {
  const cls =
    status === 'Delivered'
      ? 'bg-brand-100 text-brand-800'
      : status === 'Cancelled'
        ? 'bg-red-100 text-red-800'
        : status === 'pending_payment'
          ? 'bg-ink-100 text-ink-700'
          : 'bg-saffron-100 text-ink-900';
  return <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', cls)}>{t(`orders.statuses.${status}`)}</span>;
}

function CancelOrderModal({ order, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [reasonCode, setReasonCode] = useState('out_of_stock');
  const [reasonNote, setReasonNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    setReasonNote('');
    setReasonCode(order?.status === 'Out for Delivery' ? 'customer_unreachable' : 'out_of_stock');
  }, [order?.id]);

  if (!order) return null;
  const allowedReasons =
    order.status === 'Out for Delivery' ? ['customer_unreachable', 'delivery_failed'] : ADMIN_REASONS;

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      await post(`/admin/orders/${order.orderId}/cancel`, { reasonCode, reasonNote: reasonNote.trim() });
      toast(t('orders.toast.cancelled'));
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(order)} onClose={onClose} title={t('orders.cancelModal.title', { orderId: order.orderId })}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('orders.cancelModal.reason')}</span>
          <select
            value={reasonCode}
            onChange={(e) => setReasonCode(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
          >
            {allowedReasons.map((r) => (
              <option key={r} value={r}>
                {t(`orders.cancelModal.reasons.${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('orders.cancelModal.note')}</span>
          <textarea
            rows={2}
            value={reasonNote}
            onChange={(e) => setReasonNote(e.target.value)}
            required={reasonCode === 'other'}
            className="w-full rounded-xl border border-ink-200 p-3 text-sm"
          />
        </label>
        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('orders.cancelModal.confirm')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const UPI_UTR_RE = /^\d{12}$/;

/** UPI chip: where a direct-UPI order's payment stands. */
function UpiChip({ order, t }) {
  const v = order.payment?.upi?.verification;
  if (order.payment?.method !== 'upi' || !v) return null;
  const cls =
    v === 'verified'
      ? 'bg-brand-100 text-brand-800'
      : v === 'submitted'
        ? 'bg-saffron-200 text-ink-900'
        : v === 'rejected'
          ? 'bg-red-100 text-red-800'
          : 'bg-ink-100 text-ink-700';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold', cls)}>
      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
      {t(`orders.upi.states.${v}`)}
    </span>
  );
}

/** Confirm a UPI payment after checking it in the shop's UPI / bank app, or reject it (cancels the order). */
function UpiReviewModal({ target, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [utr, setUtr] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const order = target?.order;
  const mode = target?.mode;

  useEffect(() => {
    setErr('');
    setUtr('');
    setReason('');
  }, [order?.id, mode]);

  if (!order) return null;
  const knownUtr = order.payment?.upi?.utr || '';
  const utrOk = knownUtr || !utr || UPI_UTR_RE.test(utr);

  const submit = async (e) => {
    e.preventDefault();
    if (!utrOk) return;
    setErr('');
    setSaving(true);
    try {
      if (mode === 'verify') {
        await post(`/admin/orders/${order.orderId}/upi/verify`, knownUtr ? {} : { utr });
        toast(t('orders.upi.toastVerified'));
      } else {
        await post(`/admin/orders/${order.orderId}/upi/reject`, { reason: reason.trim() });
        toast(t('orders.upi.toastRejected'));
      }
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      title={t(mode === 'verify' ? 'orders.upi.verifyTitle' : 'orders.upi.rejectTitle', { orderId: order.orderId })}
    >
      <form onSubmit={submit} className="space-y-4 text-sm">
        <div className="rounded-xl bg-surface p-3">
          <p>
            {t('orders.upi.amount')}: <span className="font-extrabold tabular text-ink-900">{formatPrice(order.pricing?.grandTotal)}</span>
          </p>
          <p className="mt-1">
            {t('orders.upi.utr')}:{' '}
            <span className="font-mono font-bold text-ink-900">{knownUtr || t('orders.upi.noUtr')}</span>
          </p>
        </div>
        {mode === 'verify' ? (
          <>
            <p className="text-ink-700">{t('orders.upi.verifyHelp')}</p>
            {!knownUtr && (
              <label className="block">
                <span className="mb-1 block font-semibold text-ink-700">{t('orders.upi.utrOptional')}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  aria-invalid={!utrOk}
                  className="min-h-11 w-full rounded-xl border border-ink-200 px-3 font-mono"
                />
                {!utrOk && <span className="mt-1 block text-xs font-semibold text-red-700">{t('orders.upi.utrInvalid')}</span>}
              </label>
            )}
          </>
        ) : (
          <>
            <p className="text-ink-700">{t('orders.upi.rejectHelp')}</p>
            <label className="block">
              <span className="mb-1 block font-semibold text-ink-700">{t('orders.upi.rejectReason')}</span>
              <input
                type="text"
                maxLength={200}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3"
              />
            </label>
          </>
        )}
        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t(mode === 'verify' ? 'orders.upi.verifyConfirm' : 'orders.upi.rejectConfirm')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ManualRefundModal({ order, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    setReference('');
    setNote('');
    setConfirmed(false);
  }, [order?.id]);

  if (!order) return null;

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      await post(`/admin/orders/${order.orderId}/refund/manual`, {
        reference: reference.trim(),
        note: note.trim(),
        confirmed,
      });
      toast(t('orders.toast.manualRefundSaved'));
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(order)} onClose={onClose} title={t('orders.manualRefundModal.title', { orderId: order.orderId })}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-ink-600">{t('orders.manualRefundModal.hint')}</p>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('orders.manualRefundModal.reference')} *</span>
          <input
            type="text"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            required
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('orders.manualRefundModal.note')}</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>
        <label className="inline-flex min-h-11 cursor-pointer items-start gap-2 text-sm font-semibold text-ink-800">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            required
            className="mt-1 h-5 w-5 shrink-0 accent-brand-700"
          />
          <span>{t('orders.manualRefundModal.confirmBox', { amount: formatPrice(order.pricing?.grandTotal) })}</span>
        </label>
        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('orders.manualRefundModal.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function OrderDetailModal({ order, onClose }) {
  const { t, i18n } = useTranslation('admin');
  if (!order) return null;
  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });
  return (
    <Modal open={Boolean(order)} onClose={onClose} title={t('orders.detail.title', { orderId: order.orderId })} className="sm:max-w-2xl">
      <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1 text-sm">
        <div className="grid gap-3 rounded-2xl border border-ink-200 bg-surface p-3 sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold text-ink-500">{t('orders.detail.customer')}</p>
            <p className="font-bold text-ink-900">{order.shippingAddress?.name || order.customer?.name}</p>
            <p className="text-ink-700">{order.shippingAddress?.phone || order.customer?.phone}</p>
            {order.shippingAddress && (
              <p className="mt-1 text-xs text-ink-600">
                {order.shippingAddress.line1}, {order.shippingAddress.city} – {order.shippingAddress.pincode}
              </p>
            )}
          </div>
          <div>
            <p className="text-xs font-bold text-ink-500">{t('orders.detail.slot')}</p>
            <p className="font-bold text-ink-900">
              {t(order.deliveryMethod === 'store_pickup' ? 'orders.detail.methodPickup' : 'orders.detail.methodDelivery')}
            </p>
            <p className="text-ink-700">
              {order.deliverySlot?.date} · {order.deliverySlot?.label}
            </p>
            <p className="mt-1 font-bold text-ink-900 tabular">
              {order.payment?.method === 'cod'
                ? t('orders.detail.codLabel')
                : order.payment?.method === 'upi'
                  ? t('orders.upi.label')
                  : t('orders.detail.onlineLabel')}{' '}
              · {formatPrice(order.pricing?.grandTotal)}
            </p>
            {order.payment?.method === 'upi' && (
              <div className="mt-1 space-y-0.5">
                <UpiChip order={order} t={t} />
                {order.payment.upi?.utr && (
                  <p className="text-xs text-ink-700">
                    {t('orders.upi.utr')}: <span className="font-mono font-bold">{order.payment.upi.utr}</span>
                  </p>
                )}
                {order.payment.upi?.rejectReason && <p className="text-xs text-red-700">{order.payment.upi.rejectReason}</p>}
              </div>
            )}
            {order.payment?.collectionMethod === 'upi_qr' && (
              <p className="mt-0.5 text-xs font-semibold text-brand-800">
                {t('orders.detail.upiQrCollected')}
                {order.payment.collectionNote ? ` (${order.payment.collectionNote})` : ''}
              </p>
            )}
            {order.payment?.collectionMethod === 'cash' && (
              <p className="mt-0.5 text-xs font-semibold text-brand-800">{t('orders.detail.codCollected')}</p>
            )}
          </div>
        </div>

        {order.refund?.status && order.refund.status !== 'not_applicable' && (
          <div className="rounded-2xl border border-ink-200 p-3">
            <p className="font-bold text-ink-900">
              {t('orders.detail.refund')}: {order.refund.status} ({formatPrice(order.refund.amount)})
            </p>
            {order.refund.confirmedVia === 'admin_manual_confirmation' && (
              <p className="mt-1 text-xs font-semibold text-brand-800">{t('orders.detail.refundManualBadge')}</p>
            )}
            {order.refund.lateCaptureFlag && (
              <p className="mt-1 text-xs font-semibold text-red-700">{t('orders.detail.lateCaptureBadge')}</p>
            )}
            {order.refund.reference && <p className="mt-0.5 text-xs text-ink-600">Ref: {order.refund.reference}</p>}
          </div>
        )}

        <div>
          <h3 className="mb-2 font-bold text-ink-900">{t('orders.detail.items')}</h3>
          <ul className="divide-y divide-ink-100 rounded-2xl border border-ink-200">
            {(order.items || []).map((it) => (
              <li key={it.variantId} className="flex items-center justify-between gap-2 px-3 py-2">
                <div>
                  <p className="font-semibold text-ink-900">{i18n.language === 'hi' && it.nameHi ? it.nameHi : it.name}</p>
                  <p className="text-xs text-ink-600 tabular">
                    {it.kind === 'loose' ? formatAdminStock(it.qty, it.stockUnit) : `${it.qty} × ${it.variantLabel}`} · {it.sku}
                  </p>
                </div>
                <span className="font-bold text-ink-900 tabular">{formatPrice(it.lineTotal)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="mb-2 font-bold text-ink-900">{t('orders.detail.history')}</h3>
          <ul className="space-y-1.5 text-xs text-ink-700">
            {(order.statusHistory || []).map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 rounded-lg bg-surface px-3 py-1.5">
                <span className="font-semibold">
                  {t(`orders.statuses.${h.status}`)} {h.note ? `— ${h.note}` : ''}
                </span>
                <span className="text-ink-500">{h.at ? dateFmt.format(new Date(h.at)) : ''}</span>
              </li>
            ))}
          </ul>
        </div>

        {order.whatsappLog?.length > 0 && (
          <div>
            <h3 className="mb-1.5 font-bold text-ink-900">{t('orders.detail.whatsappLog')}</h3>
            <ul className="space-y-1 text-xs text-ink-600">
              {order.whatsappLog.map((w, i) => (
                <li key={i}>
                  {w.status} · {w.at ? dateFmt.format(new Date(w.at)) : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function OrdersPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [searchParams] = useSearchParams();

  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 250);
  const [status, setStatus] = useState('');
  const [orderType, setOrderType] = useState(searchParams.get('orderType') || '');
  const [deliveryMethod, setDeliveryMethod] = useState('');
  const [packagingType, setPackagingType] = useState('');
  const [batchDate, setBatchDate] = useState('');
  const [refundOnly, setRefundOnly] = useState(false);
  const [upiToVerify, setUpiToVerify] = useState(searchParams.get('payment') === 'upi_to_verify');
  const [page, setPage] = useState(1);

  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [detailOrder, setDetailOrder] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [manualRefundTarget, setManualRefundTarget] = useState(null);
  const [upiTarget, setUpiTarget] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('orders.title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = { page, limit: 20 };
      if (debouncedQ.trim()) params.q = debouncedQ.trim();
      if (status) params.status = status;
      if (orderType) params.orderType = orderType;
      if (deliveryMethod) params.deliveryMethod = deliveryMethod;
      if (packagingType) params.packagingType = packagingType;
      if (batchDate) params.date = batchDate;
      if (refundOnly) params.refundStatus = 'pending,failed';
      if (upiToVerify) params.paymentVerification = 'upi_to_verify';
      const data = await get('/admin/orders', { params });
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [page, debouncedQ, status, orderType, deliveryMethod, packagingType, batchDate, refundOnly, upiToVerify]);

  useEffect(() => {
    load();
  }, [load]);

  const advanceStatus = async (order, nextStatus) => {
    try {
      await patch(`/admin/orders/${order.orderId}/status`, { status: nextStatus });
      toast(t('orders.toast.statusUpdated', { status: t(`orders.statuses.${nextStatus}`) }));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const recordCodPayment = async (order) => {
    try {
      await patch(`/admin/orders/${order.orderId}/payment`, { note: 'Marked paid in admin orders' });
      toast(t('orders.toast.paymentRecorded'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const initiateRefund = async (order) => {
    try {
      await post(`/admin/orders/${order.orderId}/refund`, {});
      toast(t('orders.toast.refundInitiated'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const openWhatsapp = async (order) => {
    try {
      const res = await get(`/admin/orders/${order.orderId}/whatsapp-link`, { params: { template: order.status } });
      window.open(res.url, '_blank', 'noopener,noreferrer');
      await post(`/admin/orders/${order.orderId}/whatsapp-log`, { status: order.status });
      toast(t('orders.toast.whatsappOpened'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const items = state.data?.items || [];
  const totalPages = state.data?.totalPages ?? 1;
  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">{t('orders.title')}</h1>
        <p className="mt-1 text-[15px] text-ink-500">{t('orders.subtitle')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink-100 bg-white p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder={t('orders.searchPlaceholder')}
            className="min-h-11 w-full rounded-xl border border-ink-200 pl-9 pr-3 text-[15px]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
        >
          <option value="">{t('orders.allStatuses')}</option>
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`orders.statuses.${s}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t('orders.filters.orderType')}
          value={orderType}
          onChange={(e) => {
            setOrderType(e.target.value);
            setPage(1);
          }}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">{t('orders.filters.allTypes')}</option>
          <option value="retail">{t('wholesale.modes.retail')}</option>
          <option value="wholesale">{t('wholesale.modes.wholesale')}</option>
        </select>
        <select
          aria-label={t('orders.filters.deliveryMethod')}
          value={deliveryMethod}
          onChange={(e) => {
            setDeliveryMethod(e.target.value);
            setPage(1);
          }}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">{t('orders.filters.allMethods')}</option>
          <option value="home_delivery">{t('orders.detail.methodDelivery')}</option>
          <option value="store_pickup">{t('orders.detail.methodPickup')}</option>
        </select>
        <select
          aria-label={t('orders.filters.packagingType')}
          value={packagingType}
          onChange={(e) => {
            setPackagingType(e.target.value);
            setPage(1);
          }}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">{t('orders.filters.allPackaging')}</option>
          {['crate', 'carton', 'case', 'bag', 'sack', 'bundle'].map((p) => (
            <option key={p} value={p} className="capitalize">
              {p}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label={t('orders.filters.date')}
          value={batchDate}
          onChange={(e) => {
            setBatchDate(e.target.value);
            setPage(1);
          }}
          className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm"
        />
        <button
          type="button"
          aria-pressed={refundOnly}
          onClick={() => {
            setRefundOnly((v) => !v);
            setPage(1);
          }}
          className={cn(
            'min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors',
            refundOnly ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100',
          )}
        >
          {t('orders.refundAttentionOnly')}
        </button>
        <button
          type="button"
          aria-pressed={upiToVerify}
          onClick={() => {
            setUpiToVerify((v) => !v);
            setPage(1);
          }}
          className={cn(
            'min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors',
            upiToVerify ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-100',
          )}
        >
          {t('orders.upi.filter')}
        </button>
      </div>

      {state.status === 'loading' && !state.data && <Skeleton className="h-36 rounded-2xl" />}
      {state.status === 'error' && (
        <ErrorState message={`${t('orders.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}
      {state.data && items.length === 0 && (
        <EmptyState icon={ClipboardList} title={t('orders.emptyTitle')} message={t('orders.emptyMessage')} />
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          {items.map((o) => {
            const isCounterPickup = o.deliveryMethod === 'store_pickup' && o.status === 'Packed';
            const next = ADMIN_NEXT_STATUS[o.status] || (isCounterPickup ? { to: 'Delivered', labelKey: 'orders.actions.deliver' } : null);
            const handledByDeliveryBoy =
              o.status === 'Out for Delivery' || (o.status === 'Packed' && o.deliveryMethod === 'home_delivery');
            const canAdminRecordCash =
              o.payment?.method === 'cod' &&
              !o.payment?.codCollected &&
              !['Cancelled', 'PaymentFailed', 'Expired'].includes(o.status) &&
              !handledByDeliveryBoy;
            const needsRefund =
              ['razorpay', 'upi'].includes(o.payment?.method) &&
              o.payment?.status === 'paid' &&
              ['pending', 'failed', 'initiated'].includes(o.refund?.status);
            const upiUnpaid =
              o.payment?.method === 'upi' && o.payment?.status !== 'paid' && o.status !== 'Cancelled';
            return (
              <article key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-ink-900 tabular">{o.orderId}</h2>
                      {o.orderType === 'wholesale' && (
                        <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-extrabold text-brand-900">
                          {t('wholesale.badge')}
                          {o.wholesaleSummary?.businessName ? ` · ${o.wholesaleSummary.businessName}` : ''}
                        </span>
                      )}
                      <StatusBadge status={o.status} t={t} />
                      <UpiChip order={o} t={t} />
                      <span className="text-base font-extrabold text-ink-900 tabular">{formatPrice(o.pricing?.grandTotal)}</span>
                    </div>
                    <p className="mt-1 text-sm text-ink-700">
                      {o.shippingAddress?.name || o.customer?.name} · {o.shippingAddress?.phone || o.customer?.phone} ·{' '}
                      {o.deliverySlot?.date} ({o.deliverySlot?.label})
                    </p>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {dateFmt.format(new Date(o.createdAt))} · {o.items?.length || 0}{' '}
                      {o.payment?.method === 'cod'
                        ? `· ${t('orders.detail.codLabel')}`
                        : o.payment?.method === 'upi'
                          ? `· ${t('orders.upi.label')}${o.payment.upi?.utr ? ` · UTR ${o.payment.upi.utr}` : ''}`
                          : `· ${t('orders.detail.onlineLabel')}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {upiUnpaid && (
                      <Button size="sm" onClick={() => setUpiTarget({ order: o, mode: 'verify' })}>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        {t('orders.upi.verifyBtn')}
                      </Button>
                    )}
                    {upiUnpaid && (
                      <Button variant="secondary" size="sm" onClick={() => setUpiTarget({ order: o, mode: 'reject' })}>
                        <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                        {t('orders.upi.rejectBtn')}
                      </Button>
                    )}
                    {next && (
                      <Button size="sm" onClick={() => advanceStatus(o, next.to)}>
                        {next.to === 'Out for Delivery' ? (
                          <Truck className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        )}
                        {t(next.labelKey)}
                      </Button>
                    )}
                    {handledByDeliveryBoy && (
                      <span className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-50 px-3 text-xs font-bold text-brand-800">
                        <Truck className="h-4 w-4" aria-hidden="true" />
                        {t('orders.actions.handledByDeliveryBoy')}
                      </span>
                    )}
                    {canAdminRecordCash && (
                      <Button variant="secondary" size="sm" onClick={() => recordCodPayment(o)}>
                        <Wallet className="h-4 w-4 text-brand-700" aria-hidden="true" />
                        {t('orders.actions.recordPayment')}
                      </Button>
                    )}
                    {WA_STATUSES.has(o.status) && (
                      <Button variant="secondary" size="sm" onClick={() => openWhatsapp(o)}>
                        <MessageCircle className="h-4 w-4 text-brand-700" aria-hidden="true" />
                        {t('orders.actions.whatsapp')}
                      </Button>
                    )}
                    {CANCELLABLE.has(o.status) && (
                      <Button variant="secondary" size="sm" onClick={() => setCancelTarget(o)}>
                        <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                        {t('orders.actions.cancel')}
                      </Button>
                    )}
                    {needsRefund && o.payment?.method === 'razorpay' && ['pending', 'failed'].includes(o.refund?.status) && (
                      <Button variant="secondary" size="sm" onClick={() => initiateRefund(o)}>
                        {t('orders.actions.initiateRefund')}
                      </Button>
                    )}
                    {needsRefund && (
                      <Button variant="secondary" size="sm" onClick={() => setManualRefundTarget(o)}>
                        {t('orders.actions.manualRefund')}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setDetailOrder(o)}>
                      {t('orders.actions.details')}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t('products.pagePrev')}
          </Button>
          <span className="text-sm font-semibold text-ink-700">{t('products.pageInfo', { page, totalPages })}</span>
          <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            {t('products.pageNext')}
          </Button>
        </div>
      )}

      <OrderDetailModal order={detailOrder} onClose={() => setDetailOrder(null)} />
      <CancelOrderModal order={cancelTarget} onClose={() => setCancelTarget(null)} onSaved={load} />
      <ManualRefundModal order={manualRefundTarget} onClose={() => setManualRefundTarget(null)} onSaved={load} />
      <UpiReviewModal target={upiTarget} onClose={() => setUpiTarget(null)} onSaved={load} />
    </div>
  );
}
