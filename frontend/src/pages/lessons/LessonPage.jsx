import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { lessonsApi, meApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { LessonForm } from './LessonForm';

const RESOURCE_TYPES = { video: 'Video', audio: 'Audio', document: 'Tài liệu', link: 'Liên kết' };

export default function LessonPage() {
  const { lessonId } = useParams();
  const [params] = useSearchParams();
  const classId = params.get('classId') ? Number(params.get('classId')) : undefined;
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher';
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState(null);

  const lesson = useAsync(() => lessonsApi.get(lessonId), [lessonId]);

  if (lesson.loading) return <Spinner />;
  if (lesson.error) return <Alert error={lesson.error} />;
  const l = lesson.data;

  const removeResource = async (r) => {
    setActionError(null);
    try {
      await lessonsApi.deleteResource(l.id, r.id);
      lesson.reload();
    } catch (err) {
      setActionError(err);
    }
  };

  return (
    <>
      <PageHeader title={l.title}
        subtitle={<><Link to={`/courses/${l.courseId}`}>← Về khóa học</Link>{canEdit && <> · <StatusBadge status={l.status} /></>}</>}
        actions={canEdit && <Button variant="ghost" onClick={() => setEditing((v) => !v)}>{editing ? 'Đóng' : 'Sửa bài học'}</Button>} />

      {editing && <Card title="Sửa bài học"><LessonForm lesson={l} onSaved={() => { setEditing(false); lesson.reload(); }} /></Card>}
      {user.role === 'student' && <StudentProgress lessonId={l.id} classId={classId} />}

      <Card title="Nội dung">
        {/* content là văn bản thuần; React tự escape nên an toàn XSS. Nếu đổi sang render Markdown/HTML phải sanitize. */}
        {l.description && <p className="muted">{l.description}</p>}
        {l.content ? <div className="prewrap">{l.content}</div> : <EmptyState>Bài học chưa có nội dung.</EmptyState>}
      </Card>

      <Card title="Tài nguyên">
        <Alert error={actionError} />
        {!l.resources?.length ? <EmptyState>Chưa có tài nguyên.</EmptyState> : (
          <ul className="list">
            {l.resources.map((r) => (
              <li key={r.id}>
                <span className="badge">{RESOURCE_TYPES[r.type] || r.type}</span>
                <a href={r.externalUrl} target="_blank" rel="noopener noreferrer">{r.title}</a>
                {canEdit && <Button variant="ghost" onClick={() => removeResource(r)}>Xóa</Button>}
              </li>
            ))}
          </ul>
        )}
        {canEdit && <ResourceForm lessonId={l.id} onSaved={lesson.reload} />}
      </Card>
    </>
  );
}

function StudentProgress({ lessonId, classId }) {
  // Biết lớp (đi từ trang lớp) thì lấy trạng thái hiện tại; không biết thì vẫn cho cập nhật.
  const current = useAsync(
    () => (classId ? meApi.classProgress(classId).then((p) => p.lessons.find((x) => x.lessonId === lessonId)) : Promise.resolve(null)),
    [classId, lessonId],
  );
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const shown = status || current.data?.status || 'not_started';

  const update = async (next) => {
    setLoading(true);
    setError(null);
    try {
      const res = await lessonsApi.updateProgress(lessonId, classId ? { status: next, classId } : { status: next });
      setStatus(res.status);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Tiến độ của bạn" actions={<StatusBadge status={shown} />}>
      <Alert error={error}>
        {error?.fieldErrors?.classId && 'Bạn học nhiều lớp của khóa này — hãy mở bài học từ trang "Lớp của tôi".'}
      </Alert>
      <div className="row">
        {shown === 'not_started' && <Button variant="ghost" loading={loading} onClick={() => update('in_progress')}>Bắt đầu học</Button>}
        {shown !== 'completed' && <Button loading={loading} onClick={() => update('completed')}>Đánh dấu đã hoàn thành</Button>}
        {shown === 'completed' && <span className="muted">Bạn đã hoàn thành bài học này.</span>}
      </div>
    </Card>
  );
}

function ResourceForm({ lessonId, onSaved }) {
  const [form, setForm] = useState({ type: 'link', title: '', externalUrl: '' });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await lessonsApi.addResource(lessonId, form);
      setForm({ type: 'link', title: '', externalUrl: '' });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const fe = error?.fieldErrors || {};
  return (
    <form onSubmit={submit} className="form-grid inset">
      <Alert error={error} />
      <Field label="Loại">
        <select value={form.type} onChange={set('type')}>
          {Object.entries(RESOURCE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Tiêu đề" error={fe.title}><input required value={form.title} onChange={set('title')} /></Field>
      <Field label="Đường dẫn (http/https)" error={fe.externalUrl} hint="Upload tệp sẽ có khi backend làm xong file service">
        <input type="url" required value={form.externalUrl} onChange={set('externalUrl')} />
      </Field>
      <div className="form-actions"><Button type="submit" loading={loading}>+ Thêm tài nguyên</Button></div>
    </form>
  );
}
