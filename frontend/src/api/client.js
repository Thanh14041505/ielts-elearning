/**
 * API client dùng chung cho TOÀN BỘ frontend (quy ước FE/BE mục 8 trong README gốc).
 * Không gọi fetch trực tiếp trong component; luôn đi qua `api.get/post/...` ở đây.
 *
 * - Access token chỉ giữ trong bộ nhớ (không lưu localStorage để giảm rủi ro XSS).
 * - Refresh token nằm trong cookie HttpOnly do backend đặt -> mọi request gửi `credentials: 'include'`.
 * - Gặp 401: gọi POST /auth/refresh MỘT lần (dùng chung nếu nhiều request cùng lúc) rồi thử lại.
 *   Refresh cũng 401 -> báo hết phiên để AuthContext đưa về trang đăng nhập.
 */

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');

let accessToken = null;
let refreshPromise = null;
let onSessionExpired = () => {};

export function setAccessToken(token) {
  accessToken = token || null;
}

export function setSessionExpiredHandler(fn) {
  onSessionExpired = fn;
}

/** Lỗi API theo envelope `{ error: { code, message, details }, requestId }` của backend. */
export class ApiError extends Error {
  constructor({ status, code, message, details, requestId }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.requestId = requestId;
  }

  /** Lỗi validate (422) theo từng field: `{ email: '...', password: '...' }`. */
  get fieldErrors() {
    return Object.fromEntries(this.details.filter((d) => d.field).map((d) => [d.field, d.message]));
  }
}

// Thông báo thân thiện (tiếng Việt) theo mã lỗi của backend; mã lạ thì dùng message server trả về.
const FRIENDLY = {
  VALIDATION_ERROR: 'Vui lòng kiểm tra lại các trường đã nhập.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  NOT_FOUND: 'Không tìm thấy dữ liệu.',
  ACCOUNT_LOCKED: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.',
  RATE_LIMITED: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.',
  ALREADY_ENROLLED: 'Học viên đã được ghi danh vào lớp này.',
  CLASS_FULL: 'Lớp đã đủ sĩ số.',
  CLASS_CAPACITY_TOO_LOW: 'Sĩ số mới nhỏ hơn số học viên đang học.',
  INTERNAL_ERROR: 'Máy chủ gặp lỗi, vui lòng thử lại sau.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Kiểm tra backend đã chạy chưa.',
};

export function friendlyMessage(err) {
  if (!err) return '';
  if (err instanceof ApiError) {
    if (err.code === 'CONFLICT') return err.message || 'Dữ liệu bị trùng.';
    return FRIENDLY[err.code] || err.message || 'Đã có lỗi xảy ra.';
  }
  return err.message || 'Đã có lỗi xảy ra.';
}

function buildUrl(path, query) {
  const url = new URL(BASE_URL + path);
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    });
  }
  return url.toString();
}

async function rawRequest(method, path, { body, query, auth = true } = {}) {
  const headers = { Accept: 'application/json' };
  // FormData (tải tệp lên): để trình duyệt tự đặt Content-Type kèm boundary, không stringify.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: FRIENDLY.NETWORK_ERROR });
  }

  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error || {};
    throw new ApiError({
      status: res.status,
      code: e.code || (res.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL_ERROR'),
      message: e.message || res.statusText,
      details: e.details,
      requestId: json?.requestId,
    });
  }
  return json;
}

/**
 * Tải một tệp nhị phân (Excel...) từ API có yêu cầu đăng nhập. Trình duyệt không gửi được header Authorization qua liên kết thường,
 * nên phải fetch có token rồi tạo Blob. Cùng cơ chế làm mới token khi gặp 401 như các request khác.
 * Lỗi (JSON theo envelope) được đổi thành ApiError như bình thường. Trả { blob, filename }.
 */
async function rawDownload(method, path, { query, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let res;
  try {
    res = await fetch(buildUrl(path, query), { method, headers, credentials: 'include', body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: FRIENDLY.NETWORK_ERROR });
  }
  if (!res.ok) {
    const json = await res.json().catch(() => null);
    const e = json?.error || {};
    throw new ApiError({ status: res.status, code: e.code || (res.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL_ERROR'), message: e.message || res.statusText, details: e.details, requestId: json?.requestId });
  }
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') || '');
  return { blob: await res.blob(), filename: m ? decodeURIComponent(m[1]) : null };
}

/** Làm mới access token; nhiều lời gọi đồng thời dùng chung một request (tránh dùng lại refresh token cũ). */
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = rawRequest('POST', '/auth/refresh', { auth: false })
      .then((json) => {
        setAccessToken(json.data.accessToken);
        return json.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function request(method, path, options = {}) {
  try {
    return await rawRequest(method, path, options);
  } catch (err) {
    const canRetry = err instanceof ApiError && err.status === 401 && options.auth !== false && !path.startsWith('/auth/');
    if (!canRetry) throw err;
    try {
      await refreshSession();
    } catch (refreshErr) {
      setAccessToken(null);
      onSessionExpired();
      throw refreshErr instanceof ApiError ? err : refreshErr;
    }
    return rawRequest(method, path, options);
  }
}

async function download(method, path, options = {}) {
  try {
    return await rawDownload(method, path, options);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401 && !path.startsWith('/auth/'))) throw err;
    try {
      await refreshSession();
    } catch (refreshErr) {
      setAccessToken(null);
      onSessionExpired();
      throw refreshErr instanceof ApiError ? err : refreshErr;
    }
    return rawDownload(method, path, options);
  }
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body, opts) => request('POST', path, { body, ...opts }),
  put: (path, body) => request('PUT', path, { body }),
  patch: (path, body) => request('PATCH', path, { body }),
  del: (path) => request('DELETE', path),
  upload: (path, formData) => request('POST', path, { body: formData }),
  /** GET tệp nhị phân (có thể POST kèm body cho trường hợp đặc biệt) -> { blob, filename }. */
  download: (path, query) => download('GET', path, { query }),
  downloadPost: (path, body) => download('POST', path, { body }),
};
