import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { StoreLayout } from '../layouts/StoreLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { AdminRoute } from './AdminRoute.jsx';
import { ADMIN_SECTIONS } from '../features/admin/adminNav.js';
import HomePage from '../features/catalog/HomePage.jsx';
import { LoaderCircle } from 'lucide-react';

const ProductListPage = lazy(() => import('../features/catalog/ProductListPage.jsx'));
const ProductDetailPage = lazy(() => import('../features/catalog/ProductDetailPage.jsx'));
const CategoriesPage = lazy(() => import('../features/catalog/CategoriesPage.jsx'));
const WishlistPage = lazy(() => import('../features/wishlist/WishlistPage.jsx'));
const ContentPage = lazy(() => import('../features/content/ContentPage.jsx'));
const LoginPage = lazy(() => import('../features/auth/LoginPage.jsx'));
const RegisterPage = lazy(() => import('../features/auth/RegisterPage.jsx'));
const ForgotPasswordPage = lazy(() => import('../features/auth/ForgotPasswordPage.jsx'));
const ResetPasswordPage = lazy(() => import('../features/auth/ResetPasswordPage.jsx'));
const AccountPage = lazy(() => import('../features/auth/AccountPage.jsx'));
const AddressesPage = lazy(() => import('../features/account/AddressesPage.jsx'));
const ComingSoon = lazy(() => import('../features/misc/ComingSoon.jsx'));
const NotFound = lazy(() => import('../features/misc/NotFound.jsx'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout.jsx').then((m) => ({ default: m.AdminLayout })));
const AdminOverviewPage = lazy(() => import('../features/admin/OverviewPage.jsx'));
const AdminPendingPage = lazy(() => import('../features/admin/AdminPendingPage.jsx'));

const Fallback = () => (
  <div className="grid min-h-[50vh] place-items-center">
    <LoaderCircle className="h-7 w-7 animate-spin text-brand-600" aria-label="Loading" />
  </div>
);

export default function AppRoutes() {
  return (
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route element={<StoreLayout />}>
          <Route index element={<HomePage />} />
          <Route path="products" element={<ProductListPage mode="all" />} />
          <Route path="category/:slug" element={<ProductListPage mode="category" />} />
          <Route path="search" element={<ProductListPage mode="search" />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="wishlist" element={<WishlistPage />} />
          {['about', 'contact', 'delivery-info', 'refund-policy', 'terms', 'privacy'].map((p) => (
            <Route key={p} path={p} element={<ContentPage page={p} />} />
          ))}
          <Route path="product/:slug" element={<ProductDetailPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password/:token" element={<ResetPasswordPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="account" element={<AccountPage />} />
            <Route path="account/addresses" element={<AddressesPage />} />
            <Route path="account/wishlist" element={<WishlistPage />} />
          </Route>
          <Route path="checkout" element={<ComingSoon titleKey="checkout" phase={4} />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        {/* Admin (Phase 6): own layout, outside the storefront chrome. The API enforces admin access. */}
        <Route path="admin" element={<AdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route index element={<AdminOverviewPage />} />
            {ADMIN_SECTIONS.filter((s) => s.key !== 'overview').map((s) => (
              <Route key={s.key} path={s.path.replace('/admin/', '')} element={<AdminPendingPage section={s.key} />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
