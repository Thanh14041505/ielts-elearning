import { Link } from 'react-router-dom';
import { Card, PageHeader } from '../components/ui';

export function NotFoundPage() {
  return (
    <div className="center-screen">
      <h1>404</h1>
      <p>Không tìm thấy trang.</p>
      <Link to="/">Về trang chủ</Link>
    </div>
  );
}

export function ForbiddenPage() {
  return (
    <div className="center-screen">
      <h1>403</h1>
      <p>Bạn không có quyền truy cập trang này.</p>
      <Link to="/">Về trang chủ</Link>
    </div>
  );
}

/** TODO/placeholder: module backend chưa có API (xem docs/API_CONTRACT.md mục 0). */
export function PlaceholderPage({ title, note }) {
  return (
    <>
      <PageHeader title={title} subtitle="Đang chờ API backend" />
      <Card>
        <p>Trang này là <strong>placeholder</strong>. {note}</p>
        <p className="muted">Khi backend có endpoint, thêm hàm gọi trong <code>src/api/services.js</code> rồi dựng giao diện ở đây.</p>
      </Card>
    </>
  );
}
