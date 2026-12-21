import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { examTicketsApi } from '../../api/services';
import { formatDate } from '../../components/format';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, Card, EmptyState, PageHeader, Pagination, Spinner } from '../../components/ui';

export default function ExamTicketsPage() {
  const { assessmentId } = useParams();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const roster = useAsync(() => examTicketsApi(assessmentId, { page, pageSize: 50 }), [assessmentId, page]);

  if (roster.error) return <Alert error={roster.error} />;
  if (roster.loading || roster.refreshing) return <Spinner />;
  const { assessment, students } = roster.data.data;
  const tickets = students.filter((student) => selected.includes(student.id));
  const toggle = (id) => setSelected((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);

  return (
    <div className="exam-tickets">
      <div className="exam-ticket-controls">
        <PageHeader title="Phiếu dự thi thử"
          subtitle={<Link to={`/assessments/${assessmentId}`}>{assessment.title} · {assessment.className}</Link>}
          actions={<Button disabled={!tickets.length} onClick={() => window.print()}>In / Lưu PDF ({tickets.length})</Button>} />
        <Card title="Chọn học viên">
          {students.length ? (
            <ul className="list">
              {students.map((student) => (
                <li key={student.id}>
                  <label><input type="checkbox" checked={selected.includes(student.id)}
                    onChange={() => toggle(student.id)} /> {student.fullName} · {student.username}</label>
                </li>
              ))}
            </ul>
          ) : <EmptyState>Chưa có học viên đang ghi danh trong lớp.</EmptyState>}
          <Pagination pagination={roster.data.pagination} onPage={(next) => { setSelected([]); setPage(next); }} />
        </Card>
      </div>
      {tickets.map((student) => <ExamTicket key={student.id} assessment={assessment} student={student} />)}
    </div>
  );
}

function ExamTicket({ assessment, student }) {
  const examTime = (value) => value ? formatDate(value, 'Asia/Ho_Chi_Minh') : 'Chưa công bố thời gian';
  return (
    <article className="exam-ticket">
      <h2>IELTS E-learning — Phiếu dự thi thử</h2>
      <h3>{assessment.title}</h3>
      <dl className="info">
        <dt>Học viên</dt><dd>{student.fullName}</dd>
        <dt>Lớp</dt><dd>{assessment.className}</dd>
        <dt>Mã tham chiếu</dt><dd>{student.reference}</dd>
        <dt>Tài khoản đăng nhập</dt><dd>{student.username}</dd>
        <dt>Ngày sinh</dt><dd>{student.dateOfBirth ? formatDate(student.dateOfBirth) : 'Chưa cung cấp'}</dd>
        <dt>Nơi sinh</dt><dd>{student.placeOfBirth || 'Chưa cung cấp'}</dd>
        <dt>Mở đề (giờ VN)</dt><dd>{examTime(assessment.opensAt)}</dd>
        <dt>Đóng đề (giờ VN)</dt><dd>{examTime(assessment.closesAt)}</dd>
        {assessment.timeLimitMinutes != null && <><dt>Thời lượng</dt><dd>{assessment.timeLimitMinutes} phút</dd></>}
      </dl>
      <p>Sử dụng mật khẩu hiện tại hoặc mật khẩu đã được cấp riêng.</p>
    </article>
  );
}
