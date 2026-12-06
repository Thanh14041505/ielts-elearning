import { ROLE_LABELS } from '../../auth/roles';

/** Tên người viết + nhãn vai trò (giáo viên/Admin nổi bật để học viên dễ nhận ra câu trả lời chính thức). */
export function AuthorName({ a }) {
  const staff = a.role === 'teacher' || a.role === 'admin';
  return (
    <span className="author">
      <strong>{a.fullName}</strong>
      {a.role !== 'student' && <span className={`role-tag${staff ? ' staff' : ''}`}>{ROLE_LABELS[a.role]}</span>}
    </span>
  );
}

export function ThreadBadges({ t }) {
  return (
    <span className="row">
      {t.status === 'closed' && <span className="badge">Đã đóng</span>}
      {t.status === 'hidden' && <span className="badge badge-locked">Đã ẩn</span>}
      {t.status !== 'hidden' && (t.teacherReplied
        ? <span className="badge badge-completed">Giáo viên đã trả lời</span>
        : t.replyCount === 0 && <span className="badge badge-planned">Chưa có trả lời</span>)}
    </span>
  );
}
