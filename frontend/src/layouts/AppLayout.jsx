import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { MENU, ROLE_LABELS } from '../auth/roles';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const items = MENU[user.role] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">IE</span>
          <div>
            <strong>IELTS E-learning</strong>
            <small>{ROLE_LABELS[user.role]}</small>
          </div>
        </div>
        <nav>
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              {it.label}
              {it.soon && <span className="soon">sắp có</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <NavLink to="/profile" className="nav-item">
            {user.fullName}
            <small className="muted block">{user.hasContactEmail === false ? user.username : user.email}</small>
          </NavLink>
          <button className="btn btn-ghost full" onClick={handleLogout}>Đăng xuất</button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

export function AuthLayout() {
  return (
    <div className="auth-screen">
      <div className="auth-panel">
        <div className="brand center">
          <span className="brand-mark">IE</span>
          <strong>IELTS E-learning</strong>
        </div>
        <Outlet />
      </div>
    </div>
  );
}
