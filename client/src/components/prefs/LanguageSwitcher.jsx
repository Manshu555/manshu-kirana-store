import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { setLanguage } from '../../i18n/index.js';
import { cn } from '../../utils/format.js';

/** Always-visible "EN | हिं" pill (§7). One tap switches, no reload. */
export function LanguageSwitcher({ className }) {
  const { t, i18n } = useTranslation();
  const current = i18n.language === 'hi' ? 'hi' : 'en';
  const option = (lng, label) => (
    <button
      type="button"
      lang={lng}
      onClick={() => setLanguage(lng)}
      aria-pressed={current === lng}
      className={cn(
        'min-h-11 min-w-11 rounded-full px-2.5 text-sm font-bold transition',
        current === lng ? 'bg-brand-700 text-white' : 'text-ink-700 hover:bg-ink-100',
      )}
    >
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label={t('language.switchTo', { current: t(`language.${current}`) })}
      className={cn('flex items-center gap-0.5 rounded-full border border-ink-200 bg-white p-0.5', className)}
    >
      <Languages className="ml-1.5 hidden h-4 w-4 text-ink-500 xl:block" aria-hidden="true" />
      {option('en', t('language.pillEn'))}
      {option('hi', t('language.pillHi'))}
    </div>
  );
}
