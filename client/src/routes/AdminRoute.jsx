import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { LoaderCircle } from 'lucide-react';
import { fetchMe } from '../features/auth/authSlice.js';

/**
 * Client-side gate for /admin screens. A convenience only: the API checks the session and the admin role on
 * every /admin request (server/src/routes/admin.routes.js), so hiding screens here protects nothing by itself.
 * The admin area has its own layout, so it starts the session check itself when nothing else has.
 */
export function AdminRoute() {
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

  if (user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
