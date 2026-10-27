import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { classesApi, coursesApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, Card, EmptyState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { CourseForm } from './CoursesPage';
import { LessonForm } from '../lessons/LessonForm';

export default function CourseDetailPage() {
  const { courseId } = useParams();
  const { user } = useAuth();
  const canEditCourse = user.role === 'admin';
  const canAddLesson = user.role === 'admin' || user.role === 'teacher';
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);

  const course = useAsync(() => coursesApi.get(courseId), [courseId]);
  const lessons = useAsync(() => coursesApi.lessons(courseId), [courseId]);
  const classes = useAsync(() => classesApi.list({ courseId, pageSize: 100 }), [courseId]);

  if (course.loading) return <Spinner />;
  if (course.error) return <Alert error={course.error} />;
  const c = course.data;

  return (
    <>
      <PageHeader title={c.title} subtitle={<><code>{c.code}</code> · <StatusBadge status={c.status} /></>}
        actions={canEditCourse && <Button variant="ghost" onClick={() => setEditing((v) => !v)}>{editing ? 'Đóng' : 'Sửa'}</Button>} />

      {editing && <CourseForm course={c} onSaved={() => { setEditing(false); course.reload(); }} />}
      {c.description && <Card><p className="prewrap">{c.description}</p></Card>}

      <Card title="Bài học"
        actions={canAddLesson && <Button variant="ghost" onClick={() => setAdding((v) => !v)}>{adding ? 'Đóng' : '+ Thêm bài học'}</Button>}>
        {adding && <LessonForm courseId={Number(courseId)} onSaved={() => { setAdding(false); lessons.reload(); }} />}
        <Alert error={lessons.error} />
        {lessons.loading ? <Spinner /> : !lessons.data?.length ? <EmptyState>Chưa có bài học.</EmptyState> : (
          <ol className="list">
            {lessons.data.map((l) => (
              <li key={l.id}>
                <Link to={`/lessons/${l.id}`}>{l.title}</Link>
                <span className="muted">{l.estimatedMinutes ? `${l.estimatedMinutes} phút` : ''}</span>
                {user.role !== 'student' && <StatusBadge status={l.status} />}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {user.role !== 'student' && (
        <Card title="Lớp thuộc khóa học">
          <Alert error={classes.error} />
          {classes.loading ? <Spinner /> : !classes.data?.data.length ? <EmptyState>Chưa có lớp.</EmptyState> : (
            <ul className="list">
              {classes.data.data.map((k) => (
                <li key={k.id}><Link to={`/classes/${k.id}`}>{k.name}</Link> <code>{k.code}</code> <StatusBadge status={k.status} /></li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
