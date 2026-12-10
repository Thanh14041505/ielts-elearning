'use strict';
/**
 * Đọc và kiểm tra biến môi trường một lần khi khởi động.
 * Mục tiêu: lỗi cấu hình (thiếu secret, secret quá ngắn, cookie không secure ở production...)
 * phải làm server dừng ngay với thông báo rõ ràng, thay vì chạy sai rồi lỗi âm thầm.
 *
 * Lưu ý: file này KHÔNG tự gọi dotenv. server.js / scripts gọi dotenv trước rồi mới loadConfig(),
 * nhờ đó test có thể truyền object env riêng mà không bị lẫn với file .env thật.
 */
const { z } = require('zod');
const { KNOWN_EXTENSIONS } = require('../utils/fileTypes');

// Biến boolean trong .env là chuỗi 'true'/'false'; ép kiểu tường minh để tránh 'false' bị coi là truthy.
const boolString = (def) =>
  z.enum(['true', 'false']).default(def ? 'true' : 'false').transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),

  // Cho phép nhiều origin, ngăn cách bằng dấu phẩy.
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  TRUST_PROXY: boolString(false),
  ENABLE_API_DOCS: boolString(true),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('ielts_elearning'),
  DB_POOL_LIMIT: z.coerce.number().int().min(1).max(100).default(10),

  // Access token là JWT ký HS256. Refresh token là chuỗi ngẫu nhiên (opaque) lưu dạng hash trong DB,
  // nên KHÔNG cần JWT_REFRESH_SECRET.
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET phải dài tối thiểu 32 ký tự'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  COOKIE_SECURE: boolString(false),
  // SameSite của cookie refresh. Mặc định 'lax' (FE và BE cùng site: localhost, hoặc app.x.com + api.x.com).
  // FE và BE ở HAI DOMAIN KHÁC HẲN (ví dụ vercel.app + onrender.com) thì cookie lax không được gửi => phải đặt 'none' (kèm COOKIE_SECURE=true).
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),

  UPLOAD_DIR: z.string().min(1).default('./storage/uploads'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(2048).default(50),
  ALLOWED_FILE_TYPES: z.string().default('pdf,doc,docx,ppt,pptx,xls,xlsx,mp3,wav,mp4,webm'),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(60),
  // Ngưỡng thời gian URL truy cập tệp có chữ ký (dùng cho thẻ <audio>/<video> không gửi được header Authorization).
  FILE_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

  // Làm bài: độ trễ mạng cho phép khi nhận autosave/nộp sát deadline (giây). Sau mức này lượt bị chốt và từ chối thay đổi.
  ATTEMPT_AUTOSAVE_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(5),
});

function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new Error(`Cấu hình môi trường không hợp lệ:\n${lines.join('\n')}`);
  }
  const e = parsed.data;

  // Chỉ cho phép loại tệp mà hệ thống biết cách kiểm chứng nội dung; đuôi lạ (vd html, svg, exe) làm khởi động thất bại.
  const requested = e.ALLOWED_FILE_TYPES.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const unknown = requested.filter((x) => !KNOWN_EXTENSIONS.includes(x));
  if (unknown.length) {
    throw new Error(`ALLOWED_FILE_TYPES chứa loại chưa được hỗ trợ kiểm chứng nội dung: ${unknown.join(', ')}. Hỗ trợ: ${KNOWN_EXTENSIONS.join(', ')}`);
  }

  // Trình duyệt từ chối cookie SameSite=None không có Secure: báo lỗi sớm thay vì để đăng nhập hỏng âm thầm.
  if (e.COOKIE_SAMESITE === 'none' && !e.COOKIE_SECURE) throw new Error('COOKIE_SAMESITE=none yêu cầu COOKIE_SECURE=true (cần HTTPS)');

  // Ràng buộc riêng cho production: chặn các sai sót bảo mật phổ biến.
  if (e.NODE_ENV === 'production') {
    const problems = [];
    if (!e.COOKIE_SECURE) problems.push('COOKIE_SECURE phải là true ở production (cần HTTPS)');
    if (/replace|change.?me|example/i.test(e.JWT_ACCESS_SECRET)) {
      problems.push('JWT_ACCESS_SECRET vẫn là giá trị placeholder');
    }
    if (problems.length) throw new Error(`Cấu hình production không an toàn:\n  - ${problems.join('\n  - ')}`);
  }

  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    clientOrigins: e.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: e.TRUST_PROXY,
    enableApiDocs: e.ENABLE_API_DOCS,
    db: Object.freeze({
      host: e.DB_HOST, port: e.DB_PORT, user: e.DB_USER, password: e.DB_PASSWORD,
      database: e.DB_NAME, connectionLimit: e.DB_POOL_LIMIT,
    }),
    auth: Object.freeze({
      accessSecret: e.JWT_ACCESS_SECRET,
      accessTtlSeconds: e.ACCESS_TOKEN_TTL_SECONDS,
      refreshTtlDays: e.REFRESH_TOKEN_TTL_DAYS,
      cookieSecure: e.COOKIE_SECURE,
      cookieSameSite: e.COOKIE_SAMESITE,
      bcryptRounds: e.BCRYPT_ROUNDS,
      rateLimitMax: e.AUTH_RATE_LIMIT_MAX,
      rateLimitWindowMinutes: e.AUTH_RATE_LIMIT_WINDOW_MINUTES,
    }),
    upload: Object.freeze({
      dir: e.UPLOAD_DIR,
      maxSizeBytes: e.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
      allowedExtensions: requested,
      rateLimitMax: e.UPLOAD_RATE_LIMIT_MAX,
      urlTtlSeconds: e.FILE_URL_TTL_SECONDS,
    }),
    attempt: Object.freeze({ autosaveGraceSeconds: e.ATTEMPT_AUTOSAVE_GRACE_SECONDS }),
  });
}

module.exports = { loadConfig };
