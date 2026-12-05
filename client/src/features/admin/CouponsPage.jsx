import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Pencil, Plus, TicketPercent, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { paiseToRupeeStr, parseRupees } from './rupees.js';

const toDateInput = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');

function CouponModal({ open, coupon, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const isEdit = Boolean(coupon?.id);

  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState('percent');
  const [valueStr, setValueStr] = useState('10');
  const [maxDiscountStr, setMaxDiscountStr] = useState('');
  const [minOrderStr, setMinOrderStr] = useState('0');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [usageLimit, setUsageLimit] = useState('0');
  const [perUserLimit, setPerUserLimit] = useState('1');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (coupon) {
      setCode(coupon.code);
      setDescription(coupon.description || '');
      setType(coupon.type);
      setValueStr(coupon.type === 'percent' ? String(coupon.value) : paiseToRupeeStr(coupon.value));
      setMaxDiscountStr(coupon.maxDiscount ? paiseToRupeeStr(coupon.maxDiscount) : '');
      setMinOrderStr(paiseToRupeeStr(coupon.minOrderValue || 0));
      setValidFrom(toDateInput(coupon.validFrom));
      setValidTo(toDateInput(coupon.validTo));
      setUsageLimit(String(coupon.usageLimit ?? 0));
      setPerUserLimit(String(coupon.perUserLimit ?? 1));
      setIsActive(coupon.isActive !== false);
    } else {
      const today = new Date();
      const nextMonth = new Date(today.getTime() + 30 * 86_400_000);
      setCode('');
      setDescription('');
      setType('percent');
      setValueStr('10');
      setMaxDiscountStr('');
      setMinOrderStr('0');
      setValidFrom(today.toISOString().slice(0, 10));
      setValidTo(nextMonth.toISOString().slice(0, 10));
      setUsageLimit('0');
      setPerUserLimit('1');
      setIsActive(true);
    }
  }, [open, coupon?.id]);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const value = type === 'percent' ? Number.parseInt(valueStr, 10) : parseRupees(valueStr);
    const minOrderValue = parseRupees(minOrderStr || '0');
    const maxDiscount = type === 'percent' && maxDiscountStr.trim() ? parseRupees(maxDiscountStr) : null;

    if (!Number.isSafeInteger(value) || value < 1 || minOrderValue === null) {
      setErr(t('errors:VALIDATION_FAILED'));
      return;
    }
    if (type === 'percent' && maxDiscountStr.trim() && maxDiscount === null) {
      setErr(t('errors:VALIDATION_FAILED'));
      return;
    }

    const payload = {
      code: code.trim().toUpperCase(),
      description: description.trim(),
      type,
      value,
      maxDiscount,
      minOrderValue,
      validFrom: new Date(`${validFrom}T00:00:00.000Z`).toISOString(),
      validTo: new Date(`${validTo}T23:59:59.999Z`).toISOString(),
      usageLimit: Number.parseInt(usageLimit, 10) || 0,
      perUserLimit: Number.parseInt(perUserLimit, 10) || 0,
      isActive,
    };

    setSaving(true);
    try {
      if (isEdit) {
        await put(`/admin/coupons/${coupon.id}`, payload);
        toast(t('coupons.toast.updated'));
      } else {
        await post('/admin/coupons', payload);
        toast(t('coupons.toast.created'));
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
    <Modal open={open} onClose={onClose} title={isEdit ? t('coupons.form.editTitle') : t('coupons.form.createTitle')}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.code')} *</span>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.description')}</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.type')}</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="percent">{t('coupons.form.typePercent')}</option>
              <option value="flat">{t('coupons.form.typeFlat')}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">
              {type === 'percent' ? t('coupons.form.valuePercent') : t('coupons.form.valueFlat')} *
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={valueStr}
              onChange={(e) => setValueStr(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          {type === 'percent' && (
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.maxDiscount')}</span>
              <input
                type="text"
                inputMode="decimal"
                value={maxDiscountStr}
                onChange={(e) => setMaxDiscountStr(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.minOrderValue')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={minOrderStr}
              onChange={(e) => setMinOrderStr(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.validFrom')} *</span>
            <input
              type="date"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.validTo')} *</span>
            <input
              type="date"
              value={validTo}
              onChange={(e) => setValidTo(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.usageLimit')}</span>
            <input
              type="number"
              min="0"
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('coupons.form.perUserLimit')}</span>
            <input
              type="number"
              min="0"
              value={perUserLimit}
              onChange={(e) => setPerUserLimit(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
        </div>

        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-5 w-5 accent-brand-700"
          />
          {t('coupons.form.isActive')}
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
            {t('coupons.form.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CouponsPage() {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [state, setState] = useState({ status: 'loading', items: [], error: null });
  const [modalTarget, setModalTarget] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('coupons.title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.items.length ? 'ready' : 'loading', error: null }));
    try {
      const res = await get('/admin/coupons');
      setState({ status: 'ready', items: res.items || [], error: null });
    } catch (err) {
      setState({ status: 'error', items: [], error: err });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (id) => {
    try {
      await del(`/admin/coupons/${id}`);
      toast(t('coupons.toast.deleted'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('coupons.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('coupons.subtitle')}</p>
        </div>
        <Button onClick={() => setModalTarget({ mode: 'new' })}>
          <Plus className="h-5 w-5" aria-hidden="true" />
          {t('coupons.add')}
        </Button>
      </div>

      {state.status === 'loading' && !state.items.length && <Skeleton className="h-32 rounded-2xl" />}
      {state.status === 'error' && (
        <ErrorState message={`${t('coupons.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}
      {state.status === 'ready' && state.items.length === 0 && (
        <EmptyState icon={TicketPercent} title={t('coupons.emptyTitle')} message={t('coupons.emptyMessage')} />
      )}

      {state.items.length > 0 && (
        <div className="space-y-2.5">
          {state.items.map((c) => (
            <article
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-extrabold text-ink-900">{c.code}</h2>
                  <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800">
                    {c.type === 'percent'
                      ? t('coupons.percentOff', { value: c.value })
                      : t('coupons.flatOff', { value: formatPrice(c.value) })}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-xs font-bold',
                      c.isActive ? 'bg-brand-50 text-brand-800' : 'bg-ink-100 text-ink-700',
                    )}
                  >
                    {t(c.isActive ? 'coupons.active' : 'coupons.inactive')}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-600 tabular">
                  {t('coupons.minOrder', { amount: formatPrice(c.minOrderValue) })}
                  {c.maxDiscount ? ` · ${t('coupons.maxDisc', { amount: formatPrice(c.maxDiscount) })}` : ''} ·{' '}
                  {t('coupons.used', { count: c.usedCount })}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setModalTarget({ mode: 'edit', coupon: c })}>
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  {t('coupons.edit')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => remove(c.id)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {t('coupons.delete')}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <CouponModal
        open={Boolean(modalTarget)}
        coupon={modalTarget?.coupon || null}
        onClose={() => setModalTarget(null)}
        onSaved={load}
      />
    </div>
  );
}
