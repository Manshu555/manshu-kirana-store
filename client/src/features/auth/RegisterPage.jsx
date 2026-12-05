import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Eye, EyeOff, UserPlus } from 'lucide-react';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useVisualMode } from '../../context/VisualModeContext.jsx';
import { readTextSize } from '../../components/prefs/TextSizeToggle.jsx';
import { registerUser } from './authSlice.js';

export default function RegisterPage() {
  const { t, i18n } = useTranslation('account');
  const errorText = useErrorText();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector((s) => s.auth.user);
  const { visualMode } = useVisualMode();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const from = location.state?.from?.pathname || '/';

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('register.title') });
  }, [t]);

  useEffect(() => {
    if (user) navigate(from, { replace: true });
  }, [user, navigate, from]);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await dispatch(
      registerUser({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
        preferences: {
          language: i18n.language === 'hi' ? 'hi' : 'en',
          largeText: readTextSize() !== 'normal',
          visualMode,
        },
      }),
    );
    setSubmitting(false);
    if (registerUser.rejected.match(res)) {
      setError(res.payload);
    }
  };

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="mx-auto max-w-md rounded-3xl border border-ink-100 bg-white p-6 shadow-[var(--shadow-card)] sm:p-8">
        <h1 className="text-2xl font-extrabold text-ink-900">{t('register.title')}</h1>
        <p className="mt-1.5 text-[15px] text-ink-600">{t('register.subtitle')}</p>

        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{errorText(error)}</span>
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-sm font-semibold text-ink-800">
              {t('register.name')}
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-semibold text-ink-800">
              {t('register.email')}
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <label htmlFor="reg-phone" className="block text-sm font-semibold text-ink-800">
              {t('register.phone')}
            </label>
            <input
              id="reg-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              pattern="[6-9][0-9]{9}"
              maxLength={10}
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 tabular focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <p className="mt-1 text-xs text-ink-500">{t('register.phoneHint')}</p>
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-semibold text-ink-800">
              {t('register.password')}
            </label>
            <div className="relative mt-1.5">
              <input
                id="reg-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={100}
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
            <p className="mt-1 text-xs text-ink-500">{t('register.passwordHint')}</p>
          </div>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
            {t('register.submit')}
          </Button>
        </form>

        <p className="mt-6 border-t border-ink-100 pt-5 text-center text-[15px] text-ink-600">
          {t('register.haveAccount')}{' '}
          <Link to="/login" state={location.state} className="inline-flex min-h-11 items-center font-bold text-brand-700 hover:underline">
            {t('register.logIn')}
          </Link>
        </p>
      </div>
    </div>
  );
}
