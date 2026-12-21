import { Link, useParams } from 'react-router-dom';
import { useState } from 'react';
import { classesApi, excelApi } from '../../api/services';
import { saveBlob } from '../../components/download';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../../components/ui';
import { skillName } from '../questions/questionTypes';

const pct = (v) => (v == null ? '—' : `${v}%`);

/**
 * Thống kê một lớp (Admin / Manager / giáo viên của lớp) từ GET /classes/:id/analytics.
 * Số liệu do BE tính theo LƯỢT TỐT NHẤT của mỗi học viên × đề; lượt chờ chấm chưa có điểm nên không bị tính vào trung bình.
 */
export default function ClassAnalyticsPage() {
  const { classId } = useParams();
  const { data: d, error, loading } = useAsync(() => classesApi.analytics(classId), [classId]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  // Xuất bảng điểm cả lớp (mỗi học viên × đề, lượt tốt nhất) ra Excel.
  const exportResults = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await excelApi.exportClassResults(classId);
      saveBlob(blob, filename || `ket-qua-lop-${classId}.xlsx`);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(false);
    }
  };
  if (loading) return <Spinner />;
  if (error) return <Alert error={error} />;
  const maxBand = Math.max(1, ...d.scoreDistribution.map((b) => b.count));

  return (
    <>
      <PageHeader title={`Thống kê lớp ${d.class.name}`}
        subtitle={<><Link to={`/classes/${d.class.id}`}>← Về lớp</Link> · <code>{d.class.code}</code> · cập nhật {formatDate(d.generatedAt)}</>}
        actions={<Button variant="ghost" loading={exporting} onClick={exportResults}>Xuất kết quả (Excel)</Button>} />
      <Alert error={exportError} />

      <div className="tiles">
        <div className="tile tall"><strong>{d.studentCount}</strong><span className="muted">học viên</span></div>
        <div className="tile tall"><strong>{pct(d.averageBestPercentage)}</strong><span className="muted">điểm TB (lượt tốt nhất)</span></div>
        <div className="tile tall"><strong>{d.submittedAttempts}</strong><span className="muted">lượt đã nộp</span></div>
        <div className="tile tall">
          <strong>{d.pendingGradingCount}</strong><span className="muted">lượt chờ chấm</span>
          {d.pendingGradingCount > 0 && <Link to="/grading">Mở hàng đợi chấm</Link>}
        </div>
      </div>

      <div className="two-col">
        <Card title="Điểm trung bình theo kỹ năng">
          {!d.skills.length ? <EmptyState>Chưa có bài nào được chấm.</EmptyState> : (
            <div className="stack tight">
              {d.skills.map((s) => (
                <div key={s.skillCode}>
                  <div className="row"><strong className="grow">{skillName(s.skillCode)}</strong><span>{pct(s.percentage)}</span></div>
                  <ProgressBar percent={s.percentage ?? 0} />
                  <small className="muted">{s.attemptCount} lượt · {s.rawScore}/{s.maxScore} điểm</small>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Phân bố điểm (lượt tốt nhất)">
          {d.scoreDistribution.every((b) => b.count === 0) ? <EmptyState>Chưa có dữ liệu.</EmptyState> : (
            <div className="stack tight">
              {d.scoreDistribution.map((b) => (
                <div key={b.label} className="row">
                  <span style={{ width: 80 }}>{b.label}</span>
                  <div className="grow"><ProgressBar percent={(b.count / maxBand) * 100} /></div>
                  <strong style={{ width: 32, textAlign: 'right' }}>{b.count}</strong>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="Theo đề">
        {!d.assessments.length ? <EmptyState>Lớp chưa có đề nào được công bố.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Đề</th><th>Đã nộp (học viên)</th><th>Số lượt</th><th>Đã có điểm</th><th>Chờ chấm</th><th>TB lượt tốt nhất</th><th /></tr></thead>
              <tbody>
                {d.assessments.map((a) => (
                  <tr key={a.id}>
                    <td><Link to={`/assessments/${a.id}`}>{a.title}</Link></td>
                    <td>{a.attemptedStudents}/{a.studentCount}</td>
                    <td>{a.submittedAttempts}</td>
                    <td>{a.gradedStudents}</td>
                    <td>{a.pendingGradingCount || '—'}</td>
                    <td>{pct(a.averageBestPercentage)}</td>
                    <td className="right"><Link to={`/assessments/${a.id}/results`}>Kết quả</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Theo học viên">
        {!d.students.length ? <EmptyState>Lớp chưa có học viên.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Học viên</th><th>Số đề có điểm</th><th>TB lượt tốt nhất</th><th>Chờ chấm</th><th>Nộp gần nhất</th></tr></thead>
              <tbody>
                {d.students.map((s) => (
                  <tr key={s.id}>
                    <td>{s.fullName}<br /><small className="muted">{s.hasContactEmail === false ? s.username : s.email}</small></td>
                    <td>{s.gradedAssessments}</td>
                    <td>{pct(s.averageBestPercentage)}</td>
                    <td>{s.pendingGradingCount || '—'}</td>
                    <td>{s.lastSubmittedAt ? formatDate(s.lastSubmittedAt) : '—'}</td>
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
