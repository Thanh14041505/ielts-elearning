import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { discussionsApi } from '../../api/services';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Spinner } from '../../components/ui';
import { AuthorName, ThreadBadges } from './discussionParts';

/** Một chủ đề hỏi đáp: câu hỏi, các câu trả lời, ô trả lời; giáo viên/Admin đóng, ẩn nội dung. */
export default function DiscussionThreadPage() {
  const { threadId } = useParams();
  const [t, setT] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    setT(null);
    discussionsApi.get(threadId).then(setT).catch(setLoadError);
  }, [threadId]);

  if (loadError) return <><Alert error={loadError} /><Link to="/discussions">← Hỏi đáp</Link></>;
  if (!t) return <Spinner />;

  // Gọi API, cập nhật chủ đề bằng kết quả trả về (server trả lại cả chủ đề sau khi đổi).
  const act = async (key, fn) => {
    setBusy(key);
    setError(null);
    try {
      setT(await fn());
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  };
  const p = t.permissions;

  return (
    <>
      <PageHeader title={t.title}
        subtitle={<><Link to={`/discussions?classId=${t.classId}`}>← Hỏi đáp lớp {t.classCode} · {t.className}</Link></>}
        actions={(
          <div className="row">
            {p.close && (t.status === 'open'
              ? <Button variant="ghost" loading={busy === 'close'} onClick={() => act('close', () => discussionsApi.setStatus(t.id, 'closed'))}>Đóng chủ đề</Button>
              : t.status === 'closed' && <Button variant="ghost" loading={busy === 'close'} onClick={() => act('close', () => discussionsApi.setStatus(t.id, 'open'))}>Mở lại</Button>)}
            {p.moderate && (t.status === 'hidden'
              ? <Button variant="ghost" loading={busy === 'hide'} onClick={() => act('hide', () => discussionsApi.setStatus(t.id, 'open'))}>Hiện lại</Button>
              : <Button variant="ghost" loading={busy === 'hide'} onClick={() => act('hide', () => discussionsApi.setStatus(t.id, 'hidden'))}>Ẩn chủ đề</Button>)}
          </div>
        )} />

      {t.status === 'hidden' && <Alert kind="info">Chủ đề đang bị ẩn — học viên không thấy. Chỉ giáo viên, Admin và Cán bộ quản lý xem được.</Alert>}
      {t.status === 'closed' && <Alert kind="info">Chủ đề đã đóng, không nhận thêm câu trả lời.</Alert>}
      <Alert error={error} />

      <Card>
        <div className="post">
          <div className="row-between">
            <span><AuthorName a={t.author} /> <span className="muted small">· {formatDate(t.createdAt)}</span></span>
            <ThreadBadges t={t} />
          </div>
          <p className="prewrap">{t.body}</p>
        </div>
      </Card>

      <Card title={`${t.replyCount} câu trả lời`}>
        {!t.replies.length ? <EmptyState>Chưa có câu trả lời.</EmptyState> : (
          <div className="replies">
            {t.replies.map((r) => (
              <div key={r.id} className={`post reply${r.status === 'hidden' ? ' is-hidden' : ''}${['teacher', 'admin'].includes(r.author.role) ? ' from-staff' : ''}`}>
                <div className="row-between">
                  <span><AuthorName a={r.author} /> <span className="muted small">· {formatDate(r.createdAt)}</span>
                    {r.status === 'hidden' && <span className="badge badge-locked">Đã ẩn</span>}</span>
                  {p.moderate && (
                    <Button variant="ghost" loading={busy === `r${r.id}`}
                      onClick={() => act(`r${r.id}`, () => discussionsApi.setReplyStatus(t.id, r.id, r.status === 'hidden' ? 'visible' : 'hidden'))}>
                      {r.status === 'hidden' ? 'Hiện' : 'Ẩn'}
                    </Button>
                  )}
                </div>
                <p className="prewrap">{r.body}</p>
              </div>
            ))}
          </div>
        )}
        {p.reply && <ReplyForm threadId={t.id} onSaved={setT} />}
      </Card>
    </>
  );
}

function ReplyForm({ threadId, onSaved }) {
  const [body, setBody] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await discussionsApi.reply(threadId, { body }));
      setBody('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack reply-form" onSubmit={submit} noValidate>
      <Field label="Trả lời của bạn" error={error?.fieldErrors?.body}>
        <textarea rows={4} value={body} maxLength={5000} onChange={(e) => { setBody(e.target.value); setError(null); }} />
      </Field>
      <Alert error={error} />
      <div><Button type="submit" loading={busy}>Gửi trả lời</Button></div>
    </form>
  );
}
