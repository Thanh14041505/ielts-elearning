import { useState } from 'react';
import { coursesApi, lessonsApi } from '../../api/services';
import { Alert, Button, Field } from '../../components/ui';

/** Tạo bài học (cần `courseId`) hoặc sửa (truyền `lesson`). Nội dung là văn bản thuần. */
export function LessonForm({ courseId, lesson, onSaved }) {
  const [form, setForm] = useState({
    title: lesson?.title || '', description: lesson?.description || '', content: lesson?.content || '',
    position: lesson?.position ?? '', estimatedMinutes: lesson?.estimatedMinutes ?? '', status: lesson?.status || 'draft',
  });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fe = error?.fieldErrors || {};

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const payload = { title: form.title, status: form.status };
    const num = (v) => (v === '' ? undefined : Number(v));
    if (form.position !== '') payload.position = num(form.position);
    if (lesson) {
      payload.description = form.description || null;
      payload.content = form.content || null;
      payload.estimatedMinutes = form.estimatedMinutes === '' ? null : Number(form.estimatedMinutes);
    } else {
      if (form.description) payload.description = form.description;
      if (form.content) payload.content = form.content;
      if (form.estimatedMinutes !== '') payload.estimatedMinutes = Number(form.estimatedMinutes);
    }
    try {
      if (lesson) await lessonsApi.update(lesson.id, payload);
      else await coursesApi.createLesson(courseId, payload);
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid inset">
      <Alert error={error} />
      <Field label="Tiêu đề" error={fe.title}><input required value={form.title} onChange={set('title')} /></Field>
      <Field label="Trạng thái" error={fe.status}>
        <select value={form.status} onChange={set('status')}>
          <option value="draft">Nháp (học viên chưa thấy)</option>
          <option value="published">Xuất bản</option>
          <option value="archived">Lưu trữ</option>
        </select>
      </Field>
      <Field label="Thứ tự" error={fe.position}><input type="number" min={0} value={form.position} onChange={set('position')} /></Field>
      <Field label="Thời lượng (phút)" error={fe.estimatedMinutes}>
        <input type="number" min={1} max={1000} value={form.estimatedMinutes} onChange={set('estimatedMinutes')} />
      </Field>
      <Field label="Mô tả ngắn" error={fe.description}><textarea rows={2} value={form.description} onChange={set('description')} /></Field>
      <Field label="Nội dung bài học" error={fe.content}><textarea rows={8} value={form.content} onChange={set('content')} /></Field>
      <div className="form-actions"><Button type="submit" loading={loading}>Lưu bài học</Button></div>
    </form>
  );
}
