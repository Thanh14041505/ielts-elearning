import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { MENU, ROLE_LABELS } from '../auth/roles';
import { meApi } from '../api/services';
import { useAsync } from '../components/useAsync';
import { Alert, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../components/ui';
import { skillName } from './questions/questionTypes';

export default function HomePage() {
  const { user } = useAuth();
  const shortcuts = (MENU[user.role] || []).filter((m) => m.to !== '/');

  return (
    <>
      <PageHeader title={`Xin chào, ${user.fullName}`} subtitle={ROLE_LABELS[user.role]} />
      {user.role === 'student' && <StudentSummary />}
      {user.role === 'student' && <StudentResults />}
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

/**
 * Kết quả học tập của học viên từ GET /me/dashboard: điểm TB theo LƯỢT TỐT NHẤT của từng đề, theo kỹ năng, và từng đề.
 * Lượt chờ chấm/chưa công bố không tính điểm (BE trả `awaitingResultCount` để báo "còn N bài đang chờ").
 */
function StudentResults() {
  const { data: d, error, loading } = useAsync(() => meApi.dashboard(), []);
  return (
    <Card title="Kết quả học tập" actions={<Link to="/my-results">Lịch sử làm bài</Link>}>
      {loading ? <Spinner /> : error ? <Alert error={error} /> : !d.assessments.length ? (
        <EmptyState>Chưa có bài nào có điểm. Vào "Luyện tập & thi thử" để bắt đầu.</EmptyState>
      ) : (
        <div className="stack">
          <div className="tiles">
            <div className="tile tall"><strong>{d.averageBestPercentage == null ? '—' : `${d.averageBestPercentage}%`}</strong><span className="muted">điểm TB ({d.countedAssessmentCount} đề)</span></div>
            {d.awaitingResultCount > 0 && <div className="tile tall"><strong>{d.awaitingResultCount}</strong><span className="muted">bài đang chờ chấm/công bố</span></div>}
          </div>
          <div className="stack tight">
            {d.skills.map((s) => (
              <div key={s.skillCode}>
                <div className="row"><strong className="grow">{skillName(s.skillCode)}</strong><span>{s.percentage}%</span></div>
                <ProgressBar percent={s.percentage ?? 0} />
              </div>
            ))}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Đề</th><th>Lượt tốt nhất</th><th>Lượt gần nhất</th><th>Số lượt</th></tr></thead>
              <tbody>
                {d.assessments.map((a) => (
                  <tr key={a.id}>
                    <td>{a.title}</td>
                    <td>{a.best ? <strong>{a.best.rawScore}/{a.best.maxScore} ({a.best.percentage}%)</strong> : <span className="muted">chưa có điểm</span>}</td>
                    <td>{a.latest?.percentage != null ? `${a.latest.percentage}%` : '—'}</td>
                    <td>{a.submittedAttempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}
