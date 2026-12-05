import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  PackageOpen,
  ShieldAlert,
} from 'lucide-react';
import { get, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { fetchMe } from '../auth/authSlice.js';

const BUSINESS_TYPES = ['kirana', 'restaurant', 'tea_stall', 'caterer', 'office', 'retailer', 'other'];

function statusStyle(status) {
  switch (status) {
    case 'approved':
      return {
        wrap: 'border-brand-200 bg-brand-50 text-brand-900',
        badge: 'bg-brand-700 text-white',
        Icon: BadgeCheck,
      };
    case 'pending':
      return {
        wrap: 'border-saffron-300 bg-saffron-50 text-ink-900',
        badge: 'bg-saffron-500 text-ink-950',
        Icon: Clock,
      };
    case 'rejected':
    case 'suspended':
      return {
        wrap: 'border-red-200 bg-red-50 text-red-900',
        badge: 'bg-red-700 text-white',
        Icon: ShieldAlert,
      };
    default:
      return {
        wrap: 'border-ink-200 bg-surface text-ink-900',
        badge: 'bg-ink-700 text-white',
        Icon: Building2,
      };
  }
}

/**
 * Business customer wholesale application, status portal, and optional crate balance tracker.
 */
export default function WholesaleAccountPage() {
  const { t, i18n } = useTranslation('wholesale');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);

  const [loading, setLoading] = useState(true);
  const [accountInfo, setAccountInfo] = useState(null);
  const [crates, setCrates] = useState({ summary: null, history: [] });
  const [form, setForm] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    businessAddress: '',
    pincode: '',
    gstin: '',
    businessType: 'kirana',
  });
  const [submitting, setSubmitting] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, crateRes] = await Promise.all([
        get('/wholesale/account'),
        get('/wholesale/crates').catch(() => ({ summary: null, history: [] })),
      ]);
      setAccountInfo(accRes);
      setCrates(crateRes);
      const a = accRes?.account;
      setForm({
        businessName: a?.businessName || '',
        contactPerson: a?.contactPerson || user?.name || '',
        phone: a?.phone || user?.phone || '',
        businessAddress: a?.businessAddress || '',
        pincode: a?.pincode || '',
        gstin: a?.gstin || '',
        businessType: a?.businessType || 'kirana',
      });
    } catch (err) {
      setErrMsg(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [errorText, user?.name, user?.phone]);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('account.pageTitle') });
    load();
  }, [load, t]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrMsg('');
    setSavedMsg('');
    setSubmitting(true);
    try {
      const res = await post('/wholesale/account/apply', {
        ...form,
        gstin: form.gstin.trim().toUpperCase(),
      });
      setAccountInfo(res);
      setSavedMsg(t('account.savedMessage'));
      dispatch(fetchMe());
    } catch (err) {
      setErrMsg(errorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="container-page py-8">
        <div className="mx-auto max-w-3xl space-y-4">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  const acc = accountInfo?.account || null;
  const effectiveStatus = acc?.status || 'none';
  const style = statusStyle(effectiveStatus);
  const StatusIcon = style.Icon;
  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });

  const canEditForm = effectiveStatus === 'none' || effectiveStatus === 'pending' || effectiveStatus === 'rejected';

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-ink-900">{t('account.heading')}</h1>
            <p className="mt-1 text-sm text-ink-600">{t('account.subheading')}</p>
          </div>
          <Button as={Link} to="/wholesale" variant="secondary" size="md">
            {t('account.goToBulkCatalog')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Status Card */}
        <section className={cn('rounded-2xl border p-5', style.wrap)}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <StatusIcon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold">{t(`account.statuses.${effectiveStatus}.title`)}</h2>
                  <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', style.badge)}>
                    {t(`account.statuses.${effectiveStatus}.badge`)}
                  </span>
                </div>
                <p className="mt-1 text-sm opacity-90">{t(`account.statuses.${effectiveStatus}.desc`)}</p>
                {acc?.adminNote && (
                  <p className="mt-2 rounded-xl bg-white/80 px-3 py-2 text-xs font-semibold text-ink-900">
                    {t('account.adminNote', { note: acc.adminNote })}
                  </p>
                )}
              </div>
            </div>
            {accountInfo?.allowWholesale && (
              <span className="rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-brand-800 shadow-xs">
                {t('account.wholesalePricesActive')}
              </span>
            )}
          </div>
          {acc && (
            <p className="mt-3 border-t border-black/10 pt-2.5 text-xs font-medium text-ink-700">
              {t('account.paymentTermsNote')}
            </p>
          )}
        </section>

        {/* Application / Details Form */}
        <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)] sm:p-6">
          <h2 className="text-lg font-extrabold text-ink-900">
            {acc ? t('account.detailsHeading') : t('account.applyHeading')}
          </h2>
          <p className="mt-1 text-sm text-ink-600">{t('account.gstinOptionalHint')}</p>

          {errMsg && (
            <p role="alert" className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {errMsg}
            </p>
          )}
          {savedMsg && (
            <p role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm font-semibold text-brand-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {savedMsg}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.businessName')} *</span>
              <input
                required
                minLength={2}
                maxLength={120}
                disabled={!canEditForm}
                value={form.businessName}
                onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 text-[15px] disabled:bg-ink-50"
                placeholder={t('account.placeholders.businessName')}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.contactPerson')} *</span>
              <input
                required
                minLength={2}
                maxLength={80}
                disabled={!canEditForm}
                value={form.contactPerson}
                onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 text-[15px] disabled:bg-ink-50"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.phone')} *</span>
              <input
                required
                pattern="[6-9][0-9]{9}"
                inputMode="tel"
                disabled={!canEditForm}
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 text-[15px] tabular disabled:bg-ink-50"
                placeholder="9876543210"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.businessAddress')} *</span>
              <input
                required
                minLength={5}
                maxLength={240}
                disabled={!canEditForm}
                value={form.businessAddress}
                onChange={(e) => setForm((f) => ({ ...f, businessAddress: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 text-[15px] disabled:bg-ink-50"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.pincode')} *</span>
              <input
                required
                pattern="[0-9]{6}"
                inputMode="numeric"
                disabled={!canEditForm}
                value={form.pincode}
                onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 text-[15px] tabular disabled:bg-ink-50"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.businessType')}</span>
              <select
                disabled={!canEditForm}
                value={form.businessType}
                onChange={(e) => setForm((f) => ({ ...f, businessType: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3.5 text-[15px] disabled:bg-ink-50"
              >
                {BUSINESS_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {t(`account.businessTypes.${bt}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('account.fields.gstin')}</span>
              <input
                maxLength={15}
                disabled={!canEditForm}
                value={form.gstin}
                onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3.5 font-mono text-sm uppercase disabled:bg-ink-50"
                placeholder={t('account.placeholders.gstin')}
              />
            </label>

            {canEditForm && (
              <div className="sm:col-span-2 flex justify-end pt-2">
                <Button type="submit" size="lg" loading={submitting}>
                  {acc ? t('account.resubmitBtn') : t('account.submitBtn')}
                </Button>
              </div>
            )}
          </form>
        </section>

        {/* Customer Crate Balance & Audit History (Optional / Only populated when crates supplied) */}
        <section className="rounded-2xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex items-center gap-2">
            <PackageOpen className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <h2 className="text-lg font-extrabold text-ink-900">{t('crates.myHeading')}</h2>
          </div>
          <p className="mt-1 text-sm text-ink-600">{t('crates.mySubheading')}</p>

          {crates.summary && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs font-medium text-ink-600">{t('crates.supplied')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-ink-900 tabular">{crates.summary.supplied}</p>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs font-medium text-ink-600">{t('crates.returned')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-ink-900 tabular">{crates.summary.returned}</p>
              </div>
              <div className="rounded-xl bg-brand-50 p-3">
                <p className="text-xs font-medium text-brand-800">{t('crates.pendingBalance')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-brand-900 tabular">{crates.summary.balance}</p>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs font-medium text-ink-600">{t('crates.depositHeld')}</p>
                <p className="mt-0.5 text-xl font-extrabold text-ink-900 tabular">{formatPrice(crates.summary.netDepositHeld)}</p>
              </div>
            </div>
          )}

          {crates.history?.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ink-100 text-xs text-ink-500">
                  <tr>
                    <th className="py-2 pr-3">{t('crates.cols.date')}</th>
                    <th className="py-2 pr-3">{t('crates.cols.action')}</th>
                    <th className="py-2 pr-3">{t('crates.cols.qty')}</th>
                    <th className="py-2 pr-3">{t('crates.cols.depositRefund')}</th>
                    <th className="py-2">{t('crates.cols.note')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {crates.history.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2 pr-3 whitespace-nowrap text-xs text-ink-600">
                        {h.createdAt ? dateFmt.format(new Date(h.createdAt)) : '—'}
                      </td>
                      <td className="py-2 pr-3 font-semibold text-ink-900">{t(`crates.actions.${h.action}`)}</td>
                      <td className="py-2 pr-3 tabular">
                        {h.action === 'return' ? `-${h.returnedQty}` : `+${h.suppliedQty || h.deltaCrates}`}
                      </td>
                      <td className="py-2 pr-3 tabular text-xs">
                        {h.depositCharged > 0 && <span className="text-ink-900">+{formatPrice(h.depositCharged)}</span>}
                        {h.refundOrCreditAdjustment > 0 && (
                          <span className="text-brand-700">-{formatPrice(h.refundOrCreditAdjustment)}</span>
                        )}
                        {!h.depositCharged && !h.refundOrCreditAdjustment && '—'}
                      </td>
                      <td className="py-2 text-xs text-ink-600">{h.note || h.orderId || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-surface px-4 py-3 text-sm text-ink-600">{t('crates.noHistory')}</p>
          )}
        </section>
      </div>
    </div>
  );
}
