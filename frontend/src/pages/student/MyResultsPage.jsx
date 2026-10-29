import { Link } from 'react-router-dom';
import { attemptsApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';
import { ASSESSMENT_TYPES } from '../assessments/assessmentOptions';

/** Lịch sử các lượt làm bài của chính học viên (PRD: học viên chỉ xem lịch sử của bản thân). */
export default function MyResultsPage() {
  const { data, error, loading } = useAsync(() => attemptsApi.mine(), []);
  const scoreText = (r) => {
    if (r.status === 'in_progress') return 'Đang làm';
    if (!r.released) return 'Chờ công bố';
    if (r.totalScore == null) return `${r.objectiveScore} (chờ chấm tự luận)`;
    return `${r.totalScore} / ${r.maxScore}`;
  };
  return (
    <>
      <PageHeader title="Lịch sử kết quả" />
      <Card>
        <Alert error={error} />
        {loading ? <Spinner /> : !data?.length ? <EmptyState>Bạn chưa làm bài nào.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Đề</th><th>Loại</th><th>Lượt</th><th>Nộp lúc</th><th>Điểm</th><th /></tr></thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id}>
                    <td>{r.title}</td>
                    <td>{ASSESSMENT_TYPES[r.assessmentType]}</td>
                    <td>{r.attemptNo}</td>
                    <td>{r.submittedAt ? formatDate(r.submittedAt) : '—'}{r.status === 'auto_submitted' && <small className="muted block">tự nộp khi hết giờ</small>}</td>
                    <td>{scoreText(r)}</td>
                    <td className="right">
                      {r.status === 'in_progress'
                        ? <Link to={`/attempts/${r.id}`}>Làm tiếp</Link>
                        : <Link to={`/attempts/${r.id}/result`}>Xem</Link>}
                    </td>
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
