import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleCheck, TriangleAlert, X } from 'lucide-react';
import { cn } from '../../utils/format.js';

const ToastContext = createContext(() => {});

/** Admin feedback toasts: `const toast = useAdminToast(); toast('text', 'success' | 'error')`. */
export function AdminToastProvider({ children }) {
  const { t } = useTranslation();
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((message, tone = 'success') => {
    clearTimeout(timer.current);
    setToast({ message, tone, id: Date.now() });
    timer.current = setTimeout(() => setToast(null), tone === 'error' ? 6000 : 3500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const Icon = toast?.tone === 'error' ? TriangleAlert : CircleCheck;
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[70] flex justify-center px-4">
        {toast && (
          <div
            key={toast.id}
            className="pointer-events-auto flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-ink-900 py-2 pl-4 pr-2 text-[15px] text-white shadow-[var(--shadow-pop)]"
          >
            <Icon className={cn('h-5 w-5 shrink-0', toast.tone === 'error' ? 'text-red-300' : 'text-leaf')} aria-hidden="true" />
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/80 hover:text-white"
              aria-label={t('dismiss')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useAdminToast = () => useContext(ToastContext);
