import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { LogOut, Menu, Store } from 'lucide-react';
import { LogoMark } from '../components/brand/Logo.jsx';
import { LanguageSwitcher } from '../components/prefs/LanguageSwitcher.jsx';
import { Drawer } from '../components/ui/Modal.jsx';
import { logoutUser } from '../features/auth/authSlice.js';
import { ADMIN_SECTIONS } from '../features/admin/adminNav.js';
import { AdminToastProvider } from '../features/admin/AdminToast.jsx';
import { cn } from '../utils/format.js';

function AdminNav({ onNavigate }) {
  const { t } = useTranslation('admin');
  return (
    <nav aria-label={t('navLabel')}>
      <ul className="space-y-1">
        {ADMIN_SECTIONS.map(({ key, path, icon: Icon, end }) => (
          <li key={key}>
            <NavLink
              to={path}
              end={end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors',
                  isActive ? 'bg-brand-700 text-white' : 'text-ink-700 hover:bg-ink-100',
                )
              }
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t(`nav.${key}`)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Admin shell (Phase 6.0): sidebar on large screens, a top bar with a menu drawer below 1024 px.
 * Rendered inside AdminRoute; the API enforces admin access on every request regardless.
 */
export function AdminLayout() {
  const { t } = useTranslation('admin');
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const user = useSelector((s) => s.auth.user);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  const logout = async () => {
    await dispatch(logoutUser());
    navigate('/login', { replace: true });
  };

  const brand = (
    <Link to="/admin" className="flex min-h-11 items-center gap-2.5" aria-label={t('storeAdmin')}>
      <LogoMark className="h-9 w-9" />
      <span className="text-base font-extrabold text-ink-900">{t('storeAdmin')}</span>
    </Link>
  );

  const footerActions = (
    <div className="space-y-2">
      {user?.name && <p className="truncate px-1 text-sm text-ink-500">{t('signedInAs', { name: user.name })}</p>}
      <Link to="/" className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-ink-700 hover:bg-ink-100">
        <Store className="h-5 w-5" aria-hidden="true" /> {t('viewStore')}
      </Link>
      <button
        type="button"
        onClick={logout}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold text-ink-700 hover:bg-ink-100"
      >
        <LogOut className="h-5 w-5" aria-hidden="true" /> {t('logout')}
      </button>
    </div>
  );

  return (
    <AdminToastProvider>
      <div className="min-h-dvh bg-surface lg:flex">
        <a
          href="#admin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:shadow"
        >
          {t('common:skipToContent')}
        </a>

        {/* Large screens: fixed sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col gap-6 border-r border-ink-100 bg-white p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:overflow-y-auto">
          {brand}
          <div className="flex-1">
            <AdminNav />
          </div>
          {footerActions}
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-ink-100 bg-white/95 px-3 py-2 backdrop-blur sm:px-5">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="grid h-11 w-11 place-items-center rounded-xl text-ink-700 hover:bg-ink-100 lg:hidden"
                aria-label={t('openMenu')}
                aria-expanded={menuOpen}
              >
                <Menu className="h-6 w-6" />
              </button>
              <div className="lg:hidden">{brand}</div>
            </div>
            <LanguageSwitcher />
          </header>

          <main id="admin-main" className="mx-auto w-full max-w-6xl px-3 py-5 sm:px-5 lg:px-8 lg:py-8">
            <Outlet />
          </main>
        </div>

        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title={t('menu')} footer={footerActions}>
          <div className="p-4">
            <AdminNav onNavigate={() => setMenuOpen(false)} />
          </div>
        </Drawer>
      </div>
    </AdminToastProvider>
  );
}
