import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { attemptsApi } from '../../api/services';
import { ApiError, friendlyMessage } from '../../api/client';
import { isAnswered } from '../../api/mock/grading';
import { Alert, Button, Spinner } from '../../components/ui';
import { skillName } from '../questions/questionTypes';
import { AnswerInput } from './AnswerInputs';
import { GroupContext } from './GroupContext';

const SAVE_DELAY_MS = 700; // gom các lần gõ phím liên tiếp thành một lần lưu
const ENDED = ['ATTEMPT_EXPIRED', 'ATTEMPT_ALREADY_SUBMITTED'];

function formatClock(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export default function AttemptPage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const [att, setAtt] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [answers, setAnswers] = useState({});
  const [current, setCurrent] = useState(0);
  const [flagged, setFlagged] = useState(new Set());
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [saveError, setSaveError] = useState('');
  const [remaining, setRemaining] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const offsetRef = useRef(0); // giờ server - giờ máy
  const answersRef = useRef({});
  const dirtyRef = useRef(new Set()); // câu đã sửa nhưng chưa lưu xong
  const timersRef = useRef({});
  const endedRef = useRef(false);
  const submittingRef = useRef(false); // chặn gọi nộp nhiều lần (đồng hồ gọi mỗi giây khi đã hết giờ)

  const goResult = useCallback(() => {
    endedRef.current = true;
    navigate(`/attempts/${attemptId}/result`, { replace: true });
  }, [attemptId, navigate]);

  // Tải lượt làm bài
  useEffect(() => {
    attemptsApi.get(attemptId)
      .then((data) => {
        if (data.status !== 'in_progress') return goResult();
        offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
        answersRef.current = data.answers || {};
        setAnswers(data.answers || {});
        setAtt(data);
        return null;
      })
      .catch(setLoadError);
  }, [attemptId, goResult]);

  // Danh sách câu phẳng để đánh số 1..n và điều hướng
  const flat = useMemo(() => (att ? att.sections.flatMap((s, si) => s.questions.map((q) => ({ ...q, section: s, sectionIndex: si }))) : []), [att]);

  const saveOne = useCallback(async (qid) => {
    setSaveState('saving');
    try {
      await attemptsApi.saveAnswer(attemptId, qid, answersRef.current[qid] ?? null);
      dirtyRef.current.delete(String(qid));
      setSaveError('');
      setSaveState(dirtyRef.current.size ? 'saving' : 'saved');
    } catch (err) {
      if (err instanceof ApiError && ENDED.includes(err.code)) return goResult();
      setSaveState('error');
      setSaveError(friendlyMessage(err));
    }
    return null;
  }, [attemptId, goResult]);

  /** Lưu ngay mọi câu còn dở (trước khi nộp, hoặc bấm "Thử lại"). */
  const flushAll = useCallback(async () => {
    Object.values(timersRef.current).forEach(clearTimeout);
    timersRef.current = {};
    for (const qid of [...dirtyRef.current]) await saveOne(qid);
    return dirtyRef.current.size === 0;
  }, [saveOne]);

  const change = (qid, value) => {
    answersRef.current = { ...answersRef.current, [qid]: value };
    setAnswers(answersRef.current);
    dirtyRef.current.add(String(qid));
    setSaveState('saving');
    clearTimeout(timersRef.current[qid]);
    timersRef.current[qid] = setTimeout(() => saveOne(qid), SAVE_DELAY_MS);
  };

  // Speaking (backend thật): tải tệp lên rồi gắn vào câu; câu trả lời cục bộ cập nhật ngay, không qua autosave văn bản.
  const setLocalAnswer = (qid, value) => {
    answersRef.current = { ...answersRef.current, [qid]: value };
    setAnswers(answersRef.current);
  };
  const attachFile = attemptsApi.attachFile && (async (qid, file) => {
    try {
      setLocalAnswer(qid, await attemptsApi.attachFile(attemptId, qid, file));
    } catch (err) {
      if (err instanceof ApiError && ENDED.includes(err.code)) { goResult(); return; }
      throw new Error(friendlyMessage(err));
    }
  });
  const removeFile = attemptsApi.removeFile && (async (qid, f) => {
    await attemptsApi.removeFile(attemptId, qid, f.fileId);
    setLocalAnswer(qid, { files: (answersRef.current[qid]?.files || []).filter((x) => x.fileId !== f.fileId) });
  });

  const submit = useCallback(async () => {
    if (endedRef.current || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    await flushAll(); // cố lưu nốt; server vẫn là nơi quyết định cuối cùng
    try {
      await attemptsApi.submit(attemptId); // idempotent: bấm 2 lần không sao
    } catch (err) {
      if (!(err instanceof ApiError && ENDED.includes(err.code))) {
        submittingRef.current = false;
        setSubmitting(false);
        setSaveError(friendlyMessage(err));
        setSaveState('error');
        return;
      }
    }
    goResult();
  }, [attemptId, flushAll, goResult]);

  // Đồng hồ: chỉ để hiển thị; hết giờ thì gọi nộp (server cũng tự chốt nếu trình duyệt đã đóng).
  useEffect(() => {
    if (!att?.deadlineAt) return undefined;
    const deadline = new Date(att.deadlineAt).getTime();
    const tick = () => {
      const ms = deadline - (Date.now() + offsetRef.current);
      setRemaining(ms);
      if (ms <= 0) submit();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [att, submit]);

  // Cảnh báo khi đóng tab lúc còn câu chưa lưu
  useEffect(() => {
    const warn = (e) => {
      if (dirtyRef.current.size && !endedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      Object.values(timersRef.current).forEach(clearTimeout);
    };
  }, []);

  if (loadError) return <Alert error={loadError} />;
  if (!att) return <Spinner full />;

  const q = flat[current];
  const answeredCount = flat.filter((x) => isAnswered(x.type, answers[x.id])).length;
  const unanswered = flat.length - answeredCount;
  const lowTime = remaining != null && remaining < 5 * 60 * 1000;
  const toggleFlag = (id) => {
    const next = new Set(flagged);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFlagged(next);
  };

  return (
    <div className="attempt">
      <header className="attempt-bar">
        <div className="grow">
          <strong>{att.assessment.title}</strong>
          <small className="muted">Lượt {att.attemptNo} · đã trả lời {answeredCount}/{flat.length}</small>
        </div>
        <span className={`save-state ${saveState}`} role="status">
          {saveState === 'saving' && 'Đang lưu…'}
          {saveState === 'saved' && 'Đã lưu ✓'}
          {saveState === 'error' && 'Chưa lưu được'}
        </span>
        {att.deadlineAt && (
          <span className={`clock ${lowTime ? 'low' : ''}`} aria-live="polite" title="Thời gian còn lại">{formatClock(remaining ?? 0)}</span>
        )}
        <Button onClick={() => setConfirming(true)} disabled={submitting}>Nộp bài</Button>
      </header>

      {saveState === 'error' && (
        <Alert>
          {saveError || 'Mất kết nối.'} Câu trả lời vẫn giữ trên máy, bấm{' '}
          <button type="button" className="link-btn" onClick={flushAll}>thử lưu lại</button>.
        </Alert>
      )}

      {confirming && (
        <div className="confirm-box">
          <p><strong>Nộp bài?</strong> {unanswered ? `Bạn còn ${unanswered} câu chưa trả lời.` : 'Bạn đã trả lời tất cả các câu.'} Sau khi nộp sẽ không sửa được.</p>
          <div className="row">
            <Button loading={submitting} onClick={submit}>Nộp bài</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Làm tiếp</Button>
          </div>
        </div>
      )}

      <div className="attempt-body">
        <nav className="q-nav" aria-label="Danh sách câu hỏi">
          {att.sections.map((s, si) => (
            <div key={s.id}>
              <small className="muted">Phần {si + 1} · {skillName(s.skill)}</small>
              <div className="q-grid">
                {flat.map((x, i) => (x.sectionIndex !== si ? null : (
                  <button type="button" key={x.id} onClick={() => setCurrent(i)}
                    className={`q-cell ${i === current ? 'current' : ''} ${isAnswered(x.type, answers[x.id]) ? 'done' : ''} ${flagged.has(x.id) ? 'flag' : ''}`}
                    aria-label={`Câu ${i + 1}`}>
                    {i + 1}
                  </button>
                )))}
              </div>
            </div>
          ))}
          <small className="muted legend"><span className="q-cell done mini" /> đã trả lời <span className="q-cell flag mini" /> đánh dấu</small>
        </nav>

        <main className="q-main">
          {(current === 0 || flat[current - 1].sectionIndex !== q.sectionIndex) && (q.section.instructions || q.section.title) && (
            <div className="section-intro">
              <strong>Phần {q.sectionIndex + 1}: {q.section.title || skillName(q.section.skill)}</strong>
              {q.section.instructions && <p className="prewrap">{q.section.instructions}</p>}
            </div>
          )}
          <div className="row-between">
            <h2>Câu {current + 1}</h2>
            <div className="row">
              <span className="muted small">{q.points} điểm</span>
              <Button variant="ghost" onClick={() => toggleFlag(q.id)}>{flagged.has(q.id) ? '★ Bỏ đánh dấu' : '☆ Đánh dấu xem lại'}</Button>
            </div>
          </div>
          <GroupContext section={q.section} groupId={q.groupId} />
          <AnswerInput qid={q.id} type={q.type} content={q.content} value={answers[q.id]}
            onChange={(v) => change(q.id, v)} disabled={submitting}
            onFile={attachFile ? (file) => attachFile(q.id, file) : undefined}
            onRemoveFile={removeFile ? (f) => removeFile(q.id, f) : undefined} />
          <div className="row-between top-gap">
            <Button variant="ghost" disabled={current === 0} onClick={() => setCurrent(current - 1)}>‹ Câu trước</Button>
            {current < flat.length - 1
              ? <Button variant="ghost" onClick={() => setCurrent(current + 1)}>Câu sau ›</Button>
              : <Button onClick={() => setConfirming(true)}>Nộp bài</Button>}
          </div>
        </main>
      </div>
    </div>
  );
}
