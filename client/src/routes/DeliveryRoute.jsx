import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { LoaderCircle } from 'lucide-react';
import { fetchMe } from '../features/auth/authSlice.js';

/**
 * Client-side route gate for the Delivery Boy portal (`/delivery`).
 * Allows `role === 'delivery'` or `role === 'admin'`. All API permissions
 * are strictly enforced on the server (`/api/v1/delivery-boy/*`).
 */
export function DeliveryRoute() {
  const dispatch = useDispatch();
  const location = useLocation();
  const { user, checked, status } = useSelector((s) => s.auth);

  useEffect(() => {
    if (!checked && status === 'idle') dispatch(fetchMe());
  }, [dispatch, checked, status]);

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

  if (user.role !== 'delivery' && user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
