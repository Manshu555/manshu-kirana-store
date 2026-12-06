import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { Trash2, Upload } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useAdminToast } from './AdminToast.jsx';

const UPI_ID_RE = /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,32}$/;

/**
 * Shop's own UPI details. Customers pay to these at checkout (QR / UPI app) and the delivery person
 * uses them to collect at the door. The uploaded QR (e.g. the shop's Google Pay QR) is shown as is;
 * without one, the site draws a QR from the UPI ID with the exact order amount.
 */
export function UpiSettings({ s, setS }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const [previewQr, setPreviewQr] = useState('');

  const upiId = (s.upiId || '').trim();
  const idValid = !upiId || UPI_ID_RE.test(upiId);

  useEffect(() => {
    let alive = true;
    if (s.upiQrUrl || !upiId || !idValid) {
      setPreviewQr('');
      return undefined;
    }
    const params = new URLSearchParams({ pa: upiId, pn: s.upiPayeeName || '', cu: 'INR' });
    QRCode.toDataURL(`upi://pay?${params}`, { width: 220, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => alive && setPreviewQr(url))
      .catch(() => alive && setPreviewQr(''));
    return () => {
      alive = false;
    };
  }, [s.upiQrUrl, s.upiPayeeName, upiId, idValid]);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setErr('');
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await api.post('/admin/uploads/image', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      setS((prev) => ({ ...prev, upiQrUrl: res.data.data.url }));
      toast(t('settings.upi.uploaded'));
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
      <div>
        <h3 className="text-base font-extrabold text-ink-900">{t('settings.upi.title')}</h3>
        <p className="mt-1 text-sm text-ink-600">{t('settings.upi.intro')}</p>
      </div>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={s.upiCheckoutEnabled !== false}
          onChange={(e) => setS({ ...s, upiCheckoutEnabled: e.target.checked })}
          className="h-5 w-5 accent-brand-700"
        />
        {t('settings.upi.enabled')}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.upiId')}</span>
          <input
            type="text"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="shopname@okaxis"
            value={s.upiId || ''}
            onChange={(e) => setS({ ...s, upiId: e.target.value })}
            aria-invalid={!idValid}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
          />
          {!idValid && <span className="mt-1 block text-xs font-semibold text-red-700">{t('settings.upi.badId')}</span>}
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('settings.upiPayeeName')}</span>
          <input
            type="text"
            value={s.upiPayeeName || ''}
            onChange={(e) => setS({ ...s, upiPayeeName: e.target.value })}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex h-44 w-44 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-200 bg-white">
          {s.upiQrUrl ? (
            <img src={s.upiQrUrl} alt={t('settings.upi.qrAlt')} className="h-full w-full object-contain" />
          ) : previewQr ? (
            <img src={previewQr} alt={t('settings.upi.qrAlt')} className="h-full w-full object-contain" />
          ) : (
            <span className="px-3 text-center text-xs text-ink-500">{t('settings.upi.noQr')}</span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm text-ink-700">{s.upiQrUrl ? t('settings.upi.qrUploaded') : t('settings.upi.qrAuto')}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleUpload} />
            <Button type="button" variant="secondary" loading={uploading} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              {s.upiQrUrl ? t('settings.upi.replaceQr') : t('settings.upi.uploadQr')}
            </Button>
            {s.upiQrUrl && (
              <Button type="button" variant="ghost" onClick={() => setS({ ...s, upiQrUrl: '' })}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('settings.upi.removeQr')}
              </Button>
            )}
          </div>
          <p className="text-xs text-ink-500">{t('settings.upi.saveHint')}</p>
          {err && (
            <p role="alert" className="text-sm font-semibold text-red-700">
              {err}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
