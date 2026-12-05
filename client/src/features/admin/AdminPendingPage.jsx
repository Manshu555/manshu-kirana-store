import { useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Hammer } from 'lucide-react';
import { EmptyState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { ADMIN_SECTIONS } from './adminNav.js';

/** Honest placeholder for an admin section that a later Phase 6 step builds. Shows no data. */
export default function AdminPendingPage({ section }) {
  const { t } = useTranslation('admin');
  const meta = ADMIN_SECTIONS.find((s) => s.key === section);
  const title = t(`nav.${section}`);
  useEffect(() => {
    document.title = t('pageTitle', { title });
  }, [t, title]);
  return (
    <div>
      <h1 className="mb-5 text-2xl font-extrabold text-ink-900">{title}</h1>
      <EmptyState
        icon={Hammer}
        title={t('pending.title', { title })}
        message={t('pending.message', { step: meta?.step })}
        action={
          <Button as={Link} to="/admin" variant="secondary">
            {t('pending.back')}
          </Button>
        }
      />
    </div>
  );
}
