'use strict';
/**
 * Smoke test end-to-end chạy trên SERVER ĐANG CHẠY (npm run dev ở terminal khác).
 * Đi qua luồng chính: Admin tạo dữ liệu -> Teacher soạn bài -> Student học -> các phép thử phân quyền.
 * Chạy lại nhiều lần được (mã/email có hậu tố ngẫu nhiên). Dữ liệu tạo ra vẫn nằm trong DB.
 *
 * Cách dùng:
 *   BASE_URL=http://localhost:4000/api/v1 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run smoke
 * (ADMIN_* đọc từ .env nếu có; tài khoản Admin tạo bằng `npm run seed:admin`.)
 */
require('dotenv').config();

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 4000}/api/v1`;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = `Smoke-${suffix}-Pass1`;

let passed = 0; let failed = 0;
async function call(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
function check(name, cond, extra = '') {
  if (cond) { passed += 1; console.log(`  ✔ ${name}`); } else { failed += 1; console.log(`  ✖ ${name} ${extra}`); }
}
const expect = (name, res, status) => check(name, res.status === status, `(mong đợi ${status}, nhận ${res.status}: ${JSON.stringify(res.body?.error ?? res.body)})`);

async function main() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error('Thiếu ADMIN_EMAIL / ADMIN_PASSWORD (xem .env.example).'); process.exit(2); }
  console.log(`Smoke test tại ${BASE}\n`);

  console.log('1. Health & đăng nhập');
  expect('health 200', await call('get', '/health'), 200);
  const adminLogin = await call('post', '/auth/login', null, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  expect('admin đăng nhập', adminLogin, 200);
  const admin = adminLogin.body?.data?.accessToken;
  if (!admin) { console.error('Không đăng nhập được Admin, dừng.'); process.exit(1); }

  console.log('\n2. Admin tạo người dùng, khóa học, lớp, phân công, ghi danh');
  const mkUser = (role, n) => call('post', '/users', admin, { email: `${role}${n}.${suffix}@smoke.test`, password: PASSWORD, fullName: `${role} ${n} ${suffix}`, roleCode: role });
  const teacher = (await mkUser('teacher', 1)).body.data;
  const s1 = (await mkUser('student', 1)).body.data;
  const s2 = (await mkUser('student', 2)).body.data;
  check('tạo teacher + 2 student', teacher && s1 && s2);
  const course = (await call('post', '/courses', admin, { code: `smoke-${suffix}`, title: `Smoke course ${suffix}`, status: 'published' })).body.data;
  const class1 = (await call('post', '/classes', admin, { courseId: course.id, code: `smoke-a-${suffix}`, name: 'Lớp A', capacity: 1, status: 'active', startDate: '2026-09-01', endDate: '2026-12-31' })).body.data;
  const class2 = (await call('post', '/classes', admin, { courseId: course.id, code: `smoke-b-${suffix}`, name: 'Lớp B', status: 'active' })).body.data;
  check('tạo khóa học + 2 lớp (code chuẩn hóa IN HOA)', course?.code === `SMOKE-${suffix.toUpperCase()}` && class1 && class2);
  expect('phân công teacher vào lớp A', await call('post', `/classes/${class1.id}/teachers`, admin, { teacherId: teacher.id }), 201);
  expect('ghi danh student 1 vào lớp A', await call('post', `/classes/${class1.id}/enrollments`, admin, { studentId: s1.id }), 201);
  const full = await call('post', `/classes/${class1.id}/enrollments`, admin, { studentId: s2.id });
  check('lớp đầy (capacity 1) => 409 CLASS_FULL', full.status === 409 && full.body.error.code === 'CLASS_FULL');

  console.log('\n3. Teacher soạn bài học');
  const teacherToken = (await call('post', '/auth/login', null, { email: teacher.email, password: PASSWORD })).body.data.accessToken;
  const l1 = (await call('post', `/courses/${course.id}/lessons`, teacherToken, { title: 'Bài 1: Listening basics', content: 'Nội dung 1', status: 'published' })).body.data;
  const l2 = (await call('post', `/courses/${course.id}/lessons`, teacherToken, { title: 'Bài 2: Reading skills', content: 'Nội dung 2', status: 'published' })).body.data;
  await call('post', `/courses/${course.id}/lessons`, teacherToken, { title: 'Bài nháp (học viên không thấy)' });
  check('tạo 2 bài published + 1 bài nháp', l1 && l2);
  expect('thêm tài nguyên link', await call('post', `/lessons/${l1.id}/resources`, teacherToken, { type: 'video', title: 'Video', externalUrl: 'https://youtu.be/dQw4w9WgXcQ' }), 201);
  expect('từ chối URL javascript:', await call('post', `/lessons/${l1.id}/resources`, teacherToken, { type: 'link', title: 'x', externalUrl: 'javascript:alert(1)' }), 422);

  console.log('\n4. Student học và theo dõi tiến độ');
  const st = (await call('post', '/auth/login', null, { email: s1.email, password: PASSWORD })).body.data.accessToken;
  const lessons = await call('get', `/courses/${course.id}/lessons`, st);
  check('học viên chỉ thấy 2 bài đã publish (không thấy nháp)', lessons.body?.data?.length === 2);
  expect('đọc chi tiết bài 1', await call('get', `/lessons/${l1.id}`, st), 200);
  expect('đánh dấu đang học', await call('put', `/lessons/${l1.id}/progress`, st, { status: 'in_progress', lastPositionSeconds: 42 }), 200);
  expect('đánh dấu hoàn thành', await call('put', `/lessons/${l1.id}/progress`, st, { status: 'completed' }), 200);
  const mine = await call('get', '/me/progress', st);
  check('/me/progress = 1/2 bài (50%)', mine.body?.data?.[0]?.completedLessons === 1 && mine.body.data[0].percent === 50);
  const cls = await call('get', `/classes/${class1.id}/progress`, teacherToken);
  check('giáo viên thấy tiến độ cả lớp', cls.body?.data?.studentCount === 1 && cls.body.data.averagePercent === 50);

  console.log('\n5. Phép thử phân quyền (phải bị chặn)');
  expect('Student gọi GET /users (API Admin) => 403', await call('get', '/users', st), 403);
  expect('Student tự tạo khóa học => 403', await call('post', '/courses', st, { code: 'hack', title: 'x' }), 403);
  expect('Student xem lớp B (không ghi danh) => 403', await call('get', `/classes/${class2.id}`, st), 403);
  expect('Student xem danh sách học viên lớp => 403', await call('get', `/classes/${class1.id}/enrollments`, st), 403);
  expect('Teacher xem lớp B (chưa được phân công) => 403', await call('get', `/classes/${class2.id}`, teacherToken), 403);
  expect('Teacher xem tiến độ lớp B => 403', await call('get', `/classes/${class2.id}/progress`, teacherToken), 403);
  expect('Teacher ghi danh học viên => 403', await call('post', `/classes/${class1.id}/enrollments`, teacherToken, { studentId: s2.id }), 403);
  expect('Student 2 (chưa ghi danh) xem bài học => 403', await call('get', `/lessons/${l1.id}`, (await call('post', '/auth/login', null, { email: s2.email, password: PASSWORD })).body.data.accessToken), 403);
  expect('Đăng ký công khai kèm roleCode=admin => 422', await call('post', '/auth/register', null, { email: `evil.${suffix}@smoke.test`, password: PASSWORD, fullName: 'Evil', roleCode: 'admin' }), 422);
  expect('Không có token => 401', await call('get', '/courses'), 401);

  console.log(`\nKết quả: ${passed} đạt, ${failed} lỗi.`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('Smoke test lỗi:', e.message); process.exit(1); });
