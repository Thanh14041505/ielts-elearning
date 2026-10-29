import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { questionsApi, USE_MOCK_QUESTIONS } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Card, EmptyState, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { DIFFICULTIES, QUESTION_TYPES, SKILLS, difficultyName, questionSummary, skillName, typeName } from './questionTypes';

const EMPTY_FILTER = { page: 1, pageSize: 20, q: '', skill: '', topicId: '', difficulty: '', questionType: '', status: '' };

export default function QuestionsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher'; // Manager chỉ xem
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const list = useAsync(() => questionsApi.list(filter), [filter]);
  const topics = useAsync(() => questionsApi.topics(), []);
  const set = (k) => (e) => setFilter({ ...filter, [k]: e.target.value, page: 1 });

  return (
    <>
      <PageHeader title="Ngân hàng câu hỏi" subtitle="Câu hỏi dùng để ghép thành bài tập và đề thi thử"
        actions={canEdit && (
          <>
            <Button variant="ghost" onClick={() => navigate('/questions/import')}>Nhập từ file</Button>
            <Button onClick={() => navigate('/questions/new')}>+ Tạo câu hỏi</Button>
          </>
        )} />

      {USE_MOCK_QUESTIONS && (
        <Alert kind="info">Đang dùng <strong>dữ liệu giả</strong> (lưu trong trình duyệt) vì backend chưa có API <code>/questions</code>.</Alert>
      )}

      <Card>
        <div className="toolbar">
          <input placeholder="Tìm trong nội dung câu hỏi" value={filter.q} onChange={set('q')} />
          <select value={filter.skill} onChange={set('skill')}>
            <option value="">Mọi kỹ năng</option>
            {SKILLS.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
          <select value={filter.questionType} onChange={set('questionType')}>
            <option value="">Mọi dạng</option>
            {Object.entries(QUESTION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
          </select>
          <select value={filter.topicId} onChange={set('topicId')}>
            <option value="">Mọi chủ đề</option>
            {topics.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select value={filter.difficulty} onChange={set('difficulty')}>
            <option value="">Mọi độ khó</option>
            {DIFFICULTIES.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
          <select value={filter.status} onChange={set('status')}>
            <option value="">Nháp + đã công bố</option>
            <option value="draft">Nháp</option>
            <option value="published">Đã công bố</option>
            <option value="archived">Lưu trữ</option>
          </select>
          {JSON.stringify(filter) !== JSON.stringify(EMPTY_FILTER) && (
            <Button variant="ghost" onClick={() => setFilter(EMPTY_FILTER)}>Xóa lọc</Button>
          )}
        </div>

        <Alert error={list.error} />
        {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState>Không có câu hỏi nào khớp bộ lọc.</EmptyState> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>#</th><th style={{ width: '40%' }}>Câu hỏi</th><th>Kỹ năng</th><th>Dạng</th><th>Chủ đề</th><th>Độ khó</th><th>Điểm</th><th>Trạng thái</th></tr>
              </thead>
              <tbody>
                {list.data.data.map((q) => (
                  <tr key={q.id}>
                    <td className="muted">{q.id}</td>
                    <td><Link to={`/questions/${q.id}`} className="clamp">{questionSummary(q)}</Link></td>
                    <td><span className={`skill skill-${q.skill}`}>{skillName(q.skill)}</span></td>
                    <td>{typeName(q.questionType)}</td>
                    <td>{q.topicName || '—'}</td>
                    <td>{difficultyName(q.difficulty)}</td>
                    <td>{q.points}</td>
                    <td><StatusBadge status={q.status} /></td>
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
