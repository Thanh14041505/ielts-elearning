import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { assessmentsApi, classesApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { SKILLS, questionSummary, skillName, typeName, difficultyName, QUESTION_TYPES } from '../questions/questionTypes';
import { QuestionPreview } from '../questions/QuestionEditors';
import { ASSESSMENT_TYPES, RELEASE_POLICIES, isoToLocalInput, localInputToIso } from './assessmentOptions';
import { QuestionPicker } from './QuestionPicker';

let keySeq = 0;
const newKey = () => `k${++keySeq}`; // khóa tạm cho React với phần/câu chưa lưu (chưa có id)

const blankAssessment = (classId = '') => ({
  title: '', assessmentType: 'practice', classId, isPublicPractice: false, description: '', instructions: '',
  timeLimitMinutes: '', opensAt: '', closesAt: '', maxAttempts: 1, releasePolicy: 'after_grading',
  randomizeQuestions: false, shuffleOptions: false, status: 'draft',
  sections: [{ _key: newKey(), skill: 'reading', title: 'Reading', instructions: '', timeLimitMinutes: '', questions: [] }],
});

// Dữ liệu từ API -> state của form (giờ UTC -> giờ máy, null -> '').
const fromApi = (a) => ({
  ...a,
  classId: a.classId ?? '',
  timeLimitMinutes: a.timeLimitMinutes ?? '',
  opensAt: isoToLocalInput(a.opensAt),
  closesAt: isoToLocalInput(a.closesAt),
  sections: a.sections.map((s) => ({ ...s, _key: `s${s.id}`, timeLimitMinutes: s.timeLimitMinutes ?? '', questions: s.questions.map((q) => ({ ...q, _key: `q${q.id}` })) })),
});

const META_FIELDS = (a) => ({
  title: a.title, description: a.description, instructions: a.instructions,
  opensAt: localInputToIso(a.opensAt), closesAt: localInputToIso(a.closesAt), releasePolicy: a.releasePolicy,
});

const toPayload = (a) => ({
  ...META_FIELDS(a),
  assessmentType: a.assessmentType,
  classId: a.isPublicPractice ? null : (a.classId ? Number(a.classId) : null),
  isPublicPractice: a.isPublicPractice,
  timeLimitMinutes: a.timeLimitMinutes === '' ? null : Number(a.timeLimitMinutes),
  maxAttempts: Number(a.maxAttempts),
  randomizeQuestions: a.randomizeQuestions,
  shuffleOptions: a.shuffleOptions,
  sections: a.sections.map((s) => ({
    id: s.id, skill: s.skill, title: s.title, instructions: s.instructions,
    timeLimitMinutes: s.timeLimitMinutes === '' ? null : Number(s.timeLimitMinutes),
    questions: s.questions.map((q) => ({ id: q.id, questionId: q.questionId, points: q.points })),
  })),
});

export default function AssessmentBuilderPage() {
  const { assessmentId } = useParams();
  const isNew = !assessmentId;
  const navigate = useNavigate();
  const [params] = useSearchParams(); // ?classId=… khi bấm "Giao đề cho lớp" từ trang lớp
  const { user } = useAuth();
  const canEdit = user.role === 'admin' || user.role === 'teacher'; // Manager: chỉ xem

  const existing = useAsync(() => (isNew ? Promise.resolve(null) : assessmentsApi.get(assessmentId)), [assessmentId]);
  const classes = useAsync(() => classesApi.list({ pageSize: 100 }), []);

  const [a, setA] = useState(isNew ? blankAssessment(params.get('classId') || '') : null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(null); // index của phần đang mở bảng chọn câu hỏi
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (existing.data) setA(fromApi(existing.data));
  }, [existing.data]);

  const usedIds = useMemo(() => new Set((a?.sections || []).flatMap((s) => s.questions.map((q) => q.questionId))), [a]);

  if (existing.error) return <Alert error={existing.error} />;
  if (existing.loading || !a) return <Spinner />;

  const isDraft = a.status === 'draft';
  const locked = !canEdit || !isDraft; // khóa cấu trúc đề
  const fe = error?.fieldErrors || {};
  const sectionErrors = (error?.details || []).filter((d) => d.field?.startsWith('sections')).map((d) => d.message);

  // Sửa form thì ẩn thông báo cũ (lỗi sẽ được kiểm tra lại khi bấm lưu).
  const set = (patch) => { setNotice(''); setError(null); setA((prev) => ({ ...prev, ...patch })); };
  const setSection = (i, patch) => set({ sections: a.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setQuestions = (i, questions) => setSection(i, { questions });
  const move = (list, from, to) => {
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  };

  const addFromBank = (i, bankQuestions) => {
    const added = bankQuestions.filter((q) => !usedIds.has(q.id)).map((q) => ({
      _key: newKey(), questionId: q.id, type: q.type, points: q.points,
      question: { id: q.id, skill: q.skill, difficulty: q.difficulty, topicName: q.topicName, content: q.content },
    }));
    setQuestions(i, [...a.sections[i].questions, ...added]);
    setPicker(null);
    setNotice(`Đã thêm ${added.length} câu vào phần ${i + 1}.`);
  };

  const run = async (fn, okMessage) => {
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const result = await fn();
      if (result) setA(fromApi(result));
      if (okMessage) setNotice(okMessage);
      return result;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (isNew) {
      const created = await run(() => assessmentsApi.create(toPayload(a)));
      if (created) navigate(`/assessments/${created.id}`, { replace: true });
    } else {
      await run(() => assessmentsApi.update(a.id, isDraft ? toPayload(a) : META_FIELDS(a)), 'Đã lưu.');
    }
  };

  const publish = async () => {
    // Lưu bản mới nhất rồi mới công bố, để server kiểm tra đúng nội dung đang thấy.
    let id = a.id;
    if (isNew) {
      const created = await run(() => assessmentsApi.create(toPayload(a)));
      if (!created) return;
      id = created.id;
      navigate(`/assessments/${id}`, { replace: true });
    } else if (!(await run(() => assessmentsApi.update(id, toPayload(a))))) return;
    await run(() => assessmentsApi.publish(id), 'Đã công bố. Câu hỏi đã được đóng băng vào đề.');
  };

  const totalPoints = a.sections.reduce((t, s) => t + s.questions.reduce((u, q) => u + Number(q.points || 0), 0), 0);
  const questionCount = a.sections.reduce((t, s) => t + s.questions.length, 0);
  const manualCount = a.sections.reduce((t, s) => t + s.questions.filter((q) => !QUESTION_TYPES[q.type]?.autoGraded).length, 0);

  return (
    <>
      <PageHeader
        title={isNew ? 'Tạo đề' : a.title || `Đề #${a.id}`}
        subtitle={<><Link to="/assessments">← Đề thi / bài tập</Link>{!isNew && <> · <StatusBadge status={a.status} />{a.publishedAt && ` · công bố ${formatDate(a.publishedAt)}`}</>}</>}
        actions={(
          <>
            {user.role === 'admin' && existing.data?.status === 'published' &&
              existing.data.assessmentType === 'mock_test' && existing.data.classId && !existing.data.isPublicPractice &&
              <Link className="btn btn-ghost" to={`/assessments/${a.id}/exam-tickets`}>Phiếu dự thi</Link>}
            {!isNew && a.status !== 'draft' && <Button variant="ghost" onClick={() => navigate(`/assessments/${a.id}/results`)}>Kết quả lớp</Button>}
            <Button variant="ghost" onClick={() => setPreview((v) => !v)}>{preview ? 'Về trình soạn' : 'Xem như học viên'}</Button>
            {canEdit && !isNew && a.status !== 'archived' && (
              <Button variant="ghost" onClick={() => run(() => assessmentsApi.archive(a.id), 'Đã lưu trữ.')}>Lưu trữ</Button>
            )}
          </>
        )} />

      {!isDraft && canEdit && (
        <Alert kind="info">
          Đề đã công bố: câu hỏi đã được <strong>đóng băng</strong> (sửa câu gốc trong ngân hàng không ảnh hưởng đề này).
          Chỉ còn sửa được tên, mô tả, hướng dẫn, thời gian mở/đóng và cách công bố kết quả.
        </Alert>
      )}
      <Alert error={error} />
      {sectionErrors.length > 0 && <Alert>{sectionErrors.join(' · ')}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      {preview ? <StudentPreview a={a} /> : (
        <div className="editor-layout">
          <div>
            <Card title="Cài đặt chung">
              <fieldset disabled={!canEdit} className="form-grid">
                <Field label="Tên đề" error={fe.title}>
                  <input value={a.title} onChange={(e) => set({ title: e.target.value })} placeholder="vd: Mock test Reading tuần 3" />
                </Field>
                <Field label="Loại">
                  <select value={a.assessmentType} disabled={locked} onChange={(e) => set({ assessmentType: e.target.value })}>
                    {Object.entries(ASSESSMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Giao cho lớp" error={fe.classId}>
                  <select value={a.classId} disabled={locked || a.isPublicPractice} onChange={(e) => set({ classId: e.target.value })}>
                    <option value="">— Chọn lớp —</option>
                    {classes.data?.data.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                  </select>
                </Field>
                <Field label="Thời gian làm bài (phút)" hint="Bỏ trống = không giới hạn" error={fe.timeLimitMinutes}>
                  <input type="number" min={1} disabled={locked} value={a.timeLimitMinutes} onChange={(e) => set({ timeLimitMinutes: e.target.value })} />
                </Field>
                <Field label="Mở lúc" hint="Bỏ trống = mở ngay khi công bố">
                  <input type="datetime-local" value={a.opensAt} onChange={(e) => set({ opensAt: e.target.value })} />
                </Field>
                <Field label="Đóng lúc" error={fe.closesAt} hint="Bỏ trống = không đóng">
                  <input type="datetime-local" value={a.closesAt} onChange={(e) => set({ closesAt: e.target.value })} />
                </Field>
                <Field label="Số lần làm tối đa" error={fe.maxAttempts}>
                  <input type="number" min={1} max={20} disabled={locked} value={a.maxAttempts} onChange={(e) => set({ maxAttempts: e.target.value })} />
                </Field>
                <Field label="Công bố đáp án / kết quả">
                  <select value={a.releasePolicy} onChange={(e) => set({ releasePolicy: e.target.value })}>
                    {Object.entries(RELEASE_POLICIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Hướng dẫn cho học viên">
                  <textarea rows={2} value={a.instructions} onChange={(e) => set({ instructions: e.target.value })} />
                </Field>
                <div className="form-actions row">
                  <label className="check"><input type="checkbox" disabled={locked} checked={a.randomizeQuestions} onChange={(e) => set({ randomizeQuestions: e.target.checked })} /> Xáo thứ tự câu hỏi</label>
                  <label className="check"><input type="checkbox" disabled={locked} checked={a.shuffleOptions} onChange={(e) => set({ shuffleOptions: e.target.checked })} /> Xáo thứ tự đáp án trắc nghiệm</label>
                  {user.role === 'admin' && (
                    <label className="check"><input type="checkbox" disabled={locked} checked={a.isPublicPractice} onChange={(e) => set({ isPublicPractice: e.target.checked, classId: '' })} /> Luyện tập công khai (mọi học viên)</label>
                  )}
                </div>
              </fieldset>
            </Card>

            {a.sections.map((s, i) => (
              <Card key={s._key} title={`Phần ${i + 1}`}
                actions={!locked && (
                  <div className="row">
                    <Button variant="ghost" disabled={i === 0} onClick={() => set({ sections: move(a.sections, i, i - 1) })} title="Lên">↑</Button>
                    <Button variant="ghost" disabled={i === a.sections.length - 1} onClick={() => set({ sections: move(a.sections, i, i + 1) })} title="Xuống">↓</Button>
                    <Button variant="ghost" disabled={a.sections.length === 1} onClick={() => set({ sections: a.sections.filter((_, j) => j !== i) })}>Xóa phần</Button>
                  </div>
                )}>
                <fieldset disabled={locked} className="form-grid">
                  <Field label="Kỹ năng">
                    <select value={s.skill} onChange={(e) => setSection(i, { skill: e.target.value, title: s.title === skillName(s.skill) ? skillName(e.target.value) : s.title })}>
                      {SKILLS.map((k) => <option key={k.code} value={k.code}>{k.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Tiêu đề phần"><input value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} /></Field>
                  <Field label="Thời gian riêng (phút)" hint="Không bắt buộc"><input type="number" min={1} value={s.timeLimitMinutes} onChange={(e) => setSection(i, { timeLimitMinutes: e.target.value })} /></Field>
                  <Field label="Hướng dẫn phần"><textarea rows={2} value={s.instructions} onChange={(e) => setSection(i, { instructions: e.target.value })} /></Field>
                </fieldset>

                {!s.questions.length ? <EmptyState>Phần này chưa có câu hỏi.</EmptyState> : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>#</th><th style={{ width: '45%' }}>Câu hỏi</th><th>Dạng</th><th>Độ khó</th><th>Điểm</th>{!locked && <th />}</tr></thead>
                      <tbody>
                        {s.questions.map((q, qi) => (
                          <tr key={q._key}>
                            <td className="muted">{qi + 1}</td>
                            <td><span className="clamp">{questionSummary(q.question || {})}</span><small className="muted">Ngân hàng #{q.questionId}</small></td>
                            <td>{typeName(q.type)}</td>
                            <td>{difficultyName(q.question?.difficulty)}</td>
                            <td><input type="number" className="narrow-select" min={0} step={0.5} disabled={locked} value={q.points}
                              onChange={(e) => setQuestions(i, s.questions.map((x, j) => (j === qi ? { ...x, points: e.target.value } : x)))} /></td>
                            {!locked && (
                              <td className="right">
                                <Button variant="ghost" disabled={qi === 0} onClick={() => setQuestions(i, move(s.questions, qi, qi - 1))}>↑</Button>
                                <Button variant="ghost" disabled={qi === s.questions.length - 1} onClick={() => setQuestions(i, move(s.questions, qi, qi + 1))}>↓</Button>
                                <Button variant="ghost" onClick={() => setQuestions(i, s.questions.filter((_, j) => j !== qi))}>✕</Button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!locked && (picker === i ? (
                  <QuestionPicker skill={s.skill} usedIds={usedIds} onAdd={(qs) => addFromBank(i, qs)} onClose={() => setPicker(null)} />
                ) : (
                  <div className="row top-gap"><Button variant="ghost" onClick={() => setPicker(i)}>+ Thêm câu hỏi từ ngân hàng</Button></div>
                ))}
              </Card>
            ))}

            {!locked && (
              <Button variant="ghost" onClick={() => set({ sections: [...a.sections, { _key: newKey(), skill: 'listening', title: 'Listening', instructions: '', timeLimitMinutes: '', questions: [] }] })}>
                + Thêm phần
              </Button>
            )}
          </div>

          <aside>
            <Card title="Tóm tắt">
              <dl className="info">
                <dt>Số phần</dt><dd>{a.sections.length}</dd>
                <dt>Số câu</dt><dd>{questionCount}</dd>
                <dt>Tổng điểm</dt><dd>{Math.round(totalPoints * 100) / 100}</dd>
                <dt>Chấm tự động</dt><dd>{questionCount - manualCount} câu</dd>
                <dt>Giáo viên chấm</dt><dd>{manualCount} câu</dd>
              </dl>
              {a.sections.map((s, i) => (
                <p key={s._key} className="small muted">Phần {i + 1} · {skillName(s.skill)}: {s.questions.length} câu</p>
              ))}
              {canEdit && a.status !== 'archived' && (
                <div className="stack tight top-gap">
                  <Button variant="ghost" loading={busy} onClick={saveDraft}>{isDraft ? 'Lưu nháp' : 'Lưu thay đổi'}</Button>
                  {isDraft && <Button loading={busy} onClick={publish}>Công bố đề</Button>}
                  {isDraft && <small className="muted">Khi công bố, câu hỏi được chép (đóng băng) vào đề. Mọi câu phải đã công bố trong ngân hàng.</small>}
                </div>
              )}
            </Card>
          </aside>
        </div>
      )}
    </>
  );
}

/** Xem đề như học viên: chỉ dùng content, không đáp án. Bản đầy đủ có đồng hồ sẽ là màn làm bài. */
function StudentPreview({ a }) {
  let n = 0;
  return (
    <Card title={a.title || 'Đề chưa đặt tên'}>
      <p className="muted">
        {a.timeLimitMinutes ? `Thời gian: ${a.timeLimitMinutes} phút` : 'Không giới hạn thời gian'}
        {' · '}Số lần làm: {a.maxAttempts}
      </p>
      {a.instructions && <p className="prewrap">{a.instructions}</p>}
      {a.sections.map((s, i) => (
        <section key={s._key} className="preview-section">
          <h3>Phần {i + 1}: {s.title || skillName(s.skill)}</h3>
          {s.instructions && <p className="prewrap muted">{s.instructions}</p>}
          {s.questions.map((q) => (
            <div key={q._key} className="preview-question">
              <div className="row-between"><strong>Câu {++n}</strong><span className="muted small">{q.points} điểm</span></div>
              <QuestionPreview type={q.type} content={q.contentSnapshot || q.question?.content} />
            </div>
          ))}
        </section>
      ))}
    </Card>
  );
}
