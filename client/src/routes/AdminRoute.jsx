import { Navigate, Outlet, useLocation } from 'react-router';
import { useSelector } from 'react-redux';
import { LoaderCircle } from 'lucide-react';

export function AdminRoute() {
  const location = useLocation();
  const { user, checked } = useSelector((s) => s.auth);

  if (!checked) {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <LoaderCircle className="h-7 w-7 animate-spin text-brand-700" aria-label="Loading" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
