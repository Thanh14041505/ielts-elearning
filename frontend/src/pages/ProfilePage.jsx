import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { usersApi } from '../api/services';
import { Alert, Button, Card, Field, PageHeader } from '../components/ui';

// Chính chủ chỉ được sửa fullName, phone (email/role do Admin đổi).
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
          <Field label="Email"><input value={user.email} disabled /></Field>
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
    </>
  );
}
