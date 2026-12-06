import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { AlertCircle, CheckCircle2, Clock, Copy, Smartphone } from 'lucide-react';
import { get, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';

const UTR_RE = /^\d{12}$/;

/** Status line for a UPI order once the payment has been reported, checked or refused. */
export function UpiPaymentStatus({ order }) {
  const { t } = useTranslation('orders');
  const upi = order.payment?.upi;
  if (order.payment?.method !== 'upi' || !upi) return null;
  if (upi.verification === 'submitted') {
    return (
      <div role="status" className="flex items-start gap-2 rounded-2xl border border-saffron-300 bg-saffron-50 p-4 text-sm text-ink-900">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-saffron-700" aria-hidden="true" />
        <div>
          <p className="font-bold">{t('detail.upi.submittedTitle')}</p>
          <p className="mt-0.5">{t('detail.upi.submittedBody', { utr: upi.utr })}</p>
        </div>
      </div>
    );
  }
  if (upi.verification === 'verified') {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-sm font-semibold text-brand-800">
        <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
        {t('detail.upi.verified', { utr: upi.utr || '—' })}
      </p>
    );
  }
  if (upi.verification === 'rejected') {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <span>
          {t('detail.upi.rejected')}
          {upi.rejectReason ? ` (${upi.rejectReason})` : ''}
        </span>
      </p>
    );
  }
  return null;
}

/**
 * Pay-by-UPI box for an order waiting for payment: amount, QR (the shop's uploaded QR, or one drawn
 * from its UPI ID with the amount filled in), UPI ID, an "open UPI app" link for phones, and the UTR box.
 */
export function UpiPayPanel({ order, onUpdated }) {
  const { t, i18n } = useTranslation('orders');
  const errorText = useErrorText();
  const [details, setDetails] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [qr, setQr] = useState('');
  const [utr, setUtr] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    get(`/payments/upi/${order.orderId}`)
      .then((d) => alive && setDetails(d))
      .catch((err) => alive && setLoadErr(errorText(err)));
    return () => {
      alive = false;
    };
  }, [order.orderId, errorText]);

  useEffect(() => {
    let alive = true;
    if (!details?.payLink || details.qrUrl) return undefined;
    QRCode.toDataURL(details.payLink, { width: 280, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => alive && setQr(url))
      .catch(() => alive && setQr(''));
    return () => {
      alive = false;
    };
  }, [details?.payLink, details?.qrUrl]);

  const utrValid = UTR_RE.test(utr);

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (!utrValid) return;
    setSubmitErr('');
    setBusy(true);
    try {
      const res = await post(`/payments/upi/${order.orderId}/utr`, { utr });
      onUpdated(res.order);
    } catch (err) {
      setSubmitErr(errorText(err));
      if (err?.code === 'ORDER_EXPIRED') onUpdated(null);
    } finally {
      setBusy(false);
    }
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(details.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the ID is on screen to copy by hand
    }
  };

  const deadline = order.payment?.expiresAt
    ? new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' }).format(
        new Date(order.payment.expiresAt),
      )
    : null;
  const qrSrc = details?.qrUrl || qr;

  return (
    <section className="rounded-2xl border-2 border-brand-200 bg-white p-4 shadow-[var(--shadow-card)]" aria-labelledby="upi-pay-title">
      <h2 id="upi-pay-title" className="text-lg font-extrabold text-ink-900">
        {t('detail.upi.title')}
      </h2>
      <p className="mt-1 text-sm text-ink-600">{t('detail.upi.amount')}</p>
      <p className="text-3xl font-extrabold tabular text-ink-900">{formatPrice(order.pricing?.grandTotal || 0)}</p>
      {deadline && <p className="mt-1 text-sm font-semibold text-saffron-800">{t('detail.upi.deadline', { time: deadline })}</p>}

      {loadErr && (
        <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
          {loadErr}
        </p>
      )}

      {details?.upiId && (
        <div className="mt-4 flex flex-wrap items-start gap-4">
          <div className="flex h-56 w-56 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-200 bg-white">
            {qrSrc ? (
              <img src={qrSrc} alt={t('detail.upi.qrAlt')} className="h-full w-full object-contain" />
            ) : (
              <span className="h-10 w-10 animate-pulse rounded-full bg-ink-100" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-3 text-sm">
            <p className="text-ink-700">{t('detail.upi.scan')}</p>
            {details.payeeName && (
              <p>
                <span className="text-ink-600">{t('detail.upi.payeeLabel')}: </span>
                <span className="font-bold text-ink-900">{details.payeeName}</span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink-600">{t('detail.upi.upiIdLabel')}:</span>
              <span className="break-all font-mono font-bold text-ink-900">{details.upiId}</span>
              <Button type="button" variant="secondary" size="sm" onClick={copyId}>
                <Copy className="h-4 w-4" aria-hidden="true" />
                {copied ? t('detail.upi.copied') : t('detail.upi.copy')}
              </Button>
            </div>
            <Button as="a" href={details.payLink} className="lg:hidden">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              {t('detail.upi.openApp')}
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={submit} className="mt-5 space-y-2 border-t border-ink-100 pt-4" noValidate>
        <label htmlFor="upi-utr" className="block text-sm font-bold text-ink-900">
          {t('detail.upi.utrLabel')}
        </label>
        <p id="upi-utr-help" className="text-xs text-ink-600">
          {t('detail.upi.utrHelp')}
        </p>
        <input
          id="upi-utr"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={utr}
          onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
          onBlur={() => setTouched(true)}
          aria-invalid={touched && !utrValid}
          aria-describedby="upi-utr-help"
          className="min-h-12 w-full max-w-xs rounded-xl border border-ink-200 px-3 font-mono text-lg tracking-widest"
          placeholder="123456789012"
        />
        {touched && !utrValid && <p className="text-xs font-semibold text-red-700">{t('detail.upi.utrInvalid')}</p>}
        {submitErr && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {submitErr}
          </p>
        )}
        <Button type="submit" loading={busy}>
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {t('detail.upi.submit')}
        </Button>
      </form>
    </section>
  );
}
