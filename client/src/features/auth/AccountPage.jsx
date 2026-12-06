import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Building2, Heart, LayoutDashboard, LogOut, MapPin, Package, Truck, User as UserIcon } from 'lucide-react';
import { Button } from '../../components/ui/Button.jsx';
import { logoutUser } from './authSlice.js';

export default function AccountPage() {
  const { t } = useTranslation('account');
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);
  const wishlistCount = useSelector((s) => s.wishlist.ids.length);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('profile.title') });
  }, [t]);

  if (!user) return null;

  const logout = async (allDevices = false) => {
    await dispatch(logoutUser({ allDevices }));
    navigate('/', { replace: true });
  };

  return (
    <div className="container-page py-8">
      <div className="mx-auto max-w-lg rounded-3xl border border-ink-100 bg-white p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <UserIcon className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm text-ink-500">{t('profile.signedInAs')}</p>
            <h1 className="text-2xl font-extrabold text-ink-900">{user.name}</h1>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-2xl border border-ink-200 p-4 text-base">
          <dt className="text-ink-600">{t('profile.email')}</dt>
          <dd className="font-medium text-ink-900 break-all">{user.email}</dd>
          <dt className="text-ink-600">{t('profile.phone')}</dt>
          <dd className="font-medium text-ink-900 tabular">{user.phone || t('profile.notSet')}</dd>
        </dl>

        <div className="mt-6 flex flex-col gap-3">
          {user.role === 'admin' && (
            <Button as={Link} to="/admin" size="lg" className="w-full justify-start">
              <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
              {t('admin:openDashboard')}
            </Button>
          )}
          {(user.role === 'delivery' || user.role === 'admin') && (
            <Button as={Link} to="/delivery" variant={user.role === 'delivery' ? 'primary' : 'secondary'} size="lg" className="w-full justify-start">
              <Truck className="h-5 w-5" aria-hidden="true" />
              {t('driver:portal.openPortalBtn')}
            </Button>
          )}
          <Button as={Link} to="/orders" variant="secondary" size="lg" className="w-full justify-start">
            <Package className="h-5 w-5 text-brand-700" aria-hidden="true" />
            {t('profile.viewOrders')}
          </Button>
          <Button as={Link} to="/wholesale/account" variant="secondary" size="lg" className="w-full justify-start">
            <Building2 className="h-5 w-5 text-brand-700" aria-hidden="true" />
            {t('wholesale:account.manageBtn')}
          </Button>
          <Button as={Link} to="/account/addresses" variant="secondary" size="lg" className="w-full justify-start">
            <MapPin className="h-5 w-5 text-brand-700" aria-hidden="true" />
            {t('profile.viewAddresses')}
          </Button>
          <Button as={Link} to="/account/wishlist" variant="secondary" size="lg" className="w-full justify-between">
            <span className="inline-flex items-center gap-2">
              <Heart className="h-5 w-5 text-brand-700" aria-hidden="true" />
              {t('profile.viewWishlist')}
            </span>
            <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-sm font-bold text-brand-800">
              {wishlistCount}
            </span>
          </Button>
          <Button as={Link} to="/" size="lg" className="w-full">
            {t('profile.browseStore')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => logout(false)} className="w-full">
            <LogOut className="h-5 w-5" aria-hidden="true" />
            {t('profile.logout')}
          </Button>
          <Button variant="ghost" size="md" onClick={() => logout(true)} className="w-full">
            {t('profile.logoutAll')}
          </Button>
        </div>
      </div>
    </div>
  );
}
