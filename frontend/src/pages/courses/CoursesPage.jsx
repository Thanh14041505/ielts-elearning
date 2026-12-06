import { useState } from 'react';
import { Link } from 'react-router-dom';
import { coursesApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';

// Server tự lọc theo phạm vi: teacher thấy khóa mình dạy, student thấy khóa đã publish của lớp đang học.
export default function CoursesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [filter, setFilter] = useState({ page: 1, pageSize: 20, q: '', status: '' });
  const [showForm, setShowForm] = useState(false);
  const list = useAsync(() => coursesApi.list(filter), [filter]);

  return (
    <>
      <PageHeader title="Khóa học"
        actions={isAdmin && <Button onClick={() => setShowForm((v) => !v)}>{showForm ? 'Đóng' : '+ Tạo khóa học'}</Button>} />
      {showForm && <CourseForm onSaved={() => { setShowForm(false); list.reload(); }} />}
      <Card>
        <div className="toolbar">
          <input placeholder="Tìm khóa học" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value, page: 1 })} />
          {user.role !== 'student' && (
            <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })}>
              <option value="">Mọi trạng thái</option>
              <option value="draft">Nháp</option>
              <option value="published">Đã xuất bản</option>
              <option value="archived">Lưu trữ</option>
            </select>
          )}
        </div>
        <Alert error={list.error} />
        {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState>Chưa có khóa học nào.</EmptyState> : (
          <div className="grid">
            {list.data.data.map((c) => (
              <Link key={c.id} to={`/courses/${c.id}`} className="tile tall">
                <div className="row-between"><code>{c.code}</code><StatusBadge status={c.status} /></div>
                <strong>{c.title}</strong>
                {c.levelLabel && <span className="muted">Trình độ: {c.levelLabel}</span>}
              </Link>
            ))}
          </div>
        )}
        <Pagination pagination={list.data?.pagination} onPage={(page) => setFilter({ ...filter, page })} />
      </Card>
    </>
  );
}

/** Dùng cho cả tạo mới (không có `course`) và sửa. Mã khóa học không đổi được sau khi tạo. */
export function CourseForm({ course, onSaved }) {
  const [form, setForm] = useState({
    code: course?.code || '', title: course?.title || '', description: course?.description || '',
    levelLabel: course?.levelLabel || '', status: course?.status || 'draft',
  });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fe = error?.fieldErrors || {};

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (course) {
        const { code, ...rest } = form;
        await coursesApi.update(course.id, { ...rest, description: rest.description || null, levelLabel: rest.levelLabel || null });
      } else {
        const payload = { code: form.code, title: form.title, status: form.status };
        if (form.description) payload.description = form.description;
        if (form.levelLabel) payload.levelLabel = form.levelLabel;
        await coursesApi.create(payload);
      }
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title={course ? 'Sửa khóa học' : 'Tạo khóa học'}>
      <form onSubmit={submit} className="form-grid">
        <Alert error={error} />
        <Field label="Mã khóa học" error={fe.code} hint="Chữ, số, - và _ (tự viết hoa)">
          <input required disabled={!!course} value={form.code} onChange={set('code')} />
        </Field>
        <Field label="Tên khóa học" error={fe.title}><input required value={form.title} onChange={set('title')} /></Field>
        <Field label="Trình độ" error={fe.levelLabel} hint="VD: Band 5.0–6.0"><input value={form.levelLabel} onChange={set('levelLabel')} /></Field>
        <Field label="Trạng thái" error={fe.status}>
          <select value={form.status} onChange={set('status')}>
            <option value="draft">Nháp</option>
            <option value="published">Xuất bản</option>
            <option value="archived">Lưu trữ</option>
          </select>
        </Field>
        <Field label="Mô tả" error={fe.description}><textarea rows={3} value={form.description} onChange={set('description')} /></Field>
        <div className="form-actions"><Button type="submit" loading={loading}>Lưu</Button></div>
      </form>
    </Card>
  );
}
