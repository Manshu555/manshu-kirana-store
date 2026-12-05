import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';

export default function ForgotPasswordPage() {
  const { t } = useTranslation('account');
  const errorText = useErrorText();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('forgot.title') });
  }, [t]);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await post('/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="mx-auto max-w-md rounded-3xl border border-ink-100 bg-white p-6 shadow-[var(--shadow-card)] sm:p-8">
        <h1 className="text-2xl font-extrabold text-ink-900">{t('forgot.title')}</h1>
        <p className="mt-1.5 text-[15px] text-ink-600">{t('forgot.subtitle')}</p>

        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{errorText(error)}</span>
          </div>
        )}

        {sent ? (
          <div className="mt-5 space-y-4">
            <div role="status" className="flex items-start gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm font-medium text-brand-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
              <span>{t('forgot.sent')}</span>
            </div>
            <p className="text-sm text-ink-600">{t('forgot.whatsappHelp')}</p>
            <Button as={Link} to="/login" size="lg" className="w-full">
              {t('forgot.backToLogin')}
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="forgot-email" className="block text-sm font-semibold text-ink-800">
                {t('forgot.email')}
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              <Mail className="h-5 w-5" aria-hidden="true" />
              {t('forgot.submit')}
            </Button>

            <div className="text-center">
              <Link to="/login" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
                {t('forgot.backToLogin')}
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
