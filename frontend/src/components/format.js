export function formatDate(value, timeZone) {
  if (!value) return '—';
  // Ngày dạng YYYY-MM-DD: hiển thị trực tiếp, tránh lệch múi giờ.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  return new Date(value).toLocaleString('vi-VN', { timeZone });
}
