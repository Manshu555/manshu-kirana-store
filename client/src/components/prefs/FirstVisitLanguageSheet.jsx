import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Modal } from '../ui/Modal.jsx';
import { setLanguage, storedLanguage } from '../../i18n/index.js';

/** Asks once, on the first visit, which language to use (§22.1). */
export function FirstVisitLanguageSheet() {
  const { t } = useTranslation();
  const settings = useSelector((s) => s.store.settings);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (settings && settings.showFirstVisitLanguagePrompt !== false && !storedLanguage()) setOpen(true);
  }, [settings]);

  const choose = async (lng) => {
    await setLanguage(lng);
    setOpen(false);
  };
  // Closing without choosing keeps the current language and does not ask again
  const close = () => choose(document.documentElement.lang === 'hi' ? 'hi' : 'en');

  return (
    <Modal open={open} onClose={close} title={t('firstVisit.title')}>
      <p className="text-sm text-ink-500">{t('firstVisit.subtitle')}</p>
      <div className="mt-5 grid grid-cols-2 gap-3">
        {[
          ['hi', 'अ', t('firstVisit.continueHi')],
          ['en', 'A', t('firstVisit.continueEn')],
        ].map(([lng, glyph, label]) => (
          <button
            key={lng}
            type="button"
            lang={lng}
            onClick={() => choose(lng)}
            className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-ink-200 bg-white p-4 text-lg font-bold text-ink-900 transition hover:border-brand-600 hover:bg-brand-50 focus-visible:border-brand-600"
          >
            <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-2xl text-brand-700" aria-hidden="true">
              {glyph}
            </span>
            {label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
