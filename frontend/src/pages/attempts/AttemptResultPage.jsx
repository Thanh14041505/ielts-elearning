import { Link, useParams } from 'react-router-dom';
import { attemptsApi } from '../../api/services';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Card, PageHeader, ProgressBar, Spinner } from '../../components/ui';
import { skillName, typeName } from '../questions/questionTypes';
import { SubmissionFiles } from './SubmissionFiles';

const STATUS_TEXT = { submitted: 'Đã nộp', auto_submitted: 'Tự nộp khi hết giờ', graded: 'Đã chấm', in_progress: 'Đang làm' };
const WAIT_TEXT = {
  after_grading: 'Kết quả sẽ hiện khi giáo viên chấm xong phần tự luận.',
  after_close: 'Kết quả sẽ hiện sau khi đề đóng.',
  manual: 'Kết quả sẽ hiện khi giáo viên công bố.',
};

const fmtDuration = (s) => (s == null ? '—' : `${Math.floor(s / 60)} phút ${s % 60} giây`);

export default function AttemptResultPage() {
  const { attemptId } = useParams();
  const r = useAsync(() => attemptsApi.result(attemptId), [attemptId]);

  if (r.loading) return <Spinner />;
  if (r.error) return <Alert error={r.error} />;
  const d = r.data;
  const pendingManual = d.released && d.totalScore == null;
  // Đánh số câu liên tục qua các phần, khớp với màn làm bài.
  const startIndex = [];
  (d.sections || []).reduce((n, s) => { startIndex.push(n); return n + s.questions.length; }, 0);

  return (
    <>
      <PageHeader title={`Kết quả: ${d.title}`} subtitle={<><Link to="/my-results">← Lịch sử kết quả</Link> · Lượt {d.attemptNo} · {STATUS_TEXT[d.status]}</>} />
      <Card>
        <dl className="info">
          <dt>Bắt đầu</dt><dd>{formatDate(d.startedAt)}</dd>
          <dt>Nộp lúc</dt><dd>{formatDate(d.submittedAt)}</dd>
          <dt>Thời gian làm</dt><dd>{fmtDuration(d.timeSpentSeconds)}</dd>
        </dl>
      </Card>

      {!d.released ? (
        <Card><p><strong>Bài của bạn đã được nộp.</strong> {WAIT_TEXT[d.releasePolicy] || ''}</p></Card>
      ) : (
        <>
          <Card title="Điểm">
            {pendingManual ? (
              <p>
                Phần tự chấm: <strong>{d.objectiveScore}</strong> điểm. Phần Writing/Speaking đang chờ giáo viên chấm,
                điểm tổng sẽ cập nhật sau.
              </p>
            ) : (
              <div className="score">
                <span className="score-big">{d.totalScore}</span><span className="muted"> / {d.maxScore} điểm</span>
                <ProgressBar percent={d.maxScore ? Math.round((d.totalScore / d.maxScore) * 100) : 0} />
                <small className="muted">Điểm thô = tổng điểm các câu (máy chấm + giáo viên chấm) — chưa quy đổi band IELTS (PRD GRADE-06).</small>
              </div>
            )}
            {d.overallFeedback && <p className="prewrap"><strong>Nhận xét chung:</strong> {d.overallFeedback}</p>}
          </Card>

          {d.sections.map((s, si) => (
            <Card key={s.id} title={`Phần ${si + 1}: ${s.title || skillName(s.skill)}`}>
              {s.questions.map((q, qi) => (
                <div key={q.id} className={`review ${q.isCorrect === true ? 'ok' : q.isCorrect === false ? 'bad' : 'wait'}`}>
                  <div className="row-between">
                    <strong>Câu {startIndex[si] + qi + 1} <span className="muted small">· {typeName(q.type)}</span></strong>
                    <span>
                      {q.finalScore == null ? <span className="badge badge-planned">Chờ chấm</span> : <strong>{q.finalScore}/{q.points}</strong>}
                    </span>
                  </div>
                  <AnswerReview q={q} />
                  {q.feedback && <p className="prewrap small"><strong>Nhận xét:</strong> {q.feedback}</p>}
                  {q.feedbackFiles?.length > 0 && <div className="small"><strong>Tệp nhận xét của giáo viên:</strong><SubmissionFiles files={q.feedbackFiles} /></div>}
                  {q.explanation && <p className="prewrap small muted"><strong>Giải thích:</strong> {q.explanation}</p>}
                </div>
              ))}
            </Card>
          ))}
        </>
      )}
    </>
  );
}

/** Câu trả lời của học viên đặt cạnh đáp án đúng. */
function AnswerReview({ q }) {
  const c = q.content || {};
  const a = q.answer || {};
  const k = q.answerKey || {};
  const none = <em className="muted">(bỏ trống)</em>;
  switch (q.type) {
    case 'multiple_choice':
    case 'true_false_not_given': {
      const label = (val) => {
        if (!val) return null;
        const o = c.options?.find((x) => x.value === val);
        return q.type === 'multiple_choice' ? `${val}. ${o?.text ?? ''}` : val;
      };
      return (
        <div className="small">
          <p className="prewrap">{c.prompt}</p>
          <div>Bạn chọn: {label(a.value) || none}</div>
          {q.isCorrect === false && <div className="right-answer">Đáp án đúng: {label(k.answer)}</div>}
        </div>
      );
    }
    case 'fill_blank':
    case 'short_answer':
      return (
        <div className="small">
          <p className="prewrap">{c.prompt}</p>
          <div>Bạn {q.type === 'fill_blank' ? 'điền' : 'trả lời'}: {a.text || none}</div>
          {q.isCorrect === false && <div className="right-answer">Chấp nhận: {(k.acceptedAnswers || []).join(' / ')}</div>}
        </div>
      );
    case 'multiple_select': {
      const picked = a.values || [];
      const right = k.answers || [];
      const label = (val) => `${val}. ${c.options?.find((x) => x.value === val)?.text ?? ''}`;
      return (
        <div className="small">
          <p className="prewrap">{c.prompt}</p>
          <div>Bạn chọn: {picked.length ? picked.map(label).join(' · ') : none}</div>
          {q.isCorrect !== true && <div className="right-answer">Đáp án đúng: {right.map(label).join(' · ')}</div>}
        </div>
      );
    }
    case 'matching':
      return (
        <div className="small">
          <p>{c.prompt}</p>
          {c.items?.map((it) => (
            <div key={it.id}>{it.id}. {it.text} → {a.pairs?.[it.id] || none}
              {a.pairs?.[it.id] !== k.pairs?.[it.id] && <span className="right-answer"> · đúng: {k.pairs?.[it.id]}</span>}
            </div>
          ))}
        </div>
      );
    case 'essay':
      return (
        <div className="small">
          <p className="prewrap">{c.prompt}</p>
          <div className="essay-box prewrap">{a.text || none}</div>
        </div>
      );
    case 'file_submission':
      return (
        <div className="small">
          <p className="prewrap">{c.prompt}</p>
          <div>Tệp đã nộp: {a.files?.[0]?.name || none}</div>
        </div>
      );
    default:
      return null;
  }
}
