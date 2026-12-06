import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Copy, KeyRound, Plus, Search, Truck, Users } from 'lucide-react';
import { get, patch, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';

function CustomerDetailModal({ detail, onClose, onRoleChange }) {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [resetLink, setResetLink] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [updatingRole, setUpdatingRole] = useState(false);

  useEffect(() => {
    setResetLink(null);
  }, [detail?.customer?.id]);

  if (!detail) return null;
  const { customer, addresses, recentOrders } = detail;
  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    numberingSystem: 'latn',
  });

  const generateReset = async () => {
    setGenerating(true);
    try {
      const res = await post(`/admin/customers/${customer.id}/reset-link`, {});
      setResetLink(res.resetUrl);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const copyLink = async () => {
    if (!resetLink) return;
    try {
      await navigator.clipboard.writeText(resetLink);
      toast(t('customers.copied'));
    } catch {
      // Clipboard may be unavailable; user can select the text
    }
  };

  const toggleDeliveryRole = async () => {
    const nextRole = customer.role === 'delivery' ? 'customer' : 'delivery';
    setUpdatingRole(true);
    try {
      const res = await patch(`/admin/customers/${customer.id}/role`, { role: nextRole });
      toast(
        t(nextRole === 'delivery' ? 'customers.roleUpdatedDelivery' : 'customers.roleUpdatedCustomer', {
          name: customer.name,
        }),
      );
      onRoleChange?.(res.customer);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setUpdatingRole(false);
    }
  };

  return (
    <Modal
      open={Boolean(detail)}
      onClose={onClose}
      title={t('customers.detailTitle', { name: customer.name })}
      className="sm:max-w-2xl"
    >
      <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1 text-sm">
        <div className="rounded-2xl border border-ink-200 bg-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold text-ink-900">{customer.name}</p>
            {customer.role === 'delivery' && (
              <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800">
                {t('customers.roleBadgeDelivery')}
              </span>
            )}
          </div>
          <p className="text-ink-700">
            {customer.email} {customer.phone ? `· ${customer.phone}` : ''}
          </p>
          <p className="mt-1 font-semibold text-ink-800 tabular">
            {t('customers.ordersCount', { count: customer.orderCount })} ·{' '}
            {t('customers.spent', { amount: formatPrice(customer.totalSpentPaise) })}
          </p>
        </div>

        <div className="space-y-2 rounded-2xl border border-ink-200 p-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" loading={updatingRole} onClick={toggleDeliveryRole}>
              <Truck className="h-4 w-4 text-brand-700" aria-hidden="true" />
              {t(customer.role === 'delivery' ? 'customers.makeCustomerBtn' : 'customers.makeDeliveryBtn')}
            </Button>
            <Button variant="secondary" size="sm" loading={generating} onClick={generateReset}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {t('customers.resetLinkBtn')}
            </Button>
          </div>
          {resetLink && (
            <div className="space-y-2 rounded-xl bg-brand-50 p-3">
              <p className="text-xs font-semibold text-brand-900">{t('customers.resetLinkReady')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-xs text-ink-900">{resetLink}</code>
                <Button variant="secondary" size="sm" onClick={copyLink}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  {t('customers.copyLink')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-1.5 font-bold text-ink-900">{t('customers.addresses')}</h3>
          {addresses.length === 0 ? (
            <p className="text-xs text-ink-500">{t('customers.noAddresses')}</p>
          ) : (
            <ul className="space-y-2">
              {addresses.map((a) => (
                <li key={a.id} className="rounded-xl border border-ink-100 p-2.5 text-xs">
                  <strong>{a.label}</strong> — {a.name} ({a.phone}): {a.line1}, {a.city} – {a.pincode}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="mb-1.5 font-bold text-ink-900">{t('customers.recentOrders')}</h3>
          {recentOrders.length === 0 ? (
            <p className="text-xs text-ink-500">{t('customers.noOrders')}</p>
          ) : (
            <ul className="divide-y divide-ink-100 rounded-xl border border-ink-100">
              {recentOrders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="font-bold tabular">{o.orderId}</span>
                  <span>{t(`orders.statuses.${o.status}`)}</span>
                  <span className="font-bold tabular">{formatPrice(o.grandTotal)}</span>
                  <span className="text-ink-500">{o.createdAt ? dateFmt.format(new Date(o.createdAt)) : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function AddDeliveryBoyModal({ open, onClose, onCreated }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setErr('');
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      const res = await post('/admin/customers/delivery-boy', {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      toast(t('customers.addDeliveryBoySuccess', { email: res.customer.email }));
      onCreated?.();
      onClose();
    } catch (e2) {
      setErr(errorText(e2));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('customers.addDeliveryBoyTitle')} className="sm:max-w-md">
      <form onSubmit={submit} className="space-y-3.5 text-sm">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('customers.addDeliveryBoyName')}</span>
          <input
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('customers.addDeliveryBoyEmail')}</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('customers.addDeliveryBoyPhone')}</span>
          <input
            type="tel"
            inputMode="numeric"
            maxLength={10}
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('customers.addDeliveryBoyPassword')}</span>
          <input
            type="password"
            required
            minLength={8}
            maxLength={100}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3"
          />
        </label>
        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            <Truck className="h-4 w-4" aria-hidden="true" />
            {t('customers.addDeliveryBoySubmit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CustomersPage() {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 250);
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [detail, setDetail] = useState(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('customers.title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading', error: null }));
    try {
      const params = { page, limit: 20 };
      if (debouncedQ.trim()) params.q = debouncedQ.trim();
      const data = await get('/admin/customers', { params });
      setState({ status: 'ready', data, error: null });
    } catch (err) {
      setState({ status: 'error', data: null, error: err });
    }
  }, [page, debouncedQ]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (id) => {
    try {
      const res = await get(`/admin/customers/${id}`);
      setDetail(res);
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const items = state.data?.items || [];
  const totalPages = state.data?.totalPages ?? 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('customers.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('customers.subtitle')}</p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('customers.addDeliveryBoyBtn')}
        </Button>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder={t('customers.searchPlaceholder')}
          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white pl-9 pr-3 text-[15px]"
        />
      </div>

      {state.status === 'loading' && !state.data && <Skeleton className="h-32 rounded-2xl" />}
      {state.status === 'error' && (
        <ErrorState message={`${t('customers.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}
      {state.data && items.length === 0 && (
        <EmptyState icon={Users} title={t('customers.emptyTitle')} message={t('customers.emptyMessage')} />
      )}

      {items.length > 0 && (
        <div className="space-y-2.5">
          {items.map((c) => (
            <article
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-extrabold text-ink-900">{c.name}</h2>
                  {c.role === 'delivery' && (
                    <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800">
                      {t('customers.roleBadgeDelivery')}
                    </span>
                  )}
                </div>
                <p className="text-sm text-ink-600">
                  {c.email} {c.phone ? `· ${c.phone}` : ''}
                </p>
                <p className="mt-1 text-xs font-semibold text-ink-700 tabular">
                  {t('customers.ordersCount', { count: c.orderCount })} ·{' '}
                  {t('customers.spent', { amount: formatPrice(c.totalSpentPaise) })}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => openDetail(c.id)}>
                {t('customers.viewDetails')}
              </Button>
            </article>
          ))}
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

      <AddDeliveryBoyModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={load} />
      <CustomerDetailModal
        detail={detail}
        onClose={() => setDetail(null)}
        onRoleChange={(updated) => {
          setDetail((cur) => (cur ? { ...cur, customer: { ...cur.customer, role: updated.role } } : cur));
          load();
        }}
      />
    </div>
  );
}
