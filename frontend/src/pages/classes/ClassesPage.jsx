import { useState } from 'react';
import { Link } from 'react-router-dom';
import { classesApi, coursesApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';

export default function ClassesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [filter, setFilter] = useState({ page: 1, pageSize: 20, q: '', status: '' });
  const [showForm, setShowForm] = useState(false);
  const list = useAsync(() => classesApi.list(filter), [filter]);
  const title = { student: 'Lớp của tôi', teacher: 'Lớp phụ trách' }[user.role] || 'Lớp học';

  return (
    <>
      <PageHeader title={title}
        actions={isAdmin && <Button onClick={() => setShowForm((v) => !v)}>{showForm ? 'Đóng' : '+ Tạo lớp'}</Button>} />
      {showForm && <ClassForm onSaved={() => { setShowForm(false); list.reload(); }} />}
      <Card>
        <div className="toolbar">
          <input placeholder="Tìm lớp" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value, page: 1 })} />
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })}>
            <option value="">Mọi trạng thái</option>
            <option value="planned">Sắp mở</option>
            <option value="active">Đang học</option>
            <option value="completed">Hoàn thành</option>
            <option value="archived">Lưu trữ</option>
          </select>
        </div>
        <Alert error={list.error} />
        {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState>Chưa có lớp nào.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Lớp</th><th>Mã</th><th>Khóa học</th><th>Thời gian</th>{user.role !== 'student' && <th>Sĩ số</th>}<th>Trạng thái</th></tr>
              </thead>
              <tbody>
                {list.data.data.map((c) => (
                  <tr key={c.id}>
                    <td><Link to={`/classes/${c.id}`}>{c.name}</Link></td>
                    <td><code>{c.code}</code></td>
                    <td>{c.courseTitle}</td>
                    <td>{formatDate(c.startDate)} – {formatDate(c.endDate)}</td>
                    {user.role !== 'student' && <td>{c.activeStudentCount ?? 0}{c.capacity ? `/${c.capacity}` : ''}</td>}
                    <td><StatusBadge status={c.status} /></td>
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

/** Tạo (không truyền `cls`) hoặc sửa lớp. courseId và code không đổi được sau khi tạo. */
export function ClassForm({ cls, onSaved }) {
  const courses = useAsync(() => (cls ? Promise.resolve(null) : coursesApi.list({ pageSize: 100 })), [cls]);
  const [form, setForm] = useState({
    courseId: cls?.courseId || '', code: cls?.code || '', name: cls?.name || '', description: cls?.description || '',
    scheduleText: cls?.scheduleText || '', startDate: cls?.startDate || '', endDate: cls?.endDate || '',
    capacity: cls?.capacity ?? '', status: cls?.status || 'planned',
  });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fe = error?.fieldErrors || {};

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const optional = ['description', 'scheduleText', 'startDate', 'endDate'];
    try {
      if (cls) {
        const payload = { name: form.name, status: form.status, capacity: form.capacity === '' ? null : Number(form.capacity) };
        optional.forEach((k) => { payload[k] = form[k] || null; });
        await classesApi.update(cls.id, payload);
      } else {
        const payload = { courseId: Number(form.courseId), code: form.code, name: form.name, status: form.status };
        optional.forEach((k) => { if (form[k]) payload[k] = form[k]; });
        if (form.capacity !== '') payload.capacity = Number(form.capacity);
        await classesApi.create(payload);
      }
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title={cls ? 'Sửa lớp' : 'Tạo lớp'}>
      <form onSubmit={submit} className="form-grid">
        <Alert error={error || courses.error} />
        {!cls && (
          <Field label="Khóa học" error={fe.courseId}>
            <select required value={form.courseId} onChange={set('courseId')}>
              <option value="">— Chọn khóa học —</option>
              {courses.data?.data.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
            </select>
          </Field>
        )}
        <Field label="Mã lớp" error={fe.code}><input required disabled={!!cls} value={form.code} onChange={set('code')} /></Field>
        <Field label="Tên lớp" error={fe.name}><input required value={form.name} onChange={set('name')} /></Field>
        <Field label="Trạng thái" error={fe.status}>
          <select value={form.status} onChange={set('status')}>
            <option value="planned">Sắp mở</option>
            <option value="active">Đang học</option>
            <option value="completed">Hoàn thành</option>
            <option value="archived">Lưu trữ</option>
          </select>
        </Field>
        <Field label="Ngày bắt đầu" error={fe.startDate}><input type="date" value={form.startDate} onChange={set('startDate')} /></Field>
        <Field label="Ngày kết thúc" error={fe.endDate}><input type="date" value={form.endDate} onChange={set('endDate')} /></Field>
        <Field label="Sĩ số tối đa" error={fe.capacity}><input type="number" min={1} value={form.capacity} onChange={set('capacity')} /></Field>
        <Field label="Lịch học" error={fe.scheduleText} hint="VD: T2-T4-T6, 19:00–21:00"><input value={form.scheduleText} onChange={set('scheduleText')} /></Field>
        <Field label="Mô tả" error={fe.description}><textarea rows={2} value={form.description} onChange={set('description')} /></Field>
        <div className="form-actions"><Button type="submit" loading={loading}>Lưu</Button></div>
      </form>
    </Card>
  );
}
