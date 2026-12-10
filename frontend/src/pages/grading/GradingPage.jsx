import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { GRADING_HAS_COMPLETE, gradingApi } from '../../api/services';
import { countWords } from '../../api/mock/grading';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, Field, PageHeader, Spinner } from '../../components/ui';
import { skillName, typeName } from '../questions/questionTypes';
import { SubmissionFiles } from '../attempts/SubmissionFiles';

const round2 = (n) => Math.round(n * 100) / 100;

/** Điểm gợi ý từ rubric: tỉ lệ (tổng điểm tiêu chí / tổng tối đa) × điểm câu. Giáo viên vẫn sửa được. */
function suggestedScore(rubricScores, criteria, points) {
  const filled = rubricScores.filter((r) => r.score !== '' && r.score != null);
  if (!criteria.length || filled.length < criteria.length) return null;
  const max = criteria.reduce((t, c) => t + Number(c.maxScore), 0);
  const got = filled.reduce((t, r) => t + Number(r.score), 0);
  return max ? round2((got / max) * points) : null;
}

export default function GradingPage() {
  const { attemptId } = useParams();
  const [d, setD] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [overall, setOverall] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => gradingApi.get(attemptId).then((data) => { setD(data); setOverall(data.overallFeedback || ''); }).catch(setLoadError);
  useEffect(() => { load(); }, [attemptId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) return <Alert error={loadError} />;
  if (!d) return <Spinner />;

  const manual = d.sections.flatMap((s) => s.questions.filter((q) => q.manual).map((q) => ({ ...q, section: s })));
  const allGraded = manual.every((q) => q.gradingStatus === 'graded');
  const done = d.gradingStatus === 'completed';

  const finish = async (complete) => {
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const res = await gradingApi.finish(attemptId, { overallFeedback: overall, complete });
      setD(res);
      setNotice(complete ? 'Đã hoàn tất chấm. Học viên sẽ thấy điểm và nhận xét theo chính sách công bố của đề.' : 'Đã lưu nhận xét chung.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={`Chấm bài: ${d.student.fullName}`}
        subtitle={<><Link to="/grading">← Hàng đợi chấm</Link> · {d.title} · lượt {d.attemptNo} · nộp {formatDate(d.submittedAt)}</>}
        actions={<span className={`badge badge-${done ? 'completed' : 'planned'}`}>{done ? 'Đã chấm xong' : 'Đang chấm'}</span>} />
      {!d.canGrade && <Alert kind="info">Bạn đang xem ở chế độ theo dõi — chỉ giáo viên phụ trách hoặc Admin được chấm.</Alert>}
      {done && d.gradedBy && <Alert kind="success">Đã chấm xong bởi {d.gradedBy.fullName} lúc {formatDate(d.gradedAt)}. Vẫn có thể sửa điểm từng câu, điểm tổng sẽ tự cập nhật.</Alert>}

      <Card>
        <dl className="info">
          {d.objectiveScore != null && <><dt>Phần tự chấm</dt><dd>{d.objectiveScore} điểm (Listening/Reading — máy chấm)</dd></>}
          <dt>Tự luận</dt><dd>{manual.filter((q) => q.gradingStatus === 'graded').length}/{manual.length} câu đã chấm</dd>
          {GRADING_HAS_COMPLETE && <><dt>Điểm tổng</dt><dd>{d.totalScore != null ? <strong>{d.totalScore} / {d.maxScore}</strong> : <span className="muted">có sau khi hoàn tất chấm</span>}</dd></>}
        </dl>
      </Card>

      {manual.map((q, i) => (
        <ManualQuestion key={q.id} q={q} index={i} attemptId={attemptId} canGrade={d.canGrade}
          onSaved={(g) => { setD((prev) => ({ ...prev, sections: prev.sections.map((s) => ({ ...s, questions: s.questions.map((x) => (x.id === q.id ? { ...x, ...g } : x)) })) })); if (done) load(); }} />
      ))}

      <Card title={GRADING_HAS_COMPLETE ? 'Nhận xét chung & hoàn tất' : 'Nhận xét chung'}>
        <fieldset disabled={!d.canGrade} className="stack">
          <Field label="Nhận xét chung cho học viên">
            <textarea rows={4} maxLength={2000} value={overall} onChange={(e) => setOverall(e.target.value)} placeholder="Điểm mạnh, điểm cần cải thiện, gợi ý luyện tập…" />
          </Field>
          <Alert error={error} />
          {notice && <Alert kind="success">{notice}</Alert>}
          {d.canGrade && (
            <div className="row">
              <Button variant="ghost" loading={busy} onClick={() => finish(false)}>Lưu nhận xét</Button>
              {GRADING_HAS_COMPLETE && !done && <Button loading={busy} disabled={!allGraded} onClick={() => finish(true)}>Hoàn tất chấm</Button>}
              {GRADING_HAS_COMPLETE && !done && !allGraded && <small className="muted">Chấm và lưu hết các câu tự luận để hoàn tất.</small>}
            </div>
          )}
          {!GRADING_HAS_COMPLETE && <small className="muted">Điểm do hệ thống tính từ rubric từng câu. Khi mọi câu tự luận đã chấm, lượt tự chuyển sang "Đã chấm" và học viên thấy kết quả (kèm nhận xét chung) theo chính sách công bố của đề.</small>}
        </fieldset>
      </Card>
    </>
  );
}

function ManualQuestion({ q, index, attemptId, canGrade, onSaved }) {
  const criteria = q.rubric?.criteria || [];
  const init = () => criteria.map((c) => ({ name: c.name, score: q.rubricScores?.find((r) => r.name === c.name)?.score ?? '' }));
  const [rubricScores, setRubricScores] = useState(init);
  const [score, setScore] = useState(q.manualScore ?? '');
  const [scoreTouched, setScoreTouched] = useState(q.manualScore != null);
  const [feedback, setFeedback] = useState(q.feedback || '');
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // Tệp nhận xét (chỉ có khi chạy backend thật; bản mock không có API tệp).
  const [fbFiles, setFbFiles] = useState(q.feedbackFiles || []);
  const [fbBusy, setFbBusy] = useState(false);
  const [fbError, setFbError] = useState(null);
  const fbRun = async (fn) => {
    setFbBusy(true);
    setFbError(null);
    try {
      setFbFiles(await fn());
    } catch (err) {
      setFbError(err);
    } finally {
      setFbBusy(false);
    }
  };
  const pickFeedbackFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) fbRun(() => gradingApi.attachFeedbackFile(attemptId, q.id, f));
  };

  const suggestion = suggestedScore(rubricScores, criteria, q.points);
  const setCriterion = (i, v) => {
    const next = rubricScores.map((r, j) => (j === i ? { ...r, score: v } : r));
    setRubricScores(next);
    setSaved(false);
    // Điểm câu đi theo gợi ý cho tới khi giáo viên tự sửa ô điểm.
    if (!scoreTouched) {
      const s = suggestedScore(next, criteria, q.points);
      setScore(s ?? '');
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const g = await gradingApi.gradeAnswer(attemptId, q.id, { rubricScores, score, feedback });
      setSaved(true);
      onSaved(g);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const text = q.answer?.text || '';
  const words = countWords(text);
  const fe = error?.fieldErrors || {};

  return (
    <Card title={`Câu tự luận ${index + 1} · ${skillName(q.section.skill)} · ${typeName(q.type)}`}
      actions={q.gradingStatus === 'graded' ? <span className="badge badge-completed">Đã chấm: {q.finalScore}/{q.points}</span> : <span className="badge badge-planned">Chờ chấm</span>}>
      <div className="grading-layout">
        <div>
          <p className="prewrap q-prompt">{q.content?.prompt}</p>
          {q.type === 'essay' ? (
            <>
              <div className="essay-box tall prewrap">{text || <em className="muted">(học viên để trống)</em>}</div>
              <small className={words < (q.content?.minWords || 0) ? 'field-error' : 'muted'}>{words} từ · yêu cầu tối thiểu {q.content?.minWords}</small>
            </>
          ) : (
            <div className="essay-box">
              {q.answer?.files?.length
                ? <SubmissionFiles files={q.answer.files} />
                : <em className="muted">(học viên không nộp tệp)</em>}
            </div>
          )}
        </div>

        <fieldset disabled={!canGrade} className="stack tight grading-panel">
          <strong>Rubric</strong>
          {criteria.map((c, i) => (
            <div key={c.name} className="row-between">
              <label htmlFor={`r-${q.id}-${i}`} className="small grow">{c.name}</label>
              <select id={`r-${q.id}-${i}`} className="narrow-select" value={rubricScores[i]?.score ?? ''} onChange={(e) => setCriterion(i, e.target.value)}>
                <option value="">—</option>
                {Array.from({ length: Number(c.maxScore) * 2 + 1 }, (_, k) => k / 2).map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          ))}
          {suggestion != null && <small className="muted">Gợi ý theo rubric: {suggestion}/{q.points} (trung bình tỉ lệ các tiêu chí)</small>}
          <Field label={`Điểm câu (tối đa ${q.points})`} error={fe.score}>
            <input type="number" min={0} max={q.points} step={0.25} value={score}
              onChange={(e) => { setScore(e.target.value); setScoreTouched(true); setSaved(false); }} />
          </Field>
          <Field label="Nhận xét cho câu này">
            <textarea rows={4} value={feedback} onChange={(e) => { setFeedback(e.target.value); setSaved(false); }} />
          </Field>
          {gradingApi.attachFeedbackFile && (
            <Field label="Tệp nhận xét (không bắt buộc, tối đa 3)" hint="PDF, Word, PowerPoint, âm thanh hoặc video; học viên xem được khi kết quả đã công bố">
              <div className="stack tight">
                <SubmissionFiles files={fbFiles} disabled={fbBusy}
                  onRemove={canGrade ? (f) => fbRun(async () => { await gradingApi.removeFeedbackFile(attemptId, q.id, f.fileId); return fbFiles.filter((x) => x.fileId !== f.fileId); }) : undefined} />
                {canGrade && fbFiles.length < 3 && <input type="file" disabled={fbBusy} onChange={pickFeedbackFile} />}
                {fbBusy && <small className="muted">Đang xử lý…</small>}
                <Alert error={fbError} />
              </div>
            </Field>
          )}
          <Alert error={error} />
          {canGrade && (
            <div className="row">
              <Button loading={busy} onClick={save}>Lưu điểm câu này</Button>
              {saved && <small className="right-answer">Đã lưu ✓</small>}
            </div>
          )}
          {q.gradedBy && <small className="muted">Chấm bởi {q.gradedBy.fullName} · {formatDate(q.gradedAt)}</small>}
        </fieldset>
      </div>
    </Card>
  );
}
