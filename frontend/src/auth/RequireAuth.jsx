import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Spinner } from '../components/ui';

/** Chặn trang khi chưa đăng nhập hoặc sai vai trò. `roles` bỏ trống = mọi vai trò đã đăng nhập. */
export function RequireAuth({ roles }) {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) return <Spinner full />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/forbidden" replace />;
  return <Outlet />;
}

/** Trang chỉ dành cho khách (đăng nhập/đăng ký): đã đăng nhập thì về trang chủ. */
export function GuestOnly() {
  const { user, ready } = useAuth();
  if (!ready) return <Spinner full />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}
