/**
 * Tiện ích dùng chung cho các adapter "API thật" (thư mục src/api/real).
 *
 * VÌ SAO có lớp adapter: các page FE được viết theo hình dạng dữ liệu của bản mock (src/api/mock) trong lúc backend
 * chưa xong. Backend thật sau đó chọn đường dẫn/tên field hơi khác (xem docs/FE_HANDOFF_ATTEMPT.md mục 17).
 * Thay vì sửa rải rác trong page, mỗi adapter ở đây GỌI API THẬT rồi ĐỔI hình dạng về đúng cái page đang đọc
 * (đúng quy ước dự án: chỉ sửa ở lớp api/, không sửa rải rác trong page).
 */
import { api, ApiError } from '../client';

/** Lấy `data` của envelope `{ data }`. */
export const unwrap = (p) => p.then((json) => json?.data ?? null);

/** Gọi hết các trang của một API danh sách (BE giới hạn pageSize ≤ 100). */
export async function allPages(path, query = {}) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const res = await api.get(path, { ...query, page, pageSize: 100 });
    out.push(...res.data);
    if (page >= (res.pagination?.totalPages || 1)) return out;
  }
}

/** Lỗi 422 theo định dạng backend, để page hiển thị lỗi theo field (ApiError.fieldErrors). */
export const invalid = (details, message = 'Please check the submitted fields.') => new ApiError({
  status: 422, code: 'VALIDATION_ERROR', message, details: details.map((d) => ({ in: 'body', ...d })),
});

/** Chức năng FE chưa nối được với backend: báo rõ ràng thay vì lưu sai âm thầm. */
export const notSupported = (message, field) => new ApiError({
  status: 422, code: 'VALIDATION_ERROR', message, details: [{ in: 'body', field: field || '', message }],
});

/** Bỏ các field null/''/undefined (nhiều schema `.strict()` của BE chỉ nhận "không gửi", không nhận null khi tạo mới). */
export const compact = (obj) => Object.fromEntries(
  Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && v !== ''),
);

export const MANUAL_TYPES = ['essay', 'file_submission'];
