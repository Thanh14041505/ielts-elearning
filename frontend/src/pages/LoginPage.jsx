import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { friendlyMessage } from '../api/client';
import { Alert, Button, Field } from '../components/ui';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await login(form.identifier, form.password);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack">
      <h1>Đăng nhập</h1>
      {location.state?.registered && <Alert kind="success">Đăng ký thành công, mời bạn đăng nhập.</Alert>}
      {/* 401 khi đăng nhập = sai email/mật khẩu, không phải hết phiên */}
      <Alert>{error && (error.status === 401 ? 'Tài khoản hoặc mật khẩu không đúng.' : friendlyMessage(error))}</Alert>
      <Field label="Email hoặc tài khoản đăng nhập" error={error?.fieldErrors?.email || error?.fieldErrors?.username}>
        <input required autoComplete="username" value={form.identifier}
          onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
      </Field>
      <Field label="Mật khẩu" error={error?.fieldErrors?.password}>
        <input type="password" required autoComplete="current-password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
      </Field>
      <Button type="submit" loading={loading}>Đăng nhập</Button>
      <p className="muted center">Chưa có tài khoản? <Link to="/register">Đăng ký học viên</Link></p>
    </form>
  );
}
