/** Bộ component giao diện tối giản dùng chung. Thay bằng thư viện UI khác nếu nhóm muốn. */
import { friendlyMessage } from '../api/client';

export function Spinner({ full }) {
  return (
    <div className={full ? 'spinner-wrap full' : 'spinner-wrap'}>
      <div className="spinner" aria-label="Đang tải" />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Button({ variant = 'primary', loading, children, ...props }) {
  return (
    <button className={`btn btn-${variant}`} disabled={loading || props.disabled} {...props}>
      {loading ? 'Đang xử lý…' : children}
    </button>
  );
}

export function Field({ label, error, hint, children }) {
  return (
    <label className={`field ${error ? 'has-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Alert({ error, kind = 'error', children }) {
  const text = children || (error ? friendlyMessage(error) : null);
  if (!text) return null;
  return <div className={`alert alert-${kind}`}>{text}</div>;
}

export function Card({ title, actions, children }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ children = 'Chưa có dữ liệu.' }) {
  return <p className="empty">{children}</p>;
}

const STATUS_TEXT = {
  active: 'Hoạt động', locked: 'Đã khóa', archived: 'Lưu trữ',
  draft: 'Nháp', published: 'Đã xuất bản',
  planned: 'Sắp mở', completed: 'Hoàn thành', withdrawn: 'Đã rút',
  not_started: 'Chưa học', in_progress: 'Đang học',
};
export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_TEXT[status] || status}</span>;
}

export function Pagination({ pagination, onPage }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  const { page, totalPages, totalItems } = pagination;
  return (
    <div className="pagination">
      <span className="muted">{totalItems} mục</span>
      <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Trước</Button>
      <span>Trang {page}/{totalPages}</span>
      <Button variant="ghost" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Sau ›</Button>
    </div>
  );
}

export function ProgressBar({ percent = 0 }) {
  return (
    <div className="progress" title={`${percent}%`}>
      <div className="progress-fill" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}
