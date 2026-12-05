import { useTranslation } from 'react-i18next';
import { Image as ImageIcon } from 'lucide-react';
import { useVisualMode } from '../../context/VisualModeContext.jsx';
import { cn } from '../../utils/format.js';

/** Toggle for Picture Mode on product listings (§23.4). Remembered in localStorage (`mks_visual_mode`). */
export function PictureModeToggle({ className, compact = false }) {
  const { t } = useTranslation('catalog');
  const { visualMode, toggleVisualMode } = useVisualMode();

  return (
    <button
      type="button"
      onClick={toggleVisualMode}
      aria-pressed={visualMode}
      title={t('pictureMode.aria')}
      className={cn(
        'inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition',
        visualMode
          ? 'border-brand-700 bg-brand-700 text-white'
          : 'border-ink-300 bg-white text-ink-800 hover:border-ink-400 hover:bg-ink-50',
        className,
      )}
    >
      <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">{compact ? t('pictureMode.label') : visualMode ? t('pictureMode.on') : t('pictureMode.off')}</span>
    </button>
  );
}
