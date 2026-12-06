import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Eye, EyeOff, LogIn } from 'lucide-react';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { loginUser } from './authSlice.js';

export default function LoginPage() {
  const { t } = useTranslation('account');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector((s) => s.auth.user);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const from = location.state?.from?.pathname || null;

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('login.title') });
  }, [t]);

  useEffect(() => {
    if (user) {
      navigate(from || (user.role === 'delivery' ? '/delivery' : '/'), { replace: true });
    }
  }, [user, navigate, from]);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await dispatch(loginUser({ email: email.trim(), password }));
    setSubmitting(false);
    if (loginUser.rejected.match(res)) {
      setError(res.payload);
    }
  };

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="mx-auto max-w-md rounded-3xl border border-ink-100 bg-white p-6 shadow-[var(--shadow-card)] sm:p-8">
        <h1 className="text-2xl font-extrabold text-ink-900">{t('login.title')}</h1>
        <p className="mt-1.5 text-[15px] text-ink-600">{t('login.subtitle')}</p>

        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{errorText(error)}</span>
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-semibold text-ink-800">
              {t('login.email')}
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="block text-sm font-semibold text-ink-800">
                {t('login.password')}
              </label>
              <Link to="/forgot-password" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
                {t('login.forgot')}
              </Link>
            </div>
            <div className="relative mt-0.5">
              <input
                id="login-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 w-full rounded-xl border border-ink-300 pl-3.5 pr-12 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? t('hidePassword') : t('showPassword')}
                className="absolute right-0.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-lg text-ink-500 hover:bg-ink-100"
              >
                {showPw ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            <LogIn className="h-5 w-5" aria-hidden="true" />
            {t('login.submit')}
          </Button>
        </form>

        <p className="mt-6 border-t border-ink-100 pt-5 text-center text-[15px] text-ink-600">
          {t('login.noAccount')}{' '}
          <Link to="/register" state={location.state} className="inline-flex min-h-11 items-center font-bold text-brand-700 hover:underline">
            {t('login.createAccount')}
          </Link>
        </p>
      </div>
    </div>
  );
}
