import { Link, useParams } from 'react-router-dom';
import { gradingApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../../components/ui';

const STATUS = { submitted: 'Đã nộp', auto_submitted: 'Tự nộp (hết giờ)', graded: 'Đã chấm', in_progress: 'Đang làm' };

/** Kết quả cả lớp của một đề: mỗi học viên một dòng (lượt điểm cao nhất). */
export default function AssessmentResultsPage() {
  const { assessmentId } = useParams();
  const r = useAsync(() => gradingApi.assessmentResults(assessmentId), [assessmentId]);
  if (r.loading) return <Spinner />;
  if (r.error) return <Alert error={r.error} />;
  const { assessment: a, rows, stats } = r.data;
  return (
    <>
      <PageHeader title={`Kết quả: ${a.title}`} subtitle={<><Link to={`/assessments/${a.id}`}>← Về đề</Link> · {a.className || 'Luyện tập công khai'}</>} />
      <Card>
        <dl className="info">
          <dt>Đã nộp</dt><dd>{stats.submitted} học viên</dd>
          <dt>Chờ chấm</dt><dd>{stats.pendingGrading}</dd>
          <dt>Điểm trung bình</dt><dd>{stats.average != null ? `${stats.average} / ${a.maxScore}` : stats.averagePercentage != null ? `${stats.averagePercentage}% (lượt tốt nhất)` : '—'}</dd>
        </dl>
      </Card>
      {r.data.note && <Alert kind="info">{r.data.note}</Alert>}
      <Card>
        {!rows.length ? <EmptyState>Chưa có học viên nào làm đề này.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Học viên</th><th>Số lượt</th><th>Trạng thái</th><th>Nộp lúc</th><th style={{ width: '24%' }}>Điểm</th><th /></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.student.id}>
                    <td>{x.student.fullName}</td>
                    <td>{x.attempts}</td>
                    <td>{STATUS[x.status] || x.status}{(x.gradingStatus === 'pending' || x.gradingStatus === 'partial') && <small className="block muted">chờ chấm {x.pendingCount != null ? `${x.pendingCount} lượt` : `${x.manualCount - x.gradedCount} câu`}</small>}</td>
                    <td>{x.submittedAt ? formatDate(x.submittedAt) : '—'}</td>
                    <td>
                      {x.totalScore != null ? (
                        <><ProgressBar percent={x.maxScore ? Math.round((x.totalScore / x.maxScore) * 100) : 0} /> <small>{x.totalScore}/{x.maxScore}</small></>
                      ) : <span className="muted">Tự chấm: {x.objectiveScore ?? '—'}</span>}
                    </td>
                    <td className="right">{x.manualCount > 0 && x.status !== 'in_progress' && <Link to={`/grading/${x.attemptId}`}>Chấm / xem</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
