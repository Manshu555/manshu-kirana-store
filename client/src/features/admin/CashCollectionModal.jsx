import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Banknote } from 'lucide-react';
import { post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { paiseToRupeeStr, parseRupees } from './rupees.js';

function makeKey(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Shared confirmation modal for Admin recording a driver cash settlement (deposit).
 * Shows Total Outstanding Cash, Amount Being Deposited, and Remaining Balance before confirm.
 */
export function SettleCashModal({ open, onClose, onSaved, drivers = [], initialDriverId = '', defaultDate = '' }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const idemRef = useRef(makeKey('settle'));

  const [driverId, setDriverId] = useState('');
  const [settlementDate, setSettlementDate] = useState(defaultDate || '');
  const [amountStr, setAmountStr] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const selectedDriver = drivers.find((d) => d.driverId === driverId) || null;
  const outstandingPaise = selectedDriver?.outstandingPaise ?? 0;

  let parsedPaise = null;
  if (amountStr.trim()) {
    try {
      parsedPaise = parseRupees(amountStr.trim());
    } catch {
      parsedPaise = null;
    }
  }
  const remainingPaise =
    parsedPaise != null ? Math.max(0, outstandingPaise - parsedPaise) : outstandingPaise;
  const exceedsOutstanding = parsedPaise != null && parsedPaise > outstandingPaise;

  useEffect(() => {
    if (!open) return;
    idemRef.current = makeKey('settle');
    const firstEligible =
      drivers.find((d) => d.driverId === initialDriverId) ||
      drivers.find((d) => d.outstandingPaise > 0) ||
      drivers[0] ||
      null;
    const id = initialDriverId || firstEligible?.driverId || '';
    const drv = drivers.find((d) => d.driverId === id);
    setDriverId(id);
    setSettlementDate(defaultDate || new Date().toISOString().slice(0, 10));
    setAmountStr(drv?.outstandingPaise > 0 ? paiseToRupeeStr(drv.outstandingPaise) : '');
    setReference('');
    setNotes('');
    setErr('');
  }, [open, initialDriverId, defaultDate, drivers]);

  const onDriverChange = (nextId) => {
    setDriverId(nextId);
    const drv = drivers.find((d) => d.driverId === nextId);
    setAmountStr(drv?.outstandingPaise > 0 ? paiseToRupeeStr(drv.outstandingPaise) : '');
    setErr('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!driverId) return setErr(t('cashCollection.errors.selectDriver'));
    if (!parsedPaise || parsedPaise <= 0) return setErr(t('cashCollection.errors.invalidAmount'));
    if (exceedsOutstanding) return setErr(t('cashCollection.errors.exceedsOutstanding'));

    setSaving(true);
    try {
      await post('/admin/cash-collections/settlements', {
        driverId,
        amountPaise: parsedPaise,
        settlementDate,
        settlementReference: reference.trim(),
        notes: notes.trim(),
        idempotencyKey: idemRef.current,
      });
      toast(t('cashCollection.toasts.settled', { amount: formatPrice(parsedPaise) }));
      onSaved?.();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('cashCollection.settleModal.title')} className="sm:max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.driver')} *</span>
          <select
            value={driverId}
            onChange={(e) => onDriverChange(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            required
          >
            <option value="">{t('cashCollection.filters.allDrivers')}</option>
            {drivers.map((d) => (
              <option key={d.driverId} value={d.driverId}>
                {d.driverName} ({formatPrice(d.outstandingPaise)} {t('cashCollection.pendingShort')})
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.settlementDate')} *</span>
            <input
              type="date"
              value={settlementDate}
              onChange={(e) => setSettlementDate(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.amountRupees')} *</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="e.g. 500"
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
            />
          </label>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-3.5 text-sm">
          <div className="flex items-center justify-between py-0.5">
            <span className="text-ink-700">{t('cashCollection.settleModal.outstandingBefore')}</span>
            <strong className="tabular text-ink-900">{formatPrice(outstandingPaise)}</strong>
          </div>
          <div className="flex items-center justify-between py-0.5">
            <span className="text-ink-700">{t('cashCollection.settleModal.depositing')}</span>
            <strong className="tabular text-brand-800">{formatPrice(parsedPaise || 0)}</strong>
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-brand-200 pt-1.5">
            <span className="font-bold text-ink-900">{t('cashCollection.settleModal.remainingAfter')}</span>
            <strong className={exceedsOutstanding ? 'tabular text-red-700' : 'tabular text-ink-900'}>
              {exceedsOutstanding ? t('cashCollection.errors.exceedsShort') : formatPrice(remainingPaise)}
            </strong>
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.reference')}</span>
          <input
            type="text"
            maxLength={80}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={t('cashCollection.fields.referencePlaceholder')}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.notes')}</span>
          <textarea
            rows={2}
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-ink-200 p-2.5 text-sm"
          />
        </label>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving} disabled={!parsedPaise || exceedsOutstanding || outstandingPaise <= 0}>
            <Banknote className="h-4 w-4" aria-hidden="true" />
            {t('cashCollection.settleModal.confirmBtn')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Authorized ledger adjustment modal (create immutable increase/decrease adjustment with reason).
 */
export function CashAdjustmentModal({ open, onClose, onSaved, drivers = [], initialDriverId = '', defaultDate = '' }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const idemRef = useRef(makeKey('adj'));

  const [driverId, setDriverId] = useState('');
  const [adjustmentDate, setAdjustmentDate] = useState(defaultDate || '');
  const [direction, setDirection] = useState('decrease');
  const [amountStr, setAmountStr] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    idemRef.current = makeKey('adj');
    setDriverId(initialDriverId || drivers[0]?.driverId || drivers[0]?.id || '');
    setAdjustmentDate(defaultDate || new Date().toISOString().slice(0, 10));
    setDirection('decrease');
    setAmountStr('');
    setReason('');
    setErr('');
  }, [open, initialDriverId, defaultDate, drivers]);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    let amountPaise = null;
    try {
      amountPaise = parseRupees(amountStr.trim());
    } catch {
      amountPaise = null;
    }
    if (!driverId) return setErr(t('cashCollection.errors.selectDriver'));
    if (!amountPaise || amountPaise <= 0) return setErr(t('cashCollection.errors.invalidAmount'));
    if (reason.trim().length < 3) return setErr(t('cashCollection.errors.reasonRequired'));

    setSaving(true);
    try {
      await post('/admin/cash-collections/adjustments', {
        driverId,
        adjustmentDate,
        direction,
        amountPaise,
        reason: reason.trim(),
        idempotencyKey: idemRef.current,
      });
      toast(t('cashCollection.toasts.adjusted'));
      onSaved?.();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('cashCollection.adjustModal.title')} className="sm:max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-ink-600">{t('cashCollection.adjustModal.hint')}</p>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.driver')} *</span>
          <select
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
            required
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
          >
            <option value="">{t('cashCollection.filters.allDrivers')}</option>
            {drivers.map((d) => (
              <option key={d.driverId || d.id} value={d.driverId || d.id}>
                {d.driverName || d.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.direction')} *</span>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="decrease">{t('cashCollection.adjustModal.decrease')}</option>
              <option value="increase">{t('cashCollection.adjustModal.increase')}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.amountRupees')} *</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              required
              placeholder="e.g. 50"
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.adjustmentDate')} *</span>
          <input
            type="date"
            value={adjustmentDate}
            onChange={(e) => setAdjustmentDate(e.target.value)}
            required
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-700">{t('cashCollection.fields.reason')} *</span>
          <textarea
            rows={2}
            minLength={3}
            maxLength={300}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('cashCollection.fields.reasonPlaceholder')}
            className="w-full rounded-xl border border-ink-200 p-2.5 text-sm"
          />
        </label>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('cashCollection.adjustModal.confirmBtn')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
