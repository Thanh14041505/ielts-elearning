import { useState } from 'react';
import { usersApi } from '../../api/services';
import { ROLE_LABELS } from '../../auth/roles';
import ExcelImportCard from '../imports/ExcelImportCard';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';

const EMPTY = { fullName: '', email: '', phone: '', password: '', roleCode: 'student', dateOfBirth: '', placeOfBirth: '' };

export default function UsersPage() {
  const { user: me } = useAuth();
  const [filter, setFilter] = useState({ page: 1, pageSize: 20, q: '', roleCode: '', status: '' });
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [actionError, setActionError] = useState(null);
  const list = useAsync(() => usersApi.list(filter), [filter]);

  const toggleLock = async (u) => {
    setActionError(null);
    try {
      await usersApi.setStatus(u.id, u.status === 'active' ? 'locked' : 'active');
      list.reload();
    } catch (err) {
      setActionError(err);
    }
  };

  return (
    <>
      <PageHeader title="Người dùng" subtitle="Tạo tài khoản giáo viên, cán bộ, học viên; khóa/mở tài khoản"
        actions={(
          <>
            <Button variant="ghost" onClick={() => setShowImport((v) => !v)}>{showImport ? 'Đóng nhập Excel' : 'Nhập học viên từ Excel'}</Button>
            <Button onClick={() => setShowForm((v) => !v)}>{showForm ? 'Đóng' : '+ Tạo người dùng'}</Button>
          </>
        )} />
      {showImport && <ExcelImportCard kind="students" />}

      {showForm && <CreateUserForm onCreated={() => { setShowForm(false); list.reload(); }} />}

      {editing && <EditStudentProfile key={editing.id} user={editing}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}

      <Card>
        <div className="toolbar">
          <input placeholder="Tìm theo tên, email hoặc tài khoản" value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value, page: 1 })} />
          <select value={filter.roleCode} onChange={(e) => setFilter({ ...filter, roleCode: e.target.value, page: 1 })}>
            <option value="">Mọi vai trò</option>
            {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })}>
            <option value="">Mọi trạng thái</option>
            <option value="active">Hoạt động</option>
            <option value="locked">Đã khóa</option>
            <option value="archived">Lưu trữ</option>
          </select>
        </div>
        <Alert error={actionError || list.error} />
        {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState /> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th><th /></tr>
              </thead>
              <tbody>
                {list.data.data.map((u) => (
                  <tr key={u.id}>
                    <td>{u.fullName}</td>
                    <td>{u.hasContactEmail === false ? 'Chưa cung cấp' : u.email}
                      {u.username && <small className="muted block">{u.username}</small>}
                    </td>
                    <td>{ROLE_LABELS[u.role]}</td>
                    <td><StatusBadge status={u.status} /></td>
                    <td>{formatDate(u.lastLoginAt)}</td>
                    <td className="right">
                      {u.role === 'student' && <Button variant="ghost" onClick={() => setEditing(u)}>Sửa hồ sơ</Button>}
                      {/* Không cho Admin tự khóa chính mình */}
                      {u.status !== 'archived' && u.id !== me.id && (
                        <Button variant="ghost" onClick={() => toggleLock(u)}>{u.status === 'active' ? 'Khóa' : 'Mở khóa'}</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={list.data?.pagination} onPage={(page) => setFilter({ ...filter, page })} />
      </Card>
    </>
  );
}

function CreateUserForm({ onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fe = error?.fieldErrors || {};

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { phone, dateOfBirth, placeOfBirth, ...payload } = form;
      if (phone) payload.phone = phone;
      if (form.roleCode === 'student') {
        payload.dateOfBirth = dateOfBirth || null;
        payload.placeOfBirth = placeOfBirth || null;
      }
      await usersApi.create(payload);
      onCreated();
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Tạo người dùng mới">
      <form onSubmit={submit} className="form-grid">
        <Alert error={error} />
        <Field label="Họ và tên" error={fe.fullName}><input required value={form.fullName} onChange={set('fullName')} /></Field>
        <Field label="Email" error={fe.email}><input type="email" required value={form.email} onChange={set('email')} /></Field>
        <Field label="Số điện thoại" error={fe.phone}><input value={form.phone} onChange={set('phone')} /></Field>
        <Field label="Vai trò" error={fe.roleCode}>
          <select value={form.roleCode} onChange={set('roleCode')}>
            {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {form.roleCode === 'student' && <BirthProfileFields form={form} set={set} errors={fe} />}
        <Field label="Mật khẩu ban đầu" error={fe.password} hint="Tối thiểu 8 ký tự">
          <input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <div className="form-actions"><Button type="submit" loading={loading}>Tạo</Button></div>
      </form>
    </Card>
  );
}

function BirthProfileFields({ form, set, errors }) {
  return (
    <>
      <Field label="Ngày sinh (tùy chọn)" error={errors.dateOfBirth}>
        <input type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} />
      </Field>
      <Field label="Nơi sinh (tùy chọn)" error={errors.placeOfBirth}>
        <input maxLength={200} value={form.placeOfBirth} onChange={set('placeOfBirth')} />
      </Field>
    </>
  );
}

function EditStudentProfile({ user, onSaved, onClose }) {
  const [form, setForm] = useState({ dateOfBirth: user.dateOfBirth || '', placeOfBirth: user.placeOfBirth || '' });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await usersApi.update(user.id, { dateOfBirth: form.dateOfBirth || null, placeOfBirth: form.placeOfBirth || null });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={`Hồ sơ của ${user.fullName}`}>
      <form onSubmit={save} className="form-grid">
        <Alert error={error} />
        <BirthProfileFields form={form} set={set} errors={error?.fieldErrors || {}} />
        <div className="form-actions">
          <Button variant="ghost" disabled={saving} onClick={onClose}>Hủy</Button>
          <Button type="submit" loading={saving}>Lưu hồ sơ</Button>
        </div>
      </form>
    </Card>
  );
}
