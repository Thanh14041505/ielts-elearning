import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { assessmentsApi, classesApi, discussionsApi, meApi, usersApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../components/useAsync';
import { formatDate } from '../../components/format';
import { Alert, Button, Card, EmptyState, Field, PageHeader, ProgressBar, Spinner, StatusBadge } from '../../components/ui';
import { ClassForm } from './ClassesPage';
import { ASSESSMENT_TYPES } from '../assessments/assessmentOptions';

export default function ClassDetailPage() {
  const { classId } = useParams();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const cls = useAsync(() => classesApi.get(classId), [classId]);

  if (cls.loading) return <Spinner />;
  if (cls.error) return <Alert error={cls.error} />;
  const c = cls.data;
  const isAdmin = user.role === 'admin';

  return (
    <>
      <PageHeader title={c.name}
        subtitle={<><code>{c.code}</code> · <Link to={`/courses/${c.courseId}`}>{c.courseTitle}</Link> · <StatusBadge status={c.status} /></>}
        actions={user.role !== 'student' && (
          <div className="row">
            <Link className="btn btn-ghost" to={`/classes/${classId}/analytics`}>Thống kê lớp</Link>
            {isAdmin && <Button variant="ghost" onClick={() => setEditing((v) => !v)}>{editing ? 'Đóng' : 'Sửa lớp'}</Button>}
          </div>
        )} />
      {editing && <ClassForm cls={c} onSaved={() => { setEditing(false); cls.reload(); }} />}

      <Card>
        <dl className="info">
          <dt>Thời gian</dt><dd>{formatDate(c.startDate)} – {formatDate(c.endDate)}</dd>
          <dt>Lịch học</dt><dd>{c.scheduleText || '—'}</dd>
          {c.activeStudentCount !== undefined && <><dt>Sĩ số</dt><dd>{c.activeStudentCount}{c.capacity ? `/${c.capacity}` : ''}</dd></>}
          <dt>Giáo viên</dt><dd>{c.teachers?.length ? c.teachers.map((t) => t.fullName).join(', ') : '—'}</dd>
        </dl>
        {c.description && <p className="prewrap">{c.description}</p>}
      </Card>

      {user.role === 'student' ? (
        <>
          <StudentLessons classId={Number(classId)} />
          <ClassDiscussionsCard classId={classId} canPost />
        </>
      ) : (
        <>
          {isAdmin && <TeachersCard cls={c} onChange={cls.reload} />}
          <EnrollmentsCard classId={classId} canEdit={isAdmin} onChange={cls.reload} />
          <ClassAssessmentsCard classId={classId} canCreate={isAdmin || user.role === 'teacher'} />
          <ClassProgressCard classId={classId} />
          <ClassDiscussionsCard classId={classId} canPost={user.role !== 'manager'} />
        </>
      )}
    </>
  );
}

function StudentLessons({ classId }) {
  const p = useAsync(() => meApi.classProgress(classId), [classId]);
  if (p.loading) return <Spinner />;
  if (p.error) return <Alert error={p.error} />;
  return (
    <Card title="Bài học trong lớp" actions={<span className="muted">{p.data.completedLessons}/{p.data.totalLessons} bài · {p.data.percent}%</span>}>
      <ProgressBar percent={p.data.percent} />
      {!p.data.lessons.length ? <EmptyState>Chưa có bài học được xuất bản.</EmptyState> : (
        <ol className="list">
          {p.data.lessons.map((l) => (
            <li key={l.lessonId}>
              <Link to={`/lessons/${l.lessonId}?classId=${classId}`}>{l.title}</Link>
              <StatusBadge status={l.status} />
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function TeachersCard({ cls, onChange }) {
  const teachers = useAsync(() => usersApi.list({ roleCode: 'teacher', status: 'active', pageSize: 100 }), []);
  const [teacherId, setTeacherId] = useState('');
  const [error, setError] = useState(null);
  const assigned = new Set((cls.teachers || []).map((t) => t.id));

  const run = async (fn) => {
    setError(null);
    try {
      await fn();
      setTeacherId('');
      onChange();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Card title="Phân công giáo viên">
      <Alert error={error || teachers.error} />
      <ul className="list">
        {(cls.teachers || []).map((t) => (
          <li key={t.id}>{t.fullName}
            <Button variant="ghost" onClick={() => run(() => classesApi.removeTeacher(cls.id, t.id))}>Gỡ</Button>
          </li>
        ))}
      </ul>
      <div className="row">
        <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          <option value="">— Chọn giáo viên —</option>
          {teachers.data?.data.filter((t) => !assigned.has(t.id)).map((t) => (
            <option key={t.id} value={t.id}>{t.fullName} ({t.email})</option>
          ))}
        </select>
        <Button disabled={!teacherId} onClick={() => run(() => classesApi.assignTeacher(cls.id, Number(teacherId)))}>Phân công</Button>
      </div>
    </Card>
  );
}

function EnrollmentsCard({ classId, canEdit, onChange }) {
  const list = useAsync(() => classesApi.enrollments(classId, { pageSize: 100 }), [classId]);
  const [q, setQ] = useState('');
  const [error, setError] = useState(null);
  const search = useAsync(
    () => (canEdit && q.trim().length >= 2 ? usersApi.list({ roleCode: 'student', status: 'active', q, pageSize: 10 }) : Promise.resolve(null)),
    [q, canEdit],
  );

  // Chỉ gợi ý học viên chưa ở trạng thái active/completed trong lớp.
  const inClass = new Set((list.data?.data || []).filter((e) => e.status !== 'withdrawn').map((e) => e.student.id));

  const run = async (fn) => {
    setError(null);
    try {
      await fn();
      setQ('');
      list.reload();
      onChange();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Card title="Học viên">
      <Alert error={error || list.error} />
      {canEdit && (
        <div className="stack">
          <Field label="Ghi danh học viên" hint="Gõ tên, email hoặc tài khoản đăng nhập">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm học viên…" />
          </Field>
          {search.data?.data.filter((s) => !inClass.has(s.id)).map((s) => (
            <div key={s.id} className="row-between suggestion">
              <span>{s.fullName} <span className="muted">{s.hasContactEmail === false ? s.username : s.email}</span></span>
              <Button variant="ghost" onClick={() => run(() => classesApi.enroll(classId, s.id))}>Ghi danh</Button>
            </div>
          ))}
        </div>
      )}
      {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState>Chưa có học viên.</EmptyState> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Học viên</th><th>Email / tài khoản</th><th>Ngày ghi danh</th><th>Trạng thái</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {list.data.data.map((e) => (
                <tr key={e.id}>
                  <td>{e.student.fullName}</td>
                  <td>{e.student.hasContactEmail === false ? e.student.username : e.student.email}</td>
                  <td>{formatDate(e.enrolledAt)}</td>
                  <td><StatusBadge status={e.status} /></td>
                  {canEdit && (
                    <td className="right">
                      {e.status === 'active' && (
                        <>
                          <Button variant="ghost" onClick={() => run(() => classesApi.setEnrollmentStatus(classId, e.id, 'completed'))}>Hoàn thành</Button>
                          <Button variant="ghost" onClick={() => run(() => classesApi.setEnrollmentStatus(classId, e.id, 'withdrawn'))}>Rút</Button>
                        </>
                      )}
                      {e.status === 'withdrawn' && (
                        <Button variant="ghost" onClick={() => run(() => classesApi.enroll(classId, e.student.id))}>Ghi danh lại</Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ClassProgressCard({ classId }) {
  const p = useAsync(() => classesApi.progress(classId), [classId]);
  return (
    <Card title="Mức độ tham gia học của lớp" actions={p.data && <span className="muted">Trung bình {p.data.averagePercent}%</span>}>
      <Alert error={p.error} />
      {p.loading ? <Spinner /> : !p.data?.students.length ? <EmptyState>Chưa có học viên có ghi danh còn hiệu lực.</EmptyState> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Học viên</th><th>Bài hoàn thành</th><th style={{ width: '30%' }}>Tiến độ</th><th>Trạng thái</th><th>Tiến độ ghi nhận gần nhất (giờ VN)</th></tr></thead>
            <tbody>
              {p.data.students.map((s) => (
                <tr key={s.enrollmentId}>
                  <td>{s.student.fullName}<small className="muted block">{s.student.username}</small></td>
                  <td>{s.completedLessons}/{s.totalLessons}</td>
                  <td><ProgressBar percent={s.percent} /> <small>{s.percent}%</small></td>
                  <td>{participationStatus(s)}</td>
                  <td>{formatDate(s.lastActivityAt, 'Asia/Ho_Chi_Minh')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function participationStatus({ totalLessons, completedLessons, lastActivityAt }) {
  if (!totalLessons) return 'Chưa có bài học';
  if (completedLessons === totalLessons) return 'Hoàn thành';
  return lastActivityAt ? 'Đã có hoạt động' : 'Chưa ghi nhận hoạt động';
}

/** Đề thi / bài tập đã giao cho lớp. Nút "Giao đề" mở trang soạn đề với lớp này được chọn sẵn. */
function ClassAssessmentsCard({ classId, canCreate }) {
  const list = useAsync(() => assessmentsApi.list({ classId, pageSize: 100 }), [classId]);
  return (
    <Card title="Đề đã giao cho lớp này"
      actions={canCreate && <Link className="btn btn-primary" to={`/assessments/new?classId=${classId}`}>+ Giao đề cho lớp</Link>}>
      <Alert error={list.error} />
      {list.loading ? <Spinner /> : !list.data?.data.length ? (
        <EmptyState>Chưa có đề nào. Đề chỉ hiện với học viên sau khi <strong>Công bố</strong>.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tên đề</th><th>Loại</th><th>Câu hỏi</th><th>Mở – đóng</th><th>Trạng thái</th><th /></tr></thead>
            <tbody>
              {list.data.data.map((a) => (
                <tr key={a.id}>
                  <td><Link to={`/assessments/${a.id}`}>{a.title}</Link></td>
                  <td>{ASSESSMENT_TYPES[a.assessmentType]}</td>
                  <td>{a.questionCount} câu · {a.totalPoints} điểm</td>
                  <td className="small">{a.opensAt ? formatDate(a.opensAt) : '—'}<br />{a.closesAt ? formatDate(a.closesAt) : '—'}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="right">{a.status !== 'draft' && <Link to={`/assessments/${a.id}/results`}>Kết quả</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** 5 câu hỏi mới hoạt động gần nhất của lớp + lối vào trang Hỏi đáp. */
function ClassDiscussionsCard({ classId, canPost }) {
  const list = useAsync(() => discussionsApi.list({ classId, pageSize: 5 }), [classId]);
  const total = list.data?.pagination?.totalItems ?? 0;
  return (
    <Card title="Hỏi đáp của lớp"
      actions={(
        <div className="row">
          {canPost && <Link className="btn btn-primary" to={`/discussions?classId=${classId}&new=1`}>+ Đặt câu hỏi</Link>}
          {total > 0 && <Link to={`/discussions?classId=${classId}`}>Xem tất cả ({total})</Link>}
        </div>
      )}>
      <Alert error={list.error} />
      {list.loading ? <Spinner /> : !list.data?.data.length ? <EmptyState>Chưa có câu hỏi nào trong lớp.</EmptyState> : (
        <ul className="list">
          {list.data.data.map((t) => (
            <li key={t.id}>
              <Link to={`/discussions/${t.id}`}>{t.title}</Link>
              <span className="muted small">{t.author.fullName} · {t.replyCount} trả lời · {formatDate(t.lastActivityAt)}</span>
              {t.status === 'closed' && <span className="badge">Đã đóng</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
