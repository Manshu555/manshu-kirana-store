import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { CirclePause, Clock, LoaderCircle } from 'lucide-react';
import { formatDay, formatTime } from '../../i18n/formatters.js';

export function StoreStatusBanner() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const waking = useSelector((s) => s.store.serverWaking);
  const status = useSelector((s) => s.store.settings?.status);

  if (waking) {
    return (
      <div className="bg-ink-900 text-white" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-sm font-medium">
          <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          {t('status.waking')}
        </p>
      </div>
    );
  }
  if (!status) return null;
  if (status.ordersPaused) {
    const message = (lng === 'hi' && status.pauseMessageHi) || status.pauseMessage || t('status.pausedDefault');
    return (
      <div className="bg-saffron-500 text-ink-900" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-sm font-semibold">
          <CirclePause className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t('status.paused', { message })}
        </p>
      </div>
    );
  }
  if (!status.isOpen) {
    const p = status.nextOpeningParts;
    const when = p
      ? p.when === 'today'
        ? t('status.opensToday', { time: formatTime(p.time, lng) })
        : p.when === 'tomorrow'
          ? t('status.opensTomorrow', { time: formatTime(p.time, lng) })
          : t('status.opensDay', { day: formatDay(p.day, lng, 'long'), time: formatTime(p.time, lng) })
      : null;
    return (
      <div className="bg-brand-900 text-brand-50" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-sm font-medium">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('status.closedNow')}
            {when ? ` · ${t('status.opens', { when })}` : ''}.{status.schedulesForLater ? ` ${t('status.scheduleLater')}` : ''}
          </span>
        </p>
      </div>
    );
  }
  return null;
}
