import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '../api/services';
import { Alert, Button, Field } from '../components/ui';

// Đăng ký công khai luôn tạo tài khoản HỌC VIÊN; backend từ chối nếu gửi kèm role.
export default function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState(null);
  const [localError, setLocalError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setLocalError('');
    if (form.password !== form.confirm) return setLocalError('Mật khẩu nhập lại không khớp.');
    setLoading(true);
    setError(null);
    try {
      const { confirm, phone, ...rest } = form;
      await authApi.register(phone ? { ...rest, phone } : rest);
      navigate('/login', { replace: true, state: { registered: true } });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const fe = error?.fieldErrors || {};
  return (
    <form onSubmit={submit} className="stack">
      <h1>Đăng ký học viên</h1>
      <Alert error={error} />
      <Alert>{localError}</Alert>
      <Field label="Họ và tên" error={fe.fullName}><input required value={form.fullName} onChange={set('fullName')} /></Field>
      <Field label="Email" error={fe.email}><input type="email" required value={form.email} onChange={set('email')} /></Field>
      <Field label="Số điện thoại (không bắt buộc)" error={fe.phone}><input value={form.phone} onChange={set('phone')} /></Field>
      <Field label="Mật khẩu" error={fe.password} hint="Tối thiểu 8 ký tự">
        <input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} />
      </Field>
      <Field label="Nhập lại mật khẩu"><input type="password" required value={form.confirm} onChange={set('confirm')} /></Field>
      <Button type="submit" loading={loading}>Tạo tài khoản</Button>
      <p className="muted center">Đã có tài khoản? <Link to="/login">Đăng nhập</Link></p>
    </form>
  );
}
