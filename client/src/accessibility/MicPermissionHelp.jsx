import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { Button } from '../components/ui/Button.jsx';
import { Modal } from '../components/ui/Modal.jsx';

export function MicPermissionHelp({ open, errorCode, onClose }) {
  const { t } = useTranslation('a11y');
  const isDenied = errorCode === 'not-allowed' || errorCode === 'service-not-allowed';
  const title = isDenied ? t('micDeniedTitle') : t('voiceSearch');
  const body = isDenied
    ? t('micDeniedBody')
    : errorCode === 'no-speech'
      ? t('micNoSpeech')
      : t('micNetwork');

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl bg-saffron-50 p-3.5 text-sm leading-6 text-ink-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-saffron-700" aria-hidden="true" />
          <p>{body}</p>
        </div>
        <div className="flex justify-end">
          <Button type="button" onClick={onClose}>
            {t('privacyTypeInstead')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
