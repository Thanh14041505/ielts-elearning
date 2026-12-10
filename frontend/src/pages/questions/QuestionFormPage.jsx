import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { USE_MOCK_QUESTIONS, questionsApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { useAuth } from '../../auth/AuthContext';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { DIFFICULTIES, QUESTION_TYPES, SKILLS, newMatchingSet, typeOptions } from './questionTypes';
import { QuestionEditor, QuestionPreview } from './QuestionEditors';

// Kỹ năng gợi ý khi đổi dạng câu hỏi (vẫn cho chọn lại).
const DEFAULT_SKILL = { essay: 'writing', file_submission: 'speaking' };

const REAL_BACKEND = !USE_MOCK_QUESTIONS;

function blankQuestion(type = 'multiple_choice') {
  const t = QUESTION_TYPES[type];
  // Backend thật: "Ghép nối" mới = soạn cả BỘ (nhóm + N câu) trong một lần lưu; mock giữ mô hình items/options/pairs.
  const matchingSet = REAL_BACKEND && type === 'matching';
  return {
    type: type, skill: DEFAULT_SKILL[type] || 'reading', topicId: '', difficulty: 'medium',
    points: type === 'multiple_select' ? 2 : 1, // chọn nhiều đáp án: mặc định mỗi đáp án đúng 1 điểm
    content: matchingSet ? newMatchingSet() : t.newContent(), answerKey: matchingSet ? null : t.newAnswerKey(), rubric: t.newRubric ? t.newRubric() : null, explanation: '', status: 'draft',
  };
}

/** Kiểm tra bộ ghép nối trước khi gửi (backend vẫn kiểm tra lại); trả về thông báo lỗi hoặc null. */
function matchingSetProblem(c) {
  if (!c.title.trim()) return 'Hãy đặt tên cho bộ câu hỏi.';
  if (c.headings.some((h) => !h.text.trim())) return 'Mọi tiêu đề đều cần nội dung.';
  if (c.items.some((it) => !it.prompt.trim())) return 'Mọi mục cần ghép đều cần nội dung.';
  if (c.items.some((it) => !it.answer)) return 'Hãy chọn tiêu đề đúng cho từng mục.';
  return null;
}

// Dọn dữ liệu trước khi gửi: bỏ khoảng trắng thừa và đáp án rỗng, đổi topicId '' -> null.
function toPayload(q, status) {
  let answerKey = q.answerKey;
  if (answerKey && 'acceptedAnswers' in answerKey) {
    const answer = String(answerKey.answer || '').trim();
    const acceptedAnswers = [answer, ...(answerKey.acceptedAnswers || []).map((s) => String(s).trim())]
      .filter((x, i, arr) => x && arr.indexOf(x) === i);
    answerKey = { ...answerKey, answer, acceptedAnswers };
  }
  return {
    skill: q.skill, type: q.type, topicId: q.topicId ? Number(q.topicId) : null, difficulty: q.difficulty,
    points: Number(q.points), content: q.content, answerKey, rubric: q.rubric, explanation: q.explanation || null, status,
  };
}

export default function QuestionFormPage() {
  const { questionId } = useParams();
  const isNew = !questionId;
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher'; // Manager chỉ xem
  const topics = useAsync(() => questionsApi.topics(), []);
  const existing = useAsync(() => (isNew ? Promise.resolve(null) : questionsApi.get(questionId)), [questionId]);

  const [q, setQ] = useState(isNew ? blankQuestion() : null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (existing.data) setQ({ ...existing.data, topicId: existing.data.topicId ?? '', explanation: existing.data.explanation ?? '' });
  }, [existing.data]);

  if (existing.loading || !q) return existing.error ? <Alert error={existing.error} /> : <Spinner />;

  const isSet = REAL_BACKEND && isNew && q.type === 'matching' && 'headings' in (q.content || {});
  const set = (patch) => { setSaved(false); setError(null); setQ((prev) => ({ ...prev, ...patch })); };
  const changeType = (type) => {
    if (type === q.type) return;
    const b = blankQuestion(type);
    set({ type: type, content: b.content, answerKey: b.answerKey, rubric: b.rubric, skill: DEFAULT_SKILL[type] || q.skill, ...(type === 'multiple_select' ? { points: b.points } : {}) });
  };

  const save = async (status) => {
    setSaving(true);
    setError(null);
    try {
      if (isSet) {
        const problem = matchingSetProblem(q.content);
        if (problem) throw new Error(problem);
        await questionsApi.createMatchingSet({
          skill: q.skill, topicId: q.topicId ? Number(q.topicId) : null, difficulty: q.difficulty, points: Number(q.points),
          explanation: q.explanation || null, status, ...q.content,
        });
        navigate('/questions');
        return;
      }
      const payload = toPayload(q, status);
      const result = isNew ? await questionsApi.create(payload) : await questionsApi.update(q.id, payload);
      if (isNew) navigate(`/questions/${result.id}`, { replace: true });
      else { setQ({ ...result, topicId: result.topicId ?? '', explanation: result.explanation ?? '' }); setSaved(true); }
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    setError(null);
    try {
      await questionsApi.setStatus(q.id, 'archived');
      navigate('/questions');
    } catch (err) {
      setError(err);
    }
  };

  const fe = error?.fieldErrors || {};
  const typeInfo = QUESTION_TYPES[q.type];
  // Đang tạo MỚI một bộ ghép nối (backend thật); câu matching đã có (một mục) soạn như trắc nghiệm.
  const editorType = isSet ? 'matching_set' : q.type;

  return (
    <>
      <PageHeader
        title={isNew ? 'Tạo câu hỏi' : `Câu hỏi #${q.id}`}
        subtitle={<><Link to="/questions">← Ngân hàng câu hỏi</Link>{!isNew && <> · <StatusBadge status={q.status} /> · cập nhật {formatDate(q.updatedAt)}</>}</>}
        actions={canEdit && !isNew && q.status !== 'archived' && <Button variant="ghost" onClick={archive}>Lưu trữ</Button>} />

      <Alert error={error} />
      {saved && <Alert kind="success">Đã lưu.</Alert>}

      <div className="editor-layout">
        <fieldset disabled={!canEdit} className="plain-fieldset">
          <Card title="Thông tin chung">
            <div className="form-grid">
              <Field label="Dạng câu hỏi" hint={!isNew ? 'Không đổi được sau khi tạo' : typeInfo.autoGraded ? 'Tự chấm' : 'Giáo viên chấm tay'}>
                <select value={q.type} disabled={!isNew} onChange={(e) => changeType(e.target.value)}>
                  {typeOptions(REAL_BACKEND).map(([k, v]) => <option key={k} value={k}>{k === 'matching' && REAL_BACKEND ? 'Ghép nối (bộ nhiều mục)' : v.name}</option>)}
                </select>
              </Field>
              <Field label="Kỹ năng" error={fe.skill}>
                <select value={q.skill} onChange={(e) => set({ skill: e.target.value })}>
                  {SKILLS.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Chủ đề">
                <select value={q.topicId} onChange={(e) => set({ topicId: e.target.value })}>
                  <option value="">— Không —</option>
                  {topics.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Độ khó">
                <select value={q.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
                  {DIFFICULTIES.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
                </select>
              </Field>
              <Field label={isSet ? 'Điểm mỗi mục' : 'Điểm'} error={fe.points} hint={q.type === 'multiple_select' ? 'Mặc định = số đáp án phải chọn' : undefined}>
                <input type="number" min={0} step={0.5} value={q.points} onChange={(e) => set({ points: e.target.value })} />
              </Field>
            </div>
          </Card>

          <Card title={`Nội dung & đáp án — ${typeInfo.name}`}>
            <div className="stack">
              <QuestionEditor type={editorType} content={q.content} answerKey={q.answerKey} rubric={q.rubric} fe={fe}
                onContent={(content) => set({ content, ...(q.type === 'multiple_select' && content.selectCount !== q.content.selectCount && Number(q.points) === q.content.selectCount ? { points: content.selectCount } : {}) })} onAnswerKey={(answerKey) => set({ answerKey })} onRubric={(rubric) => set({ rubric })} />
              <Field label="Giải thích (hiện cho học viên sau khi công bố kết quả)">
                <textarea rows={2} value={q.explanation} onChange={(e) => set({ explanation: e.target.value })} />
              </Field>
            </div>
          </Card>

          {canEdit && (
            <div className="row sticky-actions">
              <Button variant="ghost" loading={saving} onClick={() => save('draft')}>Lưu nháp</Button>
              <Button loading={saving} onClick={() => save('published')}>Lưu & công bố</Button>
            </div>
          )}
        </fieldset>

        <aside>
          <Card title="Học viên sẽ thấy">
            <div className="preview">
              <QuestionPreview type={editorType} content={q.content} />
            </div>
            <p className="muted small">Đáp án và rubric không bao giờ hiện ở đây — backend cũng không gửi chúng cho học viên.</p>
          </Card>
        </aside>
      </div>
    </>
  );
}
