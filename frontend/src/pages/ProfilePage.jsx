import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { authApi, usersApi } from '../api/services';
import { setAccessToken } from '../api/client';
import { formatDate } from '../components/format';
import { Alert, Button, Card, Field, PageHeader } from '../components/ui';

// Chính chủ chỉ được sửa fullName, phone (email/role do Admin đổi).
/**
 * Đổi mật khẩu. BE thu hồi mọi phiên cũ (kể cả các thiết bị khác) và trả phiên MỚI cho thiết bị này, nên phải dùng accessToken mới
 * ngay, nếu không request kế tiếp sẽ bị 401 và người dùng bị đưa về trang đăng nhập.
 */
function ChangePasswordCard() {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => { setDone(false); setForm({ ...form, [k]: e.target.value }); };

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (form.next !== form.confirm) return setError(new Error('Mật khẩu mới nhập lại không khớp.'));
    if (form.next === form.current) return setError(new Error('Mật khẩu mới phải khác mật khẩu hiện tại.'));
    setLoading(true);
    try {
      const session = await authApi.changePassword(form.current, form.next);
      setAccessToken(session.accessToken);
      setForm({ current: '', next: '', confirm: '' });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Đổi mật khẩu">
      <form onSubmit={submit} className="stack narrow">
        <Alert error={error} />
        {done && <Alert kind="success">Đã đổi mật khẩu. Các thiết bị khác sẽ phải đăng nhập lại.</Alert>}
        <Field label="Mật khẩu hiện tại" error={error?.fieldErrors?.currentPassword}>
          <input type="password" required autoComplete="current-password" value={form.current} onChange={set('current')} />
        </Field>
        <Field label="Mật khẩu mới" hint="Tối thiểu 8 ký tự" error={error?.fieldErrors?.newPassword}>
          <input type="password" required minLength={8} autoComplete="new-password" value={form.next} onChange={set('next')} />
        </Field>
        <Field label="Nhập lại mật khẩu mới"><input type="password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} /></Field>
        <Button type="submit" loading={loading}>Đổi mật khẩu</Button>
      </form>
    </Card>
  );
}

export default function ProfilePage() {
  const { user, reloadUser } = useAuth();
  const [form, setForm] = useState({ fullName: user.fullName, phone: user.phone || '' });
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSaved(false);
    try {
      await usersApi.update(user.id, { fullName: form.fullName, phone: form.phone || null });
      await reloadUser();
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PageHeader title="Hồ sơ cá nhân" />
      <Card>
        <form onSubmit={submit} className="stack narrow">
          <Alert error={error} />
          {saved && <Alert kind="success">Đã lưu thay đổi.</Alert>}
          <Field label="Email"><input value={user.hasContactEmail === false ? 'Chưa cung cấp' : user.email} readOnly /></Field>
          {user.role === 'student' && (
            <>
              <Field label="Tài khoản đăng nhập"><input value={user.username || ''} readOnly /></Field>
              <Field label="Ngày sinh"><input value={user.dateOfBirth ? formatDate(user.dateOfBirth) : 'Chưa cung cấp'} readOnly /></Field>
              <Field label="Nơi sinh"><input value={user.placeOfBirth || 'Chưa cung cấp'} readOnly /></Field>
            </>
          )}
          <Field label="Vai trò"><input value={ROLE_LABELS[user.role]} disabled /></Field>
          <Field label="Họ và tên" error={error?.fieldErrors?.fullName}>
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </Field>
          <Field label="Số điện thoại" error={error?.fieldErrors?.phone}>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Button type="submit" loading={loading}>Lưu</Button>
        </form>
      </Card>
      {user.role === 'student' && <p className="muted">Nếu đang dùng mật khẩu tạm, hãy đổi mật khẩu bên dưới.</p>}
      <ChangePasswordCard />
    </>
  );
}
