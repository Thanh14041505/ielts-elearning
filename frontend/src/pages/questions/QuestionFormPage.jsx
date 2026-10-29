import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { questionsApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { useAuth } from '../../auth/AuthContext';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { DIFFICULTIES, QUESTION_TYPES, SKILLS } from './questionTypes';
import { QuestionEditor, QuestionPreview } from './QuestionEditors';

// Kỹ năng gợi ý khi đổi dạng câu hỏi (vẫn cho chọn lại).
const DEFAULT_SKILL = { essay: 'writing', file_submission: 'speaking' };

function blankQuestion(type = 'multiple_choice') {
  const t = QUESTION_TYPES[type];
  return {
    questionType: type, skill: DEFAULT_SKILL[type] || 'reading', topicId: '', difficulty: 'medium', points: 1,
    content: t.newContent(), answerKey: t.newAnswerKey(), rubric: t.newRubric ? t.newRubric() : null, explanation: '', status: 'draft',
  };
}

// Dọn dữ liệu trước khi gửi: bỏ đáp án rỗng, đổi topicId '' -> null.
function toPayload(q, status) {
  const clean = (arr) => (arr || []).map((s) => String(s).trim()).filter(Boolean);
  let answerKey = q.answerKey;
  if (q.questionType === 'fill_blank') {
    answerKey = { ...answerKey, blanks: Object.fromEntries(Object.entries(answerKey.blanks || {}).map(([k, v]) => [k, clean(v)])) };
  }
  if (q.questionType === 'short_answer') answerKey = { ...answerKey, accepted: clean(answerKey.accepted) };
  return {
    skill: q.skill, questionType: q.questionType, topicId: q.topicId ? Number(q.topicId) : null, difficulty: q.difficulty,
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

  const set = (patch) => { setSaved(false); setError(null); setQ((prev) => ({ ...prev, ...patch })); };
  const changeType = (type) => {
    if (type === q.questionType) return;
    const b = blankQuestion(type);
    set({ questionType: type, content: b.content, answerKey: b.answerKey, rubric: b.rubric, skill: DEFAULT_SKILL[type] || q.skill });
  };

  const save = async (status) => {
    setSaving(true);
    setError(null);
    try {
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
  const typeInfo = QUESTION_TYPES[q.questionType];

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
                <select value={q.questionType} disabled={!isNew} onChange={(e) => changeType(e.target.value)}>
                  {Object.entries(QUESTION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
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
              <Field label="Điểm" error={fe.points}>
                <input type="number" min={0} step={0.5} value={q.points} onChange={(e) => set({ points: e.target.value })} />
              </Field>
            </div>
          </Card>

          <Card title={`Nội dung & đáp án — ${typeInfo.name}`}>
            <div className="stack">
              <QuestionEditor type={q.questionType} content={q.content} answerKey={q.answerKey} rubric={q.rubric} fe={fe}
                onContent={(content) => set({ content })} onAnswerKey={(answerKey) => set({ answerKey })} onRubric={(rubric) => set({ rubric })} />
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
              <QuestionPreview type={q.questionType} content={q.content} />
            </div>
            <p className="muted small">Đáp án và rubric không bao giờ hiện ở đây — backend cũng không gửi chúng cho học viên.</p>
          </Card>
        </aside>
      </div>
    </>
  );
}
