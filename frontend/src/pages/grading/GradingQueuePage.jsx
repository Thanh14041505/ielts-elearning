import { useState } from 'react';
import { Link } from 'react-router-dom';
import { gradingApi, USE_MOCK_GRADING } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, EmptyState, PageHeader, Pagination, Spinner } from '../../components/ui';

/** Hàng đợi bài Writing/Speaking chờ chấm trong các lớp mình phụ trách (PRD GRADE-02/03). */
export default function GradingQueuePage() {
  const { user } = useAuth();
  const [status, setStatus] = useState('pending');
  const [classFilter, setClassFilter] = useState('');
  const [assessmentFilter, setAssessmentFilter] = useState('');
  const [page, setPage] = useState(1);
  const list = useAsync(() => gradingApi.queue({ status }), [status]);
  const canGrade = user.role !== 'manager';
  const rows = list.data || [];
  const classKey = (row) => String(row.classId ?? 'public');
  const classes = new Map(rows.map((row) => [classKey(row), row.className || 'Công khai']));
  const classRows = rows.filter((row) => !classFilter || classKey(row) === classFilter);
  const assessments = new Map(classRows.map((row) => [row.assessmentId, row.title]));
  const filtered = classRows.filter((row) => !assessmentFilter || row.assessmentId === Number(assessmentFilter));
  const pageSize = 20;
  const setTab = (next) => { setStatus(next); setClassFilter(''); setAssessmentFilter(''); setPage(1); };

  return (
    <>
      <PageHeader title="Chấm bài" subtitle={canGrade ? 'Bài Writing / Speaking học viên đã nộp, cần giáo viên chấm' : 'Theo dõi tình hình chấm bài (chỉ xem)'} />
      {USE_MOCK_GRADING && <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong> (chung trình duyệt với bài làm của học viên).</Alert>}
      <Card>
        <div className="tabs">
          <button type="button" className={status === 'pending' ? 'active' : ''} onClick={() => setTab('pending')}>Chờ chấm</button>
          <button type="button" className={status === 'completed' ? 'active' : ''} onClick={() => setTab('completed')}>Đã chấm xong</button>
        </div>
        {list.error ? <Alert error={list.error} /> : list.loading || list.refreshing ? <Spinner /> : !rows.length ? (
          <EmptyState>
            {status === 'pending' ? 'Không có bài nào đang chờ chấm.' : 'Chưa có bài nào chấm xong.'}
            {user.role === 'teacher' && ' Hàng đợi chỉ hiện bài đã nộp cần chấm của lớp bạn phụ trách. Kiểm tra phân công, lớp gắn với đề và trạng thái nộp.'}
          </EmptyState>
        ) : (
          <>
            <div className="toolbar top-gap">
              <select aria-label="Lọc theo lớp" value={classFilter} onChange={(e) => {
                setClassFilter(e.target.value); setAssessmentFilter(''); setPage(1);
              }}>
                <option value="">Tất cả lớp</option>
                {[...classes].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              <select aria-label="Lọc theo đề" value={assessmentFilter} onChange={(e) => { setAssessmentFilter(e.target.value); setPage(1); }}>
                <option value="">Tất cả đề</option>
                {[...assessments].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select>
            </div>
            <div className="table-wrap top-gap">
              <table>
                <thead>
                  <tr><th>Học viên</th><th>Đề</th><th>Lớp</th><th>Nộp lúc</th><th>Tiến độ chấm</th><th>Điểm</th><th /></tr>
                </thead>
                <tbody>
                  {filtered.slice((page - 1) * pageSize, page * pageSize).map((r) => (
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
            <Pagination pagination={{ page, totalPages: Math.ceil(filtered.length / pageSize), totalItems: filtered.length }}
              onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
