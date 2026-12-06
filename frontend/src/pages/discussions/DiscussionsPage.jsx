import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { classesApi, discussionsApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, Pagination, Spinner } from '../../components/ui';
import { ThreadBadges, AuthorName } from './discussionParts';

/** Hỏi đáp: danh sách chủ đề trong các lớp của tôi (lọc theo lớp qua ?classId=). PRD COMM-01. */
export default function DiscussionsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const classId = params.get('classId') || '';
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [composing, setComposing] = useState(params.get('new') === '1');

  const classes = useAsync(() => classesApi.list({ pageSize: 100 }), []);
  const list = useAsync(() => discussionsApi.list({ classId: classId || undefined, status: status || undefined, q: search || undefined, mine: mine || undefined, page }),
    [classId, status, search, mine, page]);

  const canPost = user.role !== 'manager';
  const isMod = user.role === 'admin' || user.role === 'teacher';
  const setClass = (v) => { setPage(1); const next = new URLSearchParams(params); if (v) next.set('classId', v); else next.delete('classId'); next.delete('new'); setParams(next, { replace: true }); };

  return (
    <>
      <PageHeader title="Hỏi đáp"
        subtitle={user.role === 'student' ? 'Đặt câu hỏi cho giáo viên và bạn cùng lớp' : 'Câu hỏi của học viên trong các lớp'}
        actions={canPost && !composing && <Button onClick={() => setComposing(true)}>+ Đặt câu hỏi</Button>} />

      {composing && <NewThreadForm classes={classes.data?.data || []} defaultClassId={classId} onCancel={() => setComposing(false)} />}

      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q); }}>
        <input type="search" placeholder="Tìm theo tiêu đề hoặc nội dung…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm kiếm" />
        <select aria-label="Lớp" value={classId} onChange={(e) => setClass(e.target.value)}>
          <option value="">{['admin', 'manager'].includes(user.role) ? 'Tất cả lớp' : 'Tất cả lớp của tôi'}</option>
          {classes.data?.data.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
        </select>
        <select aria-label="Trạng thái" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">Đang hiển thị</option>
          <option value="open">Đang mở</option>
          <option value="closed">Đã đóng</option>
          {(isMod || user.role === 'manager') && <option value="hidden">Đã ẩn</option>}
        </select>
        {canPost && <label className="row small"><input type="checkbox" checked={mine} onChange={(e) => { setPage(1); setMine(e.target.checked); }} /> Của tôi</label>}
        <Button variant="ghost" type="submit">Tìm</Button>
      </form>

      <Alert error={list.error} />
      {list.loading ? <Spinner /> : (
        <Card>
          {!list.data?.data.length ? (
            <EmptyState>{search || status || mine ? 'Không có chủ đề phù hợp.' : 'Chưa có câu hỏi nào. Hãy là người đầu tiên đặt câu hỏi!'}</EmptyState>
          ) : (
            <ul className="thread-list">
              {list.data.data.map((t) => (
                <li key={t.id}>
                  <div className="thread-main">
                    <Link to={`/discussions/${t.id}`} className="thread-title">{t.title}</Link>
                    <ThreadBadges t={t} />
                  </div>
                  <div className="muted small">
                    <AuthorName a={t.author} /> · {t.classCode} {t.className} · hỏi {formatDate(t.createdAt)}
                  </div>
                  <div className="thread-meta small">
                    <strong>{t.replyCount}</strong> trả lời<br /><span className="muted">{formatDate(t.lastActivityAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Pagination pagination={list.data?.pagination} onPage={setPage} />
        </Card>
      )}
    </>
  );
}

function NewThreadForm({ classes, defaultClassId, onCancel }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ classId: defaultClassId || (classes.length === 1 ? String(classes[0].id) : ''), title: '', body: '' });
  const [error, setError] = useState(null);
  const [classError, setClassError] = useState('');
  const [busy, setBusy] = useState(false);
  const fe = error?.fieldErrors || {};
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setError(null); if (k === 'classId') setClassError(''); };

  // Danh sách lớp tải xong sau khi form mở -> tự chọn khi chỉ có 1 lớp
  const classId = form.classId || (classes.length === 1 ? String(classes[0].id) : '');

  const submit = async (e) => {
    e.preventDefault();
    if (!classId) { setClassError('Hãy chọn lớp'); return; }
    setBusy(true);
    try {
      const t = await discussionsApi.create(classId, { title: form.title, body: form.body });
      navigate(`/discussions/${t.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Card title="Đặt câu hỏi mới">
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Lớp" error={classError}>
          <select value={classId} onChange={set('classId')}>
            <option value="">— Chọn lớp —</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
          </select>
        </Field>
        <Field label="Tiêu đề" error={fe.title} hint="Tóm tắt câu hỏi trong một câu, ví dụ: “Khi nào dùng present perfect thay vì past simple?”">
          <input value={form.title} onChange={set('title')} maxLength={200} />
        </Field>
        <Field label="Nội dung" error={fe.body}>
          <textarea rows={6} value={form.body} onChange={set('body')} maxLength={5000} placeholder="Mô tả chi tiết: bài nào, câu nào, bạn đã thử gì…" />
        </Field>
        <Alert error={error} />
        <div className="row">
          <Button type="submit" loading={busy}>Đăng câu hỏi</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>Hủy</Button>
        </div>
      </form>
    </Card>
  );
}
