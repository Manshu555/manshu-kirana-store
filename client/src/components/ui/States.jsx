import { useTranslation } from 'react-i18next';
import { PackageSearch, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from './Button.jsx';

export function EmptyState({ icon: Icon = PackageSearch, title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-12 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-brand-700">
        <Icon className="h-7 w-7" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-lg font-bold text-ink-900">{title}</h3>
      {message && <p className="mt-1 max-w-sm text-[15px] text-ink-500">{message}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center justify-center rounded-2xl border border-red-100 bg-red-50/60 px-6 py-10 text-center">
      <TriangleAlert className="h-8 w-8 text-red-600" aria-hidden="true" />
      <p className="mt-3 max-w-md text-[15px] font-medium text-ink-700">{message || t('somethingWrong')}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t('tryAgain')}
        </Button>
      )}
    </div>
  );
}
