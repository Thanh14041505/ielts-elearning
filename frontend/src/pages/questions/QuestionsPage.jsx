import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { excelApi, questionsApi, USE_MOCK_QUESTIONS } from '../../api/services';
import { saveBlob } from '../../components/download';
import { useAsync } from '../../components/useAsync';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Card, EmptyState, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { DIFFICULTIES, SKILLS, difficultyName, questionSummary, skillName, typeName, typeOptions } from './questionTypes';
import { downloadQuestionsXlsx } from './questionExcel';

const EMPTY_FILTER = { page: 1, pageSize: 20, q: '', skill: '', topicId: '', difficulty: '', type: '', status: '' };

export default function QuestionsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher'; // Manager chỉ xem
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const list = useAsync(() => questionsApi.list(filter), [filter]);
  const topics = useAsync(() => questionsApi.topics(), []);
  const set = (k) => (e) => setFilter({ ...filter, [k]: e.target.value, page: 1 });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const filtered = JSON.stringify(filter) !== JSON.stringify(EMPTY_FILTER);

  // Xuất đúng những câu đang lọc (mọi trang, không chỉ trang đang xem).
  const exportXlsx = async () => {
    setExporting(true);
    setExportError(null);
    try {
      if (!USE_MOCK_QUESTIONS) {
        // Backend thật: xuất đúng định dạng import lại được (kèm nhóm, multiple_select, đáp án); chỉ xuất câu nhìn thấy được theo quyền.
        const { blob, filename } = await excelApi.exportQuestions({
          skillCode: filter.skill, type: filter.type, difficulty: filter.difficulty, topicId: filter.topicId, status: filter.status,
        });
        saveBlob(blob, filename || 'ngan-hang-cau-hoi.xlsx');
        return;
      }
      const all = [];
      for (let page = 1; ; page += 1) {
        const res = await questionsApi.list({ ...filter, page, pageSize: 100 });
        all.push(...res.data);
        if (page >= (res.pagination?.totalPages || 1) || all.length >= 5000) break;
      }
      const day = new Date().toISOString().slice(0, 10);
      await downloadQuestionsXlsx(all, `ngan-hang-cau-hoi-${day}${filtered ? '-da-loc' : ''}.xlsx`);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader title="Ngân hàng câu hỏi" subtitle="Câu hỏi dùng để ghép thành bài tập và đề thi thử"
        actions={(
          <>
            <Button variant="ghost" loading={exporting} disabled={!list.data?.pagination?.totalItems}
              title={filtered ? 'Xuất các câu khớp bộ lọc hiện tại' : 'Xuất toàn bộ ngân hàng'} onClick={exportXlsx}>
              Xuất Excel{list.data?.pagination ? ` (${list.data.pagination.totalItems})` : ''}
            </Button>
            {canEdit && <Button variant="ghost" onClick={() => navigate('/questions/import')}>Nhập từ file</Button>}
            {canEdit && <Button onClick={() => navigate('/questions/new')}>+ Tạo câu hỏi</Button>}
          </>
        )} />
      <Alert error={exportError} />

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
          <select value={filter.type} onChange={set('type')}>
            <option value="">Mọi dạng</option>
            {typeOptions(!USE_MOCK_QUESTIONS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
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
          {filtered && (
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
                    <td>{typeName(q.type)}</td>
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
