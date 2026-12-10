import { useState } from 'react';
import { Link } from 'react-router-dom';
import { analyticsApi, classesApi, coursesApi, USE_MOCK_ANALYTICS } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, PageHeader, ProgressBar, Spinner, StatusBadge } from '../../components/ui';
import { ASSESSMENT_TYPES } from '../assessments/assessmentOptions';
import { skillName } from '../questions/questionTypes';

const show = (v, suffix = '%') => (v == null ? '—' : `${v}${suffix}`);

/** Thống kê toàn hệ thống cho Admin / Cán bộ quản lý (PRD PROGRESS-03). */
export default function AnalyticsPage() {
  const [filter, setFilter] = useState({ courseId: '', classId: '' });
  const courses = useAsync(() => coursesApi.list({ pageSize: 100 }), []);
  const classes = useAsync(() => classesApi.list({ pageSize: 100, courseId: filter.courseId || undefined }), [filter.courseId]);
  const o = useAsync(() => analyticsApi.overview(filter), [filter.courseId, filter.classId]);

  const d = o.data;
  return (
    <>
      <PageHeader title="Thống kê"
        subtitle={d ? `Số liệu tính lúc ${formatDate(d.generatedAt)}` : 'Tổng quan học tập và điểm số'}
        actions={<Button variant="ghost" loading={o.refreshing} onClick={o.reload}>Làm mới</Button>} />

      <div className="toolbar filters">
        <select aria-label="Khóa học" value={filter.courseId} onChange={(e) => setFilter({ courseId: e.target.value, classId: '' })}>
          <option value="">Tất cả khóa học</option>
          {courses.data?.data.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select aria-label="Lớp" value={filter.classId} onChange={(e) => setFilter((f) => ({ ...f, classId: e.target.value }))}>
          <option value="">Tất cả lớp</option>
          {classes.data?.data.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
        </select>
      </div>

      {USE_MOCK_ANALYTICS && (
        <Alert kind="info">Khóa học, lớp, học viên và tiến độ bài học lấy từ dữ liệu thật. Đề thi, lượt làm và điểm đang là dữ liệu giả trong trình duyệt này, vì backend chưa có các API đó.</Alert>
      )}
      <Alert error={o.error} />
      {o.loading ? <Spinner /> : d && <Overview d={d} />}
    </>
  );
}

function Overview({ d }) {
  const t = d.totals;
  return (
    <>
      <div className="stat-grid">
        <Stat label="Học viên đang học" value={t.students} note={`${d.learning.completedStudents} đã học xong · ${d.learning.notStartedStudents} chưa bắt đầu`} />
        <Stat label="Lớp đang hoạt động" value={`${t.activeClasses}/${t.classes}`} note={`${t.courses} khóa học`} />
        <Stat label="Hoàn thành bài học (TB)" value={`${d.learning.averageCompletion}%`} note="trung bình mỗi học viên" />
        <Stat label="Lượt làm bài đã nộp" value={t.submittedAttempts} note={`${t.publishedAssessments} đề đã công bố`} />
        <Stat label="Điểm trung bình" value={show(d.scores.averagePercent)} note={`trên ${d.scores.gradedAttempts} lượt đã có điểm`} />
        <Stat label="Bài chờ chấm" value={t.pendingGrading} note={t.pendingGrading ? <Link to="/grading">Mở hàng đợi chấm →</Link> : 'không còn bài tồn'} warn={t.pendingGrading > 0} />
      </div>

      <div className="grid two">
        <Card title="Điểm trung bình theo kỹ năng">
          <p className="muted small">Tỉ lệ điểm đạt trên điểm tối đa của các câu đã có điểm. Câu Writing/Speaking chỉ tính khi giáo viên đã chấm.</p>
          <div className="hbars">
            {d.scores.bySkill.map((s) => (
              <HBar key={s.skill} label={skillName(s.skill)} value={s.averagePercent} max={100}
                text={s.averagePercent == null ? 'chưa có dữ liệu' : `${s.averagePercent}%`}
                tip={`${skillName(s.skill)}: ${show(s.averagePercent)} · ${s.answers} câu trả lời`} />
            ))}
          </div>
        </Card>

        <Card title="Phân bố điểm các lượt làm bài">
          <p className="muted small">Số lượt theo khoảng điểm (% điểm tối đa của đề).</p>
          {!d.scores.gradedAttempts ? <EmptyState>Chưa có lượt nào có điểm.</EmptyState> : (
            <div className="hbars">
              {d.scores.distribution.map((b) => {
                const max = Math.max(...d.scores.distribution.map((x) => x.count));
                return <HBar key={b.label} label={b.label} value={b.count} max={max} text={`${b.count} lượt`} tip={`${b.label}: ${b.count} lượt`} />;
              })}
            </div>
          )}
        </Card>
      </div>

      <Card title="Lượt nộp bài 14 ngày qua">
        {d.activity.length ? <Columns data={d.activity} /> : <EmptyState>Chưa có số liệu theo ngày (backend chưa cung cấp).</EmptyState>}
      </Card>

      <Card title="Theo lớp">
        {!d.classes.length ? <EmptyState>Không có lớp nào trong phạm vi lọc.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Lớp</th><th>Khóa học</th><th>Sĩ số</th><th style={{ width: '22%' }}>Hoàn thành bài học</th><th>Đề</th><th>Lượt nộp</th><th>Điểm TB</th><th>Chờ chấm</th></tr></thead>
              <tbody>
                {d.classes.map((c) => (
                  <tr key={c.classId}>
                    <td><Link to={`/classes/${c.classId}`}>{c.name}</Link> <StatusBadge status={c.status} /></td>
                    <td>{c.courseTitle}</td>
                    <td>{c.studentCount}</td>
                    <td>{c.averageCompletion == null ? '—' : <><ProgressBar percent={c.averageCompletion} /> <small>{c.averageCompletion}%</small></>}</td>
                    <td>{c.assessments}</td>
                    <td>{c.submittedAttempts}</td>
                    <td>{show(c.averageScorePercent)}</td>
                    <td>{c.pendingGrading || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Theo đề thi / bài tập">
        {!d.assessments.length ? <EmptyState>Chưa có đề nào được công bố cho các lớp này.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Đề</th><th>Loại</th><th>Lớp</th><th>Học viên đã nộp</th><th>Lượt nộp</th><th>Điểm TB</th><th>Chờ chấm</th><th /></tr></thead>
              <tbody>
                {d.assessments.map((a) => (
                  <tr key={a.assessmentId}>
                    <td><Link to={`/assessments/${a.assessmentId}`}>{a.title}</Link></td>
                    <td>{ASSESSMENT_TYPES[a.assessmentType]}</td>
                    <td>{a.className}</td>
                    <td>{a.studentsSubmitted}/{a.studentCount}{a.studentCount > a.studentsSubmitted && <small className="muted"> · thiếu {a.studentCount - a.studentsSubmitted}</small>}</td>
                    <td>{a.submittedAttempts}</td>
                    <td>{show(a.averageScorePercent)}</td>
                    <td>{a.pendingGrading || '—'}</td>
                    <td className="right"><Link to={`/assessments/${a.assessmentId}/results`}>Kết quả</Link></td>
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

function Stat({ label, value, note, warn }) {
  return (
    <div className={`stat${warn ? ' warn' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

/** Thanh ngang: độ dài = value / max. Rê chuột để xem chi tiết (title). */
function HBar({ label, value, max, text, tip }) {
  const w = value == null || !max ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="hbar" title={tip}>
      <span className="hbar-label">{label}</span>
      <span className="hbar-track"><span className="hbar-fill" style={{ width: `${w}%` }} /></span>
      <span className="hbar-value">{text}</span>
    </div>
  );
}

/** Biểu đồ cột theo ngày. */
function Columns({ data }) {
  const max = Math.max(1, ...data.map((x) => x.submitted));
  const total = data.reduce((t, x) => t + x.submitted, 0);
  if (!total) return <EmptyState>Chưa có lượt nộp bài nào trong 14 ngày qua.</EmptyState>;
  return (
    <div className="cols" role="img" aria-label={`Lượt nộp bài theo ngày, tổng ${total} lượt`}>
      {data.map((x) => {
        const [, m, dd] = x.date.split('-');
        return (
          <div key={x.date} className="col" title={`${dd}/${m}: ${x.submitted} lượt`}>
            <span className="col-num">{x.submitted || ''}</span>
            <span className="col-bar" style={{ height: `${(x.submitted / max) * 100}%` }} />
            <span className="col-day">{dd}/{m}</span>
          </div>
        );
      })}
    </div>
  );
}
