import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { StoreLayout } from '../layouts/StoreLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { DeliveryRoute } from './DeliveryRoute.jsx';
import { AdminRoute } from './AdminRoute.jsx';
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
const CheckoutPage = lazy(() => import('../features/checkout/CheckoutPage.jsx'));
const OrdersPage = lazy(() => import('../features/orders/OrdersPage.jsx'));
const OrderDetailPage = lazy(() => import('../features/orders/OrderDetailPage.jsx'));
const OrderSuccessPage = lazy(() => import('../features/orders/OrderSuccessPage.jsx'));
const WholesaleCatalogPage = lazy(() => import('../features/wholesale/WholesaleCatalogPage.jsx'));
const WholesaleAccountPage = lazy(() => import('../features/wholesale/WholesaleAccountPage.jsx'));
const WholesaleCheckoutPage = lazy(() => import('../features/wholesale/WholesaleCheckoutPage.jsx'));
const NotFound = lazy(() => import('../features/misc/NotFound.jsx'));
const DriverApp = lazy(() => import('../features/driver/DriverApp.jsx'));
const DeliveryPortalPage = lazy(() => import('../features/delivery/DeliveryPortalPage.jsx'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout.jsx').then((m) => ({ default: m.AdminLayout })));
const AdminOverviewPage = lazy(() => import('../features/admin/OverviewPage.jsx'));
const AdminProductsPage = lazy(() => import('../features/admin/ProductsPage.jsx'));
const AdminCategoriesPage = lazy(() => import('../features/admin/CategoriesPage.jsx'));
const AdminInventoryPage = lazy(() => import('../features/admin/InventoryPage.jsx'));
const AdminOrdersPage = lazy(() => import('../features/admin/OrdersPage.jsx'));
const AdminPackingPage = lazy(() => import('../features/admin/PackingPage.jsx'));
const AdminRoutesPage = lazy(() => import('../features/admin/DeliveryRoutesPage.jsx'));
const AdminCashCollectionPage = lazy(() => import('../features/admin/CashCollectionPage.jsx'));
const AdminDriverCashDetailPage = lazy(() => import('../features/admin/DriverCashDetailPage.jsx'));
const AdminCustomersPage = lazy(() => import('../features/admin/CustomersPage.jsx'));
const AdminWholesalePage = lazy(() => import('../features/admin/WholesaleAdminPage.jsx'));
const AdminCouponsPage = lazy(() => import('../features/admin/CouponsPage.jsx'));
const AdminSettingsPage = lazy(() => import('../features/admin/SettingsPage.jsx'));
const AdminImportExportPage = lazy(() => import('../features/admin/ImportExportPage.jsx'));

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
          <Route path="wholesale" element={<WholesaleCatalogPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password/:token" element={<ResetPasswordPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="account" element={<AccountPage />} />
            <Route path="wholesale/account" element={<WholesaleAccountPage />} />
            <Route path="wholesale/checkout" element={<WholesaleCheckoutPage />} />
            <Route path="account/addresses" element={<AddressesPage />} />
            <Route path="account/wishlist" element={<WishlistPage />} />
            <Route path="account/orders" element={<OrdersPage />} />
            <Route path="checkout" element={<CheckoutPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="orders/:orderId" element={<OrderDetailPage />} />
            <Route path="orders/:orderId/success" element={<OrderSuccessPage />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
        {/* Delivery person's Telegram Mini App: own page, no storefront chrome. The API checks Telegram's signed data. */}
        <Route path="driver" element={<DriverApp />} />
        {/* Delivery Boy web portal (role=delivery or admin): strict scoped delivery & payment collection */}
        <Route path="delivery" element={<DeliveryRoute />}>
          <Route index element={<DeliveryPortalPage />} />
        </Route>
        {/* Admin (Phase 6): own layout, outside the storefront chrome. The API enforces admin access. */}
        <Route path="admin" element={<AdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route index element={<AdminOverviewPage />} />
            <Route path="products" element={<AdminProductsPage />} />
            <Route path="categories" element={<AdminCategoriesPage />} />
            <Route path="inventory" element={<AdminInventoryPage />} />
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route path="packing" element={<AdminPackingPage />} />
            <Route path="routes" element={<AdminRoutesPage />} />
            <Route path="cash-collections" element={<AdminCashCollectionPage />} />
            <Route path="cash-collections/drivers/:driverId" element={<AdminDriverCashDetailPage />} />
            <Route path="customers" element={<AdminCustomersPage />} />
            <Route path="wholesale" element={<AdminWholesalePage />} />
            <Route path="coupons" element={<AdminCouponsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="import-export" element={<AdminImportExportPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
