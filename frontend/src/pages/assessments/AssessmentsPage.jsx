import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { assessmentsApi, classesApi, USE_MOCK_ASSESSMENTS } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { ASSESSMENT_TYPES } from './assessmentOptions';

const EMPTY = { page: 1, pageSize: 20, q: '', assessmentType: '', classId: '', status: '' };

export default function AssessmentsPage() {
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher';
  const navigate = useNavigate();
  const [filter, setFilter] = useState(EMPTY);
  const list = useAsync(() => assessmentsApi.list(filter), [filter]);
  // Lớp lấy từ API THẬT (backend đã có). Giáo viên chỉ nhận về lớp mình dạy.
  const classes = useAsync(() => classesApi.list({ pageSize: 100 }), []);
  const className = useMemo(() => Object.fromEntries((classes.data?.data || []).map((c) => [c.id, c.name])), [classes.data]);
  const set = (k) => (e) => setFilter({ ...filter, [k]: e.target.value, page: 1 });

  return (
    <>
      <PageHeader title="Đề thi / bài tập" subtitle="Ghép câu hỏi từ ngân hàng thành bài luyện tập, bài tập, đề thi thử"
        actions={canEdit && <Button onClick={() => navigate('/assessments/new')}>+ Tạo đề</Button>} />
      {USE_MOCK_ASSESSMENTS && (
        <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong> (lưu trong trình duyệt) vì backend chưa có API <code>/assessments</code>. Danh sách lớp là dữ liệu thật.</Alert>
      )}
      <Card>
        <div className="toolbar">
          <input placeholder="Tìm theo tên đề" value={filter.q} onChange={set('q')} />
          <select value={filter.assessmentType} onChange={set('assessmentType')}>
            <option value="">Mọi loại</option>
            {Object.entries(ASSESSMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={filter.classId} onChange={set('classId')}>
            <option value="">Mọi lớp</option>
            {classes.data?.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={filter.status} onChange={set('status')}>
            <option value="">Nháp + đã công bố</option>
            <option value="draft">Nháp</option>
            <option value="published">Đã công bố</option>
            <option value="archived">Lưu trữ</option>
          </select>
        </div>
        <Alert error={list.error} />
        {list.loading ? <Spinner /> : !list.data?.data.length ? (
          <EmptyState>{canEdit ? 'Chưa có đề nào. Bấm "+ Tạo đề" để bắt đầu.' : 'Chưa có đề nào.'}</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Tên đề</th><th>Loại</th><th>Lớp</th><th>Câu hỏi</th><th>Thời gian</th><th>Mở – đóng</th><th>Trạng thái</th></tr>
              </thead>
              <tbody>
                {list.data.data.map((a) => (
                  <tr key={a.id}>
                    <td><Link to={`/assessments/${a.id}`}>{a.title}</Link></td>
                    <td>{ASSESSMENT_TYPES[a.assessmentType]}</td>
                    <td>{a.isPublicPractice ? <span className="badge">Công khai</span> : className[a.classId] || `#${a.classId}`}</td>
                    <td>{a.questionCount} câu · {a.totalPoints} điểm</td>
                    <td>{a.timeLimitMinutes ? `${a.timeLimitMinutes} phút` : 'Không giới hạn'}</td>
                    <td className="small">{a.opensAt ? formatDate(a.opensAt) : '—'}<br />{a.closesAt ? formatDate(a.closesAt) : '—'}</td>
                    <td><StatusBadge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={list.data?.pagination} onPage={(page) => setFilter({ ...filter, page })} />
      </Card>
    </>
  );
}
