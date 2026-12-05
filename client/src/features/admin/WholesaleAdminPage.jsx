import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardList,
  Package,
  PackageOpen,
  Plus,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { get, patch, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn, formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { parseRupees } from './rupees.js';

const TABS = ['overview', 'customers', 'reports', 'crates'];
const RANGES = ['today', '7d', '30d', 'all'];
const ACCOUNT_STATUSES = ['', 'pending', 'approved', 'rejected', 'suspended'];

function StatusPill({ status, t }) {
  const cls =
    status === 'approved'
      ? 'bg-brand-100 text-brand-800'
      : status === 'pending'
        ? 'bg-saffron-100 text-ink-900'
        : 'bg-red-100 text-red-800';
  return <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', cls)}>{t(`wholesale.accountStatuses.${status}`)}</span>;
}

/**
 * Admin Wholesale Management Console (/admin/wholesale).
 * Covers Wholesale Overview, Business Account Approvals, Sales/Brand/Customer Reports,
 * and Optional Returnable Crate Balances & Audit Ledger.
 */
export default function WholesaleAdminPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();

  const [tab, setTab] = useState('overview');
  const [range, setRange] = useState('30d');
  const [overview, setOverview] = useState({ status: 'loading', data: null, error: null });
  const [reports, setReports] = useState({ status: 'idle', data: null, error: null });

  const [accStatusFilter, setAccStatusFilter] = useState('');
  const [accQ, setAccQ] = useState('');
  const debouncedAccQ = useDebounce(accQ, 250);
  const [accounts, setAccounts] = useState({ status: 'idle', items: [], error: null });
  const [reviewModal, setReviewModal] = useState(null); // { account, nextStatus }
  const [reviewNote, setReviewNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  const [cratesData, setCratesData] = useState({ status: 'idle', balances: [], totalPending: 0, ledger: [], error: null });
  const [crateModalOpen, setCrateModalOpen] = useState(false);
  const [crateForm, setCrateForm] = useState({
    customerId: '',
    orderId: '',
    action: 'supply',
    qty: '1',
    depositStr: '0',
    refundStr: '0',
    adjustmentType: 'none',
    note: '',
  });
  const [crateBusy, setCrateBusy] = useState(false);
  const [crateErr, setCrateErr] = useState('');

  useEffect(() => {
    document.title = t('pageTitle', { title: t('wholesale.title') });
  }, [t]);

  const loadOverview = useCallback(async () => {
    setOverview((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const data = await get('/admin/wholesale/overview', { params: { range } });
      setOverview({ status: 'ready', data, error: null });
    } catch (err) {
      setOverview({ status: 'error', data: null, error: err });
    }
  }, [range]);

  const loadAccounts = useCallback(async () => {
    setAccounts((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const params = { limit: 50 };
      if (accStatusFilter) params.status = accStatusFilter;
      if (debouncedAccQ.trim()) params.q = debouncedAccQ.trim();
      const data = await get('/admin/wholesale/accounts', { params });
      setAccounts({ status: 'ready', items: data.items || [], error: null });
    } catch (err) {
      setAccounts({ status: 'error', items: [], error: err });
    }
  }, [accStatusFilter, debouncedAccQ]);

  const loadReports = useCallback(async () => {
    setReports((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const data = await get('/admin/wholesale/reports', { params: { range } });
      setReports({ status: 'ready', data, error: null });
    } catch (err) {
      setReports({ status: 'error', data: null, error: err });
    }
  }, [range]);

  const loadCrates = useCallback(async () => {
    setCratesData((s) => ({ ...s, status: 'loading', error: null }));
    try {
      const [balRes, ledRes, accRes] = await Promise.all([
        get('/admin/wholesale/crates/balances'),
        get('/admin/wholesale/crates/ledger', { params: { limit: 40 } }),
        get('/admin/wholesale/accounts', { params: { limit: 100 } }).catch(() => ({ items: [] })),
      ]);
      setCratesData({
        status: 'ready',
        balances: balRes.items || [],
        totalPending: balRes.totalPendingCrates || 0,
        ledger: ledRes.items || [],
        customers: (accRes.items || []).map((a) => ({
          id: a.user?.id || a.userId,
          label: `${a.businessName} (${a.contactPerson})`,
        })),
        error: null,
      });
    } catch (err) {
      setCratesData({ status: 'error', balances: [], totalPending: 0, ledger: [], customers: [], error: err });
    }
  }, []);

  useEffect(() => {
    if (tab === 'overview') loadOverview();
    else if (tab === 'customers') loadAccounts();
    else if (tab === 'reports') loadReports();
    else if (tab === 'crates') loadCrates();
  }, [tab, loadOverview, loadAccounts, loadReports, loadCrates]);

  const submitReview = async (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    setReviewBusy(true);
    try {
      await patch(`/admin/wholesale/accounts/${reviewModal.account.id}/status`, {
        status: reviewModal.nextStatus,
        adminNote: reviewNote.trim(),
      });
      toast(t('wholesale.toast.accountUpdated'));
      setReviewModal(null);
      setReviewNote('');
      loadAccounts();
      loadOverview();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setReviewBusy(false);
    }
  };

  const openCrateModalFor = (customerId = '') => {
    setCrateErr('');
    setCrateForm({
      customerId,
      orderId: '',
      action: 'supply',
      qty: '1',
      depositStr: '0',
      refundStr: '0',
      adjustmentType: 'none',
      note: '',
    });
    setCrateModalOpen(true);
  };

  const submitCrateMovement = async (e) => {
    e.preventDefault();
    setCrateErr('');
    const qty = Number(crateForm.qty);
    if (!crateForm.customerId || !Number.isInteger(qty) || qty === 0) {
      setCrateErr(t('errors:VALIDATION_FAILED'));
      return;
    }
    const depositPaise = crateForm.action === 'supply' ? parseRupees(crateForm.depositStr || '0') ?? 0 : 0;
    const refundPaise = crateForm.action !== 'supply' ? parseRupees(crateForm.refundStr || '0') ?? 0 : 0;
    setCrateBusy(true);
    try {
      await post('/admin/wholesale/crates/movements', {
        customerId: crateForm.customerId,
        orderId: crateForm.orderId.trim() || null,
        action: crateForm.action,
        qty,
        depositCharged: depositPaise,
        refundOrCreditAdjustment: refundPaise,
        adjustmentType: crateForm.action === 'supply' ? 'none' : crateForm.adjustmentType,
        note: crateForm.note.trim(),
      });
      toast(t('wholesale.toast.crateRecorded'));
      setCrateModalOpen(false);
      loadCrates();
      loadOverview();
    } catch (err) {
      setCrateErr(errorText(err));
    } finally {
      setCrateBusy(false);
    }
  };

  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('wholesale.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('wholesale.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button as={Link} to="/admin/orders?orderType=wholesale" variant="secondary" size="sm">
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            {t('wholesale.viewWholesaleOrders')}
          </Button>
          <Button as={Link} to="/admin/products" variant="secondary" size="sm">
            <Package className="h-4 w-4" aria-hidden="true" />
            {t('wholesale.configureProducts')}
          </Button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 pb-3">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                'min-h-11 rounded-xl px-4 text-sm font-bold transition',
                tab === key ? 'bg-brand-700 text-white' : 'bg-white text-ink-700 hover:bg-ink-100',
              )}
            >
              {t(`wholesale.tabs.${key}`)}
            </button>
          ))}
        </div>

        {(tab === 'overview' || tab === 'reports') && (
          <div className="flex items-center gap-1.5 rounded-xl bg-white p-1 border border-ink-200">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  'min-h-9 rounded-lg px-3 text-xs font-bold transition',
                  range === r ? 'bg-brand-700 text-white' : 'text-ink-600 hover:bg-ink-50',
                )}
              >
                {t(`wholesale.ranges.${r}`)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {overview.status === 'loading' && <Skeleton className="h-40 rounded-2xl" />}
          {overview.status === 'error' && <ErrorState message={errorText(overview.error)} onRetry={loadOverview} />}
          {overview.data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  { label: t('wholesale.kpi.totalOrders'), value: overview.data.totalWholesaleOrders, Icon: ClipboardList },
                  { label: t('wholesale.kpi.pendingOrders'), value: overview.data.pendingOrders, Icon: TrendingUp },
                  { label: t('wholesale.kpi.completedOrders'), value: overview.data.completedOrders, Icon: CheckCircle2 },
                  { label: t('wholesale.kpi.revenue'), value: formatPrice(overview.data.wholesaleRevenuePaise), Icon: BarChart3 },
                  { label: t('wholesale.kpi.pendingCrates'), value: overview.data.pendingCrateReturns, Icon: PackageOpen },
                ].map((k) => {
                  const Icon = k.Icon;
                  return (
                    <div key={k.label} className="rounded-2xl border border-ink-100 bg-white p-4">
                      <p className="flex items-center justify-between text-xs font-semibold text-ink-500">
                        {k.label}
                        <Icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
                      </p>
                      <p className="mt-1.5 text-2xl font-extrabold text-ink-900 tabular">{k.value}</p>
                    </div>
                  );
                })}
              </div>

              {overview.data.pendingAccountApprovals > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-saffron-300 bg-saffron-50 p-4">
                  <p className="font-bold text-ink-900">
                    {t('wholesale.pendingApprovalsBanner', { count: overview.data.pendingAccountApprovals })}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => {
                      setAccStatusFilter('pending');
                      setTab('customers');
                    }}
                  >
                    {t('wholesale.reviewNow')}
                  </Button>
                </div>
              )}

              <section className="rounded-2xl border border-ink-100 bg-white p-5">
                <h2 className="text-lg font-extrabold text-ink-900">{t('wholesale.popularBulkTitle')}</h2>
                {overview.data.popularBulkProducts?.length ? (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-ink-100 text-xs text-ink-500">
                        <tr>
                          <th className="py-2 pr-3">SKU</th>
                          <th className="py-2 pr-3">{t('wholesale.cols.product')}</th>
                          <th className="py-2 pr-3">{t('wholesale.cols.packaging')}</th>
                          <th className="py-2 pr-3">{t('wholesale.cols.qtySold')}</th>
                          <th className="py-2">{t('wholesale.cols.revenue')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {overview.data.popularBulkProducts.map((p) => (
                          <tr key={p.sku}>
                            <td className="py-2 pr-3 font-mono text-xs text-ink-600">{p.sku}</td>
                            <td className="py-2 pr-3 font-semibold text-ink-900">{p.name}</td>
                            <td className="py-2 pr-3 capitalize text-ink-600">{p.packagingType}</td>
                            <td className="py-2 pr-3 font-bold tabular">{p.totalQty}</td>
                            <td className="py-2 font-bold tabular">{formatPrice(p.revenuePaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-ink-600">{t('wholesale.noBulkOrdersYet')}</p>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 2: WHOLESALE CUSTOMERS */}
      {tab === 'customers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink-100 bg-white p-4">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                type="search"
                value={accQ}
                onChange={(e) => setAccQ(e.target.value)}
                placeholder={t('wholesale.searchAccountsPlaceholder')}
                className="min-h-11 w-full rounded-xl border border-ink-200 pl-9 pr-3 text-sm"
              />
            </div>
            <select
              value={accStatusFilter}
              onChange={(e) => setAccStatusFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold"
            >
              {ACCOUNT_STATUSES.map((s) => (
                <option key={s || 'all'} value={s}>
                  {s ? t(`wholesale.accountStatuses.${s}`) : t('wholesale.allStatuses')}
                </option>
              ))}
            </select>
          </div>

          {accounts.status === 'loading' && <Skeleton className="h-36 rounded-2xl" />}
          {accounts.status === 'error' && <ErrorState message={errorText(accounts.error)} onRetry={loadAccounts} />}
          {accounts.status === 'ready' && !accounts.items.length && (
            <EmptyState icon={Building2} title={t('wholesale.noAccountsTitle')} message={t('wholesale.noAccountsMsg')} />
          )}

          <div className="space-y-3">
            {accounts.items.map((acc) => (
              <article key={acc.id} className="rounded-2xl border border-ink-100 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-ink-900">{acc.businessName}</h2>
                      <StatusPill status={acc.status} t={t} />
                      {acc.gstin && <span className="rounded bg-ink-100 px-2 py-0.5 font-mono text-xs">{acc.gstin}</span>}
                    </div>
                    <p className="mt-1 text-sm text-ink-700">
                      {acc.contactPerson} · {acc.phone} · {acc.businessType}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {acc.businessAddress} – {acc.pincode}
                    </p>
                    {acc.adminNote && <p className="mt-1 text-xs font-semibold text-ink-700">{acc.adminNote}</p>}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {acc.status !== 'approved' && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setReviewNote('');
                          setReviewModal({ account: acc, nextStatus: 'approved' });
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        {t('wholesale.actions.approve')}
                      </Button>
                    )}
                    {acc.status !== 'rejected' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setReviewNote('');
                          setReviewModal({ account: acc, nextStatus: 'rejected' });
                        }}
                      >
                        {t('wholesale.actions.reject')}
                      </Button>
                    )}
                    {acc.status === 'approved' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setReviewNote('');
                          setReviewModal({ account: acc, nextStatus: 'suspended' });
                        }}
                      >
                        <ShieldAlert className="h-4 w-4 text-red-700" aria-hidden="true" />
                        {t('wholesale.actions.suspend')}
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SALES & BRAND REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          {reports.status === 'loading' && <Skeleton className="h-44 rounded-2xl" />}
          {reports.status === 'error' && <ErrorState message={errorText(reports.error)} onRetry={loadReports} />}
          {reports.data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {['retail', 'wholesale'].map((mode) => {
                  const row = reports.data.retailVsWholesale?.[mode] || { ordersCount: 0, deliveredCount: 0, revenuePaise: 0 };
                  return (
                    <div key={mode} className="rounded-2xl border border-ink-100 bg-white p-5">
                      <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">
                        {t(`wholesale.modes.${mode}`)}
                      </h2>
                      <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular">{formatPrice(row.revenuePaise)}</p>
                      <p className="mt-1 text-xs text-ink-600">
                        {t('wholesale.reportOrderCounts', { total: row.ordersCount, delivered: row.deliveredCount })}
                      </p>
                    </div>
                  );
                })}
              </div>

              <section className="rounded-2xl border border-ink-100 bg-white p-5">
                <h2 className="text-lg font-extrabold text-ink-900">{t('wholesale.reports.brandTitle')}</h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-ink-100 text-xs text-ink-500">
                      <tr>
                        <th className="py-2 pr-3">{t('wholesale.cols.brand')}</th>
                        <th className="py-2 pr-3">{t('wholesale.cols.qtySold')}</th>
                        <th className="py-2">{t('wholesale.cols.revenue')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {(reports.data.brandSales || []).map((b) => (
                        <tr key={b.brand}>
                          <td className="py-2 pr-3 font-bold text-ink-900">{b.brand}</td>
                          <td className="py-2 pr-3 tabular">{b.totalQty}</td>
                          <td className="py-2 font-bold tabular">{formatPrice(b.revenuePaise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-2xl border border-ink-100 bg-white p-5">
                <h2 className="text-lg font-extrabold text-ink-900">{t('wholesale.reports.customerHistoryTitle')}</h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-ink-100 text-xs text-ink-500">
                      <tr>
                        <th className="py-2 pr-3">{t('wholesale.cols.customer')}</th>
                        <th className="py-2 pr-3">{t('wholesale.cols.ordersCount')}</th>
                        <th className="py-2 pr-3">{t('wholesale.cols.totalSpent')}</th>
                        <th className="py-2">{t('wholesale.cols.lastOrder')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {(reports.data.customerHistory || []).map((c) => (
                        <tr key={c.customerId}>
                          <td className="py-2 pr-3">
                            <span className="font-bold text-ink-900">{c.businessName || c.name}</span>
                            {c.phone && <span className="block text-xs text-ink-500">{c.phone}</span>}
                          </td>
                          <td className="py-2 pr-3 tabular">{c.ordersCount}</td>
                          <td className="py-2 pr-3 font-bold tabular">{formatPrice(c.totalSpentPaise)}</td>
                          <td className="py-2 text-xs text-ink-600">
                            {c.lastOrderAt ? dateFmt.format(new Date(c.lastOrderAt)) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 4: OPTIONAL CRATE LEDGER */}
      {tab === 'crates' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4">
            <div>
              <h2 className="text-base font-extrabold text-ink-900">{t('wholesale.crates.heading')}</h2>
              <p className="text-xs text-ink-600">{t('wholesale.crates.optionalNote')}</p>
            </div>
            <Button size="sm" onClick={() => openCrateModalFor('')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('wholesale.crates.recordBtn')}
            </Button>
          </div>

          {cratesData.status === 'loading' && <Skeleton className="h-40 rounded-2xl" />}
          {cratesData.status === 'error' && <ErrorState message={errorText(cratesData.error)} onRetry={loadCrates} />}
          {cratesData.status === 'ready' && (
            <>
              <section className="rounded-2xl border border-ink-100 bg-white p-5">
                <h3 className="text-base font-extrabold text-ink-900">
                  {t('wholesale.crates.balancesTitle', { total: cratesData.totalPending })}
                </h3>
                {!cratesData.balances.length ? (
                  <p className="mt-3 text-sm text-ink-600">{t('wholesale.crates.noBalances')}</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-ink-100 text-xs text-ink-500">
                        <tr>
                          <th className="py-2 pr-3">{t('wholesale.cols.customer')}</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.supplied')}</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.returned')}</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.balance')}</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.depositHeld')}</th>
                          <th className="py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {cratesData.balances.map((row) => (
                          <tr key={row.customerId}>
                            <td className="py-2 pr-3">
                              <span className="font-bold text-ink-900">{row.businessName || row.customerName}</span>
                              {row.customerPhone && <span className="block text-xs text-ink-500">{row.customerPhone}</span>}
                            </td>
                            <td className="py-2 pr-3 tabular">{row.supplied}</td>
                            <td className="py-2 pr-3 tabular">{row.returned}</td>
                            <td className="py-2 pr-3 font-extrabold text-brand-800 tabular">{row.balance}</td>
                            <td className="py-2 pr-3 tabular">{formatPrice(row.netDepositHeld)}</td>
                            <td className="py-2 text-right">
                              <Button size="sm" variant="secondary" onClick={() => openCrateModalFor(row.customerId)}>
                                {t('wholesale.crates.adjustBtn')}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-ink-100 bg-white p-5">
                <h3 className="text-base font-extrabold text-ink-900">{t('wholesale.crates.auditTitle')}</h3>
                {!cratesData.ledger.length ? (
                  <p className="mt-3 text-sm text-ink-600">{t('wholesale.crates.noLedger')}</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="border-b border-ink-100 text-xs text-ink-500">
                        <tr>
                          <th className="py-2 pr-3">{t('wholesale.cols.date')}</th>
                          <th className="py-2 pr-3">{t('wholesale.cols.customer')}</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.action')}</th>
                          <th className="py-2 pr-3">Δ</th>
                          <th className="py-2 pr-3">{t('wholesale.crates.balance')}</th>
                          <th className="py-2">{t('wholesale.cols.note')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {cratesData.ledger.map((e) => (
                          <tr key={e.id}>
                            <td className="py-2 pr-3 whitespace-nowrap text-xs text-ink-600">
                              {e.createdAt ? dateFmt.format(new Date(e.createdAt)) : '—'}
                            </td>
                            <td className="py-2 pr-3 font-semibold text-ink-900">
                              {e.businessName || e.customer?.name || '—'}
                            </td>
                            <td className="py-2 pr-3 capitalize">{e.action}</td>
                            <td className="py-2 pr-3 font-bold tabular">
                              {e.deltaCrates >= 0 ? `+${e.deltaCrates}` : e.deltaCrates}
                            </td>
                            <td className="py-2 pr-3 tabular">{e.newBalance}</td>
                            <td className="py-2 text-xs text-ink-600">{e.note || e.orderId || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* Review Account Modal */}
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={reviewModal ? `${t(`wholesale.actions.${reviewModal.nextStatus === 'approved' ? 'approve' : reviewModal.nextStatus === 'rejected' ? 'reject' : 'suspend'}`)} · ${reviewModal.account.businessName}` : ''}
      >
        <form onSubmit={submitReview} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('wholesale.adminNoteLabel')}</span>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              className="w-full rounded-xl border border-ink-200 p-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReviewModal(null)}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={reviewBusy}>
              {t('common:confirm')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Crate Movement Modal */}
      <Modal open={crateModalOpen} onClose={() => setCrateModalOpen(false)} title={t('wholesale.crates.recordBtn')}>
        <form onSubmit={submitCrateMovement} className="space-y-3.5">
          {crateErr && (
            <p role="alert" className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {crateErr}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.cols.customer')} *</span>
            <select
              required
              value={crateForm.customerId}
              onChange={(e) => setCrateForm((f) => ({ ...f, customerId: e.target.value }))}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="">{t('wholesale.crates.selectCustomer')}</option>
              {(cratesData.customers || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.action')} *</span>
              <select
                value={crateForm.action}
                onChange={(e) => setCrateForm((f) => ({ ...f, action: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
              >
                <option value="supply">{t('wholesale.crates.actions.supply')}</option>
                <option value="return">{t('wholesale.crates.actions.return')}</option>
                <option value="adjustment">{t('wholesale.crates.actions.adjustment')}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.qtyLabel')} *</span>
              <input
                type="number"
                required
                value={crateForm.qty}
                onChange={(e) => setCrateForm((f) => ({ ...f, qty: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.orderIdOpt')}</span>
            <input
              type="text"
              value={crateForm.orderId}
              onChange={(e) => setCrateForm((f) => ({ ...f, orderId: e.target.value }))}
              placeholder="ORD-..."
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>

          {crateForm.action === 'supply' ? (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.depositRupees')}</span>
              <input
                type="text"
                inputMode="decimal"
                value={crateForm.depositStr}
                onChange={(e) => setCrateForm((f) => ({ ...f, depositStr: e.target.value }))}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
              />
            </label>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.adjType')}</span>
                <select
                  value={crateForm.adjustmentType}
                  onChange={(e) => setCrateForm((f) => ({ ...f, adjustmentType: e.target.value }))}
                  className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                >
                  <option value="none">{t('wholesale.crates.adjTypes.none')}</option>
                  <option value="refund">{t('wholesale.crates.adjTypes.refund')}</option>
                  <option value="credit">{t('wholesale.crates.adjTypes.credit')}</option>
                  <option value="charge">{t('wholesale.crates.adjTypes.charge')}</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.crates.adjRupees')}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={crateForm.refundStr}
                  onChange={(e) => setCrateForm((f) => ({ ...f, refundStr: e.target.value }))}
                  className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                />
              </label>
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('wholesale.cols.note')}</span>
            <textarea
              rows={2}
              value={crateForm.note}
              onChange={(e) => setCrateForm((f) => ({ ...f, note: e.target.value }))}
              className="w-full rounded-xl border border-ink-200 p-2.5 text-sm"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCrateModalOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" loading={crateBusy}>
              {t('common:save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
