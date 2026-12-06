import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { MENU, ROLE_LABELS } from '../auth/roles';
import { meApi } from '../api/services';
import { useAsync } from '../components/useAsync';
import { Alert, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../components/ui';

export default function HomePage() {
  const { user } = useAuth();
  const shortcuts = (MENU[user.role] || []).filter((m) => m.to !== '/');

  return (
    <>
      <PageHeader title={`Xin chào, ${user.fullName}`} subtitle={ROLE_LABELS[user.role]} />
      {user.role === 'student' && <StudentSummary />}
      <Card title="Truy cập nhanh">
        <div className="tiles">
          {shortcuts.map((m) => (
            <Link key={m.to} to={m.to} className="tile">
              {m.label}
              {m.soon && <span className="soon">sắp có</span>}
            </Link>
          ))}
        </div>
      </Card>
    </>
  );
}

function StudentSummary() {
  const { data, error, loading } = useAsync(() => meApi.progress(), []);
  return (
    <Card title="Tiến độ các lớp đang học">
      {loading ? <Spinner /> : error ? <Alert error={error} /> : !data?.length ? (
        <EmptyState>Bạn chưa được ghi danh vào lớp nào.</EmptyState>
      ) : (
        <div className="grid">
          {data.map((s) => (
            <Link key={s.enrollmentId} to={`/classes/${s.classId}`} className="tile tall">
              <strong>{s.className}</strong>
              <span className="muted">{s.courseTitle}</span>
              <ProgressBar percent={s.percent} />
              <small>{s.completedLessons}/{s.totalLessons} bài · {s.percent}%</small>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}
