import { useState } from 'react';
import { Link } from 'react-router-dom';
import { gradingApi, USE_MOCK_GRADING } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';

/** Hàng đợi bài Writing/Speaking chờ chấm trong các lớp mình phụ trách (PRD GRADE-02/03). */
export default function GradingQueuePage() {
  const { user } = useAuth();
  const [status, setStatus] = useState('pending');
  const list = useAsync(() => gradingApi.queue({ status }), [status]);
  const canGrade = user.role !== 'manager';

  return (
    <>
      <PageHeader title="Chấm bài" subtitle={canGrade ? 'Bài Writing / Speaking học viên đã nộp, cần giáo viên chấm' : 'Theo dõi tình hình chấm bài (chỉ xem)'} />
      {USE_MOCK_GRADING && <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong> (chung trình duyệt với bài làm của học viên).</Alert>}
      <Card>
        <div className="tabs">
          <button type="button" className={status === 'pending' ? 'active' : ''} onClick={() => setStatus('pending')}>Chờ chấm</button>
          <button type="button" className={status === 'completed' ? 'active' : ''} onClick={() => setStatus('completed')}>Đã chấm xong</button>
        </div>
        <Alert error={list.error} />
        {list.loading ? <Spinner /> : !list.data?.length ? (
          <EmptyState>{status === 'pending' ? 'Không có bài nào đang chờ chấm.' : 'Chưa có bài nào chấm xong.'}</EmptyState>
        ) : (
          <div className="table-wrap top-gap">
            <table>
              <thead>
                <tr><th>Học viên</th><th>Đề</th><th>Lớp</th><th>Nộp lúc</th><th>Tiến độ chấm</th><th>Điểm</th><th /></tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.attemptId}>
                    <td>{r.student.fullName}<small className="muted block">Lượt {r.attemptNo}</small></td>
                    <td>{r.title}</td>
                    <td>{r.className || <span className="badge">Công khai</span>}</td>
                    <td>{formatDate(r.submittedAt)}</td>
                    <td>{r.gradedCount}/{r.manualCount} câu tự luận</td>
                    <td>{r.totalScore != null ? `${r.totalScore} / ${r.maxScore}` : <span className="muted">Tự chấm: {r.objectiveScore ?? '—'}</span>}</td>
                    <td className="right"><Link to={`/grading/${r.attemptId}`}>{canGrade && status === 'pending' ? 'Chấm bài' : 'Xem'}</Link></td>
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
