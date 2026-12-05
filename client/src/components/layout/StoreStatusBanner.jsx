import { useSelector } from 'react-redux';
import { CirclePause, Clock, LoaderCircle } from 'lucide-react';

export function StoreStatusBanner() {
  const waking = useSelector((s) => s.store.serverWaking);
  const status = useSelector((s) => s.store.settings?.status);

  if (waking) {
    return (
      <div className="bg-ink-900 text-white" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-xs font-medium sm:text-sm">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Waking up the store server… this can take up to a minute after a quiet period.
        </p>
      </div>
    );
  }
  if (!status) return null;
  if (status.ordersPaused) {
    return (
      <div className="bg-saffron-500 text-ink-900" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-xs font-semibold sm:text-sm">
          <CirclePause className="h-4 w-4" aria-hidden="true" />
          Orders paused: {status.pauseMessage} You can keep browsing.
        </p>
      </div>
    );
  }
  if (!status.isOpen) {
    return (
      <div className="bg-brand-900 text-brand-50" role="status">
        <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-xs font-medium sm:text-sm">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Store closed now{status.nextOpening ? ` · opens ${status.nextOpening}` : ''}.
            {status.schedulesForLater ? ' You can still order for the next delivery slot.' : ''}
          </span>
        </p>
      </div>
    );
  }
  return null;
}
