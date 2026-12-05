import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ChevronRight, CircleHelp, Inbox, RefreshCw } from 'lucide-react';
import { get } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { formatStatValue, hasOrderActivity, overviewSections } from './overviewCards.js';

const RANGES = ['today', '7d', '30d'];

function StatCard({ card }) {
  const { t } = useTranslation('admin');
  const body = (
    <>
      <span className="text-sm font-semibold text-ink-700">{t(`overview.cards.${card.key}`)}</span>
      <span
        className={cn(
          'mt-1 block font-extrabold tabular-nums text-ink-900',
          card.emphasis ? 'text-3xl' : 'text-2xl',
          card.attention && 'text-saffron-700',
        )}
        data-testid={`stat-${card.key}`}
      >
        {formatStatValue(card)}
      </span>
      {card.ordersHint !== undefined && (
        <span className="mt-1 block text-sm text-ink-500">{t('overview.hints.orders', { count: card.ordersHint })}</span>
      )}
      {card.variantsHint && <span className="mt-1 block text-sm text-ink-500">{t('overview.hints.variants')}</span>}
    </>
  );
  const base = cn(
    'block rounded-2xl border bg-white p-4',
    card.attention ? 'border-saffron-500' : 'border-ink-100',
  );
  if (!card.to) return <div className={base}>{body}</div>;
  return (
    <Link to={card.to} className={cn(base, 'relative pr-9 transition-colors hover:border-brand-600')}>
      {body}
      <ChevronRight className="absolute right-3 top-4 h-5 w-5 text-ink-400" aria-hidden="true" />
    </Link>
  );
}

function OverviewSkeleton() {
  const { t } = useTranslation('admin');
  return (
    <div role="status" aria-label={t('overview.loading')} className="space-y-8">
      {[4, 4, 5].map((n, i) => (
        <div key={i}>
          <Skeleton className="mb-3 h-5 w-40" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: n }, (_, j) => (
              <Skeleton key={j} className="h-24 rounded-2xl" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Definitions({ timezone }) {
  const { t } = useTranslation('admin');
  return (
    <details className="group rounded-2xl border border-ink-100 bg-white">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold text-ink-900">
        <CircleHelp className="h-5 w-5 text-brand-700" aria-hidden="true" />
        {t('overview.definitions.title')}
        <ChevronRight className="ml-auto h-5 w-5 text-ink-400 transition-transform group-open:rotate-90" aria-hidden="true" />
      </summary>
      <ul className="list-disc space-y-2 px-4 pb-4 pl-9 text-[15px] text-ink-700">
        <li>{t('overview.definitions.period', { timezone })}</li>
        <li>{t('overview.definitions.placed')}</li>
        <li>{t('overview.definitions.revenue')}</li>
        <li>{t('overview.definitions.refunded')}</li>
        <li>{t('overview.definitions.net')}</li>
        <li>{t('overview.definitions.current')}</li>
        <li>{t('overview.definitions.money')}</li>
      </ul>
    </details>
  );
}

/** Admin overview (Phase 6.1): live numbers from GET /admin/stats. No mock data. */
export default function OverviewPage() {
  const { t, i18n } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [range, setRange] = useState('today');
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  // Latest values for the loader without making it change (a language switch must not refetch).
  const ui = useRef({ t, toast, hasData: false });
  ui.current = { t, toast, hasData: Boolean(state.data) };

  useEffect(() => {
    document.title = t('pageTitle', { title: t('overview.title') });
  }, [t]);

  const load = useCallback(
    async ({ manual = false } = {}) => {
      const call = ++latest.current;
      if (manual) setRefreshing(true);
      else setState((s) => ({ ...s, status: s.data ? s.status : 'loading', error: null }));
      try {
        const data = await get('/admin/stats', { params: { range } });
        if (call !== latest.current) return;
        setState({ status: 'ready', data, error: null });
        if (manual) ui.current.toast(ui.current.t('toast.refreshed'));
      } catch (err) {
        if (call !== latest.current) return;
        // Keep the last numbers on screen if there are any; otherwise show the error state.
        if (ui.current.hasData) ui.current.toast(ui.current.t('toast.refreshFailed'), 'error');
        setState((s) => (s.data ? s : { status: 'error', data: null, error: err }));
      } finally {
        if (call === latest.current) setRefreshing(false);
      }
    },
    [range],
  );

  useEffect(() => {
    load();
  }, [load]);

  const data = state.data;
  const time = data
    ? new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' }).format(
        new Date(data.generatedAt),
      )
    : null;
  const stale = data && data.range !== range;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('overview.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('overview.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t('overview.rangeLabel')} className="flex rounded-xl border border-ink-200 bg-white p-1">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={cn(
                  'min-h-11 rounded-lg px-3 text-sm font-bold transition-colors',
                  range === r ? 'bg-brand-700 text-white' : 'text-ink-700 hover:bg-ink-100',
                )}
              >
                {t(`overview.range.${r}`)}
              </button>
            ))}
          </div>
          <Button variant="secondary" size="sm" onClick={() => load({ manual: true })} loading={refreshing} disabled={state.status === 'loading'}>
            {!refreshing && <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {t('overview.refresh')}
          </Button>
        </div>
      </div>
      {time && <p className="text-sm text-ink-500">{t('overview.updatedAt', { time })}</p>}

      {state.status === 'loading' && !data && <OverviewSkeleton />}
      {state.status === 'error' && !data && (
        <ErrorState message={`${t('overview.loadFailed')} ${errorText(state.error)}`} onRetry={() => load()} />
      )}

      {data && (
        <div className={cn('space-y-8 transition-opacity', stale && 'opacity-60')} aria-busy={stale || undefined}>
          {overviewSections(data).map((section) => {
            const showEmpty = section.key === 'orders' && !hasOrderActivity(data);
            if (section.key === 'revenue' && !hasOrderActivity(data)) return null;
            return (
              <section key={section.key} aria-labelledby={`sec-${section.key}`}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
                  <h2 id={`sec-${section.key}`} className="text-lg font-bold text-ink-900">
                    {t(`overview.sections.${section.key}`)}
                  </h2>
                  {section.scope === 'current' && <span className="text-sm text-ink-500">{t('overview.hints.allTime')}</span>}
                </div>
                {showEmpty ? (
                  <EmptyState icon={Inbox} title={t('overview.noOrders.title')} message={t('overview.noOrders.message')} />
                ) : (
                  <div className={cn('grid grid-cols-2 gap-3', section.cards.length > 4 ? 'md:grid-cols-3 xl:grid-cols-5' : 'md:grid-cols-4')}>
                    {section.cards.map((card) => (
                      <StatCard key={card.key} card={card} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          <Definitions timezone={data.timezone} />
        </div>
      )}
    </div>
  );
}
