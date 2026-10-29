import { useState } from 'react';
import { questionsApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { Alert, Button, EmptyState, Field, Spinner } from '../../components/ui';
import { DIFFICULTIES, QUESTION_TYPES, SKILLS, difficultyName, questionSummary, typeName } from '../questions/questionTypes';

/**
 * Bảng chọn câu hỏi cho một phần của đề.
 *  - Thủ công: lọc + tick chọn.
 *  - Tự động (ASSESS-03): lấy ngẫu nhiên N câu khớp tiêu chí.
 * Chỉ lấy câu đã CÔNG BỐ và chưa có trong đề.
 */
export function QuestionPicker({ skill, usedIds, onAdd, onClose }) {
  const [mode, setMode] = useState('manual');
  const [filter, setFilter] = useState({ skill, questionType: '', difficulty: '', topicId: '', q: '' });
  const [checked, setChecked] = useState(new Set());
  const [count, setCount] = useState(5);
  const [autoMsg, setAutoMsg] = useState('');

  const topics = useAsync(() => questionsApi.topics(), []);
  const list = useAsync(() => questionsApi.list({ ...filter, status: 'published', pageSize: 100 }), [filter]);
  const available = (list.data?.data || []).filter((q) => !usedIds.has(q.id));
  const set = (k) => (e) => { setFilter({ ...filter, [k]: e.target.value }); setChecked(new Set()); };

  const toggle = (id) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };

  const autoPick = () => {
    const n = Number(count);
    if (available.length < n) {
      setAutoMsg(`Chỉ có ${available.length} câu khớp tiêu chí, không đủ ${n} câu.`);
      return;
    }
    // Xáo trộn Fisher–Yates rồi lấy n câu đầu.
    const pool = [...available];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    onAdd(pool.slice(0, n));
  };

  return (
    <div className="picker">
      <div className="row-between">
        <div className="tabs">
          <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}>Chọn thủ công</button>
          <button type="button" className={mode === 'auto' ? 'active' : ''} onClick={() => setMode('auto')}>Chọn tự động</button>
        </div>
        <Button variant="ghost" onClick={onClose}>Đóng</Button>
      </div>

      <div className="toolbar top-gap">
        <select value={filter.skill} onChange={set('skill')}>
          {SKILLS.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        <select value={filter.questionType} onChange={set('questionType')}>
          <option value="">Mọi dạng</option>
          {Object.entries(QUESTION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
        </select>
        <select value={filter.difficulty} onChange={set('difficulty')}>
          <option value="">Mọi độ khó</option>
          {DIFFICULTIES.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
        <select value={filter.topicId} onChange={set('topicId')}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {mode === 'manual' && <input placeholder="Tìm nội dung" value={filter.q} onChange={set('q')} />}
      </div>

      <Alert error={list.error} />
      {list.loading ? <Spinner /> : mode === 'auto' ? (
        <div className="row">
          <Field label={`Số câu (có ${available.length} câu khớp)`}>
            <input type="number" min={1} max={100} value={count} onChange={(e) => { setCount(e.target.value); setAutoMsg(''); }} />
          </Field>
          <Button disabled={!available.length} onClick={autoPick}>Lấy ngẫu nhiên {count} câu</Button>
          {autoMsg && <Alert>{autoMsg}</Alert>}
        </div>
      ) : !available.length ? (
        <EmptyState>Không còn câu hỏi đã công bố nào khớp bộ lọc.</EmptyState>
      ) : (
        <>
          <div className="picker-list">
            {available.map((q) => (
              <label key={q.id} className={`picker-item ${checked.has(q.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={checked.has(q.id)} onChange={() => toggle(q.id)} />
                <span className="grow">
                  <span className="clamp">{questionSummary(q)}</span>
                  <small className="muted">#{q.id} · {typeName(q.questionType)} · {difficultyName(q.difficulty)} · {q.topicName || 'không chủ đề'} · {q.points} điểm</small>
                </span>
              </label>
            ))}
          </div>
          <div className="row top-gap">
            <Button disabled={!checked.size} onClick={() => onAdd(available.filter((q) => checked.has(q.id)))}>Thêm {checked.size} câu đã chọn</Button>
          </div>
        </>
      )}
    </div>
  );
}
