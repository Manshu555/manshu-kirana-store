import { useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Hammer } from 'lucide-react';
import { EmptyState } from '../../components/ui/States.jsx';
import { Button } from '../../components/ui/Button.jsx';

/** Honest placeholder for screens scheduled in a later build phase. `titleKey` is in common:comingSoon. */
export default function ComingSoon({ titleKey, phase }) {
  const { t } = useTranslation();
  const title = t(`comingSoon.${titleKey}`);
  useEffect(() => {
    document.title = t('pageTitle', { title });
  }, [t, title]);
  return (
    <div className="container-page py-10">
      <EmptyState
        icon={Hammer}
        title={t('comingSoon.title', { title })}
        message={t('comingSoon.message', { phase })}
        action={<Button as={Link} to="/">{t('continueShopping')}</Button>}
      />
    </div>
  );
}
