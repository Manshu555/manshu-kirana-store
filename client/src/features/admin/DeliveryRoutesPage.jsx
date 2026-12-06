import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { get } from '../../api/client.js';
import { cn } from '../../utils/format.js';
import { DeliveryPeoplePanel } from './routes/DeliveryPeoplePanel.jsx';
import { PlanRoutePanel } from './routes/PlanRoutePanel.jsx';
import { RoutesPanel } from './routes/RoutesPanel.jsx';

const TABS = ['plan', 'routes', 'people'];

/** Admin: plan delivery routes from packed orders, assign them, and follow them live. */
export default function DeliveryRoutesPage() {
  const { t } = useTranslation('admin');
  const [tab, setTab] = useState('plan');
  const [people, setPeople] = useState([]);
  const [objective, setObjective] = useState('duration');
  const [focusId, setFocusId] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('routes.title') });
  }, [t]);

  const loadPeople = useCallback(async () => {
    try {
      const data = await get('/admin/delivery-persons');
      setPeople(data.items);
    } catch {
      /* each panel shows its own errors */
    }
  }, []);

  useEffect(() => {
    loadPeople();
    get('/admin/settings')
      .then((d) => setObjective(d.settings?.routing?.objective || 'duration'))
      .catch(() => {});
  }, [loadPeople]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">{t('routes.title')}</h1>
        <p className="mt-1 text-[15px] text-ink-500">{t('routes.subtitle')}</p>
      </div>
      <div role="tablist" aria-label={t('routes.title')} className="flex flex-wrap gap-2 border-b border-ink-200">
        {TABS.map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            id={`tab-${k}`}
            aria-selected={tab === k}
            aria-controls={`panel-${k}`}
            onClick={() => setTab(k)}
            className={cn('-mb-px min-h-11 border-b-2 px-3 text-[15px] font-semibold', tab === k ? 'border-brand-700 text-brand-800' : 'border-transparent text-ink-600 hover:text-ink-900')}
          >
            {t(`routes.tabs.${k}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'plan' && (
          <PlanRoutePanel
            people={people}
            defaultObjective={objective}
            onCreated={(route) => {
              loadPeople();
              setFocusId(route.id);
              setTab('routes');
            }}
          />
        )}
        {tab === 'routes' && <RoutesPanel focusId={focusId} onChanged={loadPeople} />}
        {tab === 'people' && <DeliveryPeoplePanel people={people} onChanged={loadPeople} />}
      </div>
    </div>
  );
}
