import { useTranslation } from 'react-i18next';
import { Mic, Shield } from 'lucide-react';
import { Button } from '../components/ui/Button.jsx';
import { Modal } from '../components/ui/Modal.jsx';

export function VoicePrivacyNotice({ open, onContinue, onClose }) {
  const { t } = useTranslation('a11y');
  return (
    <Modal open={open} onClose={onClose} title={t('privacyTitle')}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl bg-brand-50 p-3.5 text-sm leading-6 text-ink-800">
          <Shield className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
          <p>{t('privacyBody')}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('privacyTypeInstead')}
          </Button>
          <Button type="button" onClick={onContinue}>
            <Mic className="h-4 w-4" aria-hidden="true" />
            {t('privacyContinue')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
