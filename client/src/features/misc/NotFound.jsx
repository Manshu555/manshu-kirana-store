import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { MapPinOff } from 'lucide-react';
import { EmptyState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="container-page py-10">
      <EmptyState
        icon={MapPinOff}
        title={t('notFound.title')}
        message={t('notFound.message')}
        action={<Button as={Link} to="/">{t('goHome')}</Button>}
      />
    </div>
  );
}
