import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Header } from '../components/layout/Header.jsx';
import { Footer } from '../components/layout/Footer.jsx';
import { MobileBottomNav } from '../components/layout/MobileBottomNav.jsx';
import { CartDrawer } from '../features/cart/CartDrawer.jsx';
import { CartToast } from '../components/ui/Toast.jsx';
import { FirstVisitLanguageSheet } from '../components/prefs/FirstVisitLanguageSheet.jsx';
import { fetchSettings } from '../features/store/storeSlice.js';
import { fetchCategories } from '../features/catalog/catalogSlice.js';
import { detectLanguage, setLanguage } from '../i18n/index.js';

export function StoreLayout() {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const settingsStatus = useSelector((s) => s.store.status);
  const defaultLanguage = useSelector((s) => s.store.settings?.defaultLanguage);
  const catStatus = useSelector((s) => s.catalog.categories.status);

  useEffect(() => {
    if (settingsStatus === 'idle') dispatch(fetchSettings());
    if (catStatus === 'idle') dispatch(fetchCategories());
  }, [dispatch, settingsStatus, catStatus]);

  // Store default applies only when neither a saved choice nor the browser says otherwise (§22.1)
  useEffect(() => {
    if (defaultLanguage === 'hi' && !detectLanguage()) setLanguage('hi', { persist: false });
  }, [defaultLanguage]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:shadow">
        {t('skipToContent')}
      </a>
      <Header />
      <main id="main" className="flex-1 pb-24 md:pb-0">
        <Outlet />
      </main>
      <Footer />
      <MobileBottomNav />
      <CartDrawer />
      <CartToast />
      <FirstVisitLanguageSheet />
    </div>
  );
}
