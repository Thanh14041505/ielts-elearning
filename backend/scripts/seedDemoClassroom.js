'use strict';
/**
 * Dựng một LỚP HỌC DEMO hoàn chỉnh để chạy thử toàn bộ hệ thống (và để quay demo/bảo vệ đồ án):
 * giáo viên + 3 học viên, khóa học có bài học, một lớp, một đề thi đủ 4 kỹ năng đã publish, và một bài làm mẫu đã nộp
 * (để giáo viên thấy ngay bài Writing/Speaking trong hàng đợi chấm).
 *
 * Chạy trên SERVER ĐANG CHẠY qua HTTP (giống smoke-api.js) nên đi đúng hợp đồng API thật, không đụng thẳng vào DB:
 *   npm run seed:demo-questions        # (1) nạp ngân hàng câu demo Reading/Listening trước
 *   npm run seed:demo-classroom        # (2) script này
 * Biến môi trường: ADMIN_EMAIL, ADMIN_PASSWORD (bắt buộc), BASE_URL (mặc định http://localhost:PORT/api/v1),
 * DEMO_PASSWORD (mật khẩu cho tài khoản demo, >= 12 ký tự; bỏ trống thì sinh ngẫu nhiên và in ra MỘT lần).
 *
 * An toàn khi chạy lại: mọi thứ được tìm theo mã/email/tiêu đề trước khi tạo, nên không tạo trùng. Bài làm mẫu chỉ được tạo
 * khi đăng nhập được tài khoản học viên demo (tức vừa tạo mới trong lần chạy này hoặc DEMO_PASSWORD đúng).
 */
require('dotenv').config();
const crypto = require('node:crypto');

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 4000}/api/v1`;
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
const GENERATED = !process.env.DEMO_PASSWORD;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || `Demo-${crypto.randomBytes(6).toString('hex')}-Aa1`;

const TEACHER = { email: 'demo.teacher@example.com', fullName: 'Cô Lan (demo)', roleCode: 'teacher' };
const STUDENTS = [1, 2, 3].map((n) => ({ email: `demo.student${n}@example.com`, fullName: `Học viên demo ${n}`, roleCode: 'student' }));
const COURSE_CODE = 'DEMO-IELTS';
const CLASS_CODE = 'DEMO-K1';
const TEST_TITLE = 'Demo Full Mock Test';
const WRITING_PROMPT = '[Demo] The chart shows the percentage of households with internet access in three countries from 2000 to 2020. Summarise the information by selecting and reporting the main features.';
const SPEAKING_PROMPT = '[Demo] Describe a place in your city that you enjoy visiting. You should say where it is, what you can do there, and explain why you like it.';

async function call(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: method.toUpperCase(),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function must(label, promise, ...okStatuses) {
  const r = await promise;
  const accepted = okStatuses.length ? okStatuses : [200, 201];
  if (!accepted.includes(r.status)) throw new Error(`${label}: HTTP ${r.status} ${JSON.stringify(r.body?.error ?? r.body)}`);
  return r.body?.data;
}
const log = (msg) => console.log(`  ${msg}`);

async function ensureUser(admin, u) {
  const found = (await must('tìm user', call('get', `/users?q=${encodeURIComponent(u.email)}&pageSize=10`, admin))).find((x) => x.email === u.email);
  if (found) { log(`có sẵn: ${u.email}`); return { ...found, created: false }; }
  const created = await must(`tạo ${u.email}`, call('post', '/users', admin, { ...u, password: DEMO_PASSWORD }), 201);
  log(`đã tạo: ${u.email}`);
  return { ...created, created: true };
}

async function main() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.error('Thiếu ADMIN_EMAIL / ADMIN_PASSWORD (xem .env.example).'); process.exit(2); }
  console.log(`Dựng lớp demo tại ${BASE}\n`);
  const login = async (email, password) => (await call('post', '/auth/login', null, { email, password })).body?.data?.accessToken ?? null;
  const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  if (!admin) throw new Error('Đăng nhập Admin thất bại (kiểm tra ADMIN_EMAIL / ADMIN_PASSWORD và server đang chạy).');

  console.log('1. Tài khoản demo');
  const teacher = await ensureUser(admin, TEACHER);
  const students = [];
  for (const s of STUDENTS) students.push(await ensureUser(admin, s));

  console.log('2. Khóa học, bài học, lớp');
  let course = (await must('tìm khóa học', call('get', `/courses?q=${COURSE_CODE}&pageSize=20`, admin))).find((c) => c.code === COURSE_CODE);
  if (!course) {
    course = await must('tạo khóa học', call('post', '/courses', admin, { code: COURSE_CODE, title: 'IELTS Demo Course', description: 'Khóa học mẫu để chạy thử hệ thống.', status: 'published' }), 201);
    for (const [i, title] of ['Bài 1: Làm quen với Listening', 'Bài 2: Chiến lược Reading', 'Bài 3: Cấu trúc bài Writing Task 1'].entries()) {
      await must('tạo bài học', call('post', `/courses/${course.id}/lessons`, admin, { title, content: `Nội dung demo của ${title.toLowerCase()}.`, status: 'published' }), 201);
      if (i === 0) log('đã tạo 3 bài học demo');
    }
    log(`đã tạo khóa học ${COURSE_CODE}`);
  } else log(`có sẵn khóa học ${COURSE_CODE}`);

  let cls = (await must('tìm lớp', call('get', `/classes?courseId=${course.id}&pageSize=50`, admin))).find((c) => c.code === CLASS_CODE);
  if (!cls) {
    cls = await must('tạo lớp', call('post', '/classes', admin, { courseId: course.id, code: CLASS_CODE, name: 'Lớp demo K1', status: 'active' }), 201);
    log(`đã tạo lớp ${CLASS_CODE}`);
  } else log(`có sẵn lớp ${CLASS_CODE}`);
  await must('phân công giáo viên', call('post', `/classes/${cls.id}/teachers`, admin, { teacherId: teacher.id }), 201, 409);
  for (const s of students) await must('ghi danh', call('post', `/classes/${cls.id}/enrollments`, admin, { studentId: s.id }), 201, 409);
  log('đã phân công giáo viên và ghi danh 3 học viên (nếu chưa có)');

  console.log('3. Câu hỏi và đề thi');
  const published = async (skill) => (await must('liệt kê câu', call('get', `/questions?skillCode=${skill}&status=published&pageSize=100`, admin)));
  // Câu demo nạp từ question_bank_demo.json có externalId dạng `read-q01`, `listen-q01` và thuộc một nhóm (đoạn đọc / bài nghe).
  const pick = async (skill, prefix) => (await published(skill)).filter((q) => (q.externalId || '').startsWith(prefix)).sort((a, b) => a.groupPosition - b.groupPosition).map((q) => q.id);
  const reading = await pick('reading', 'read-q');
  const listening = await pick('listening', 'listen-q');
  if (!reading.length || !listening.length) throw new Error('Chưa có câu hỏi demo Reading/Listening. Chạy `npm run seed:demo-questions` trước.');

  const ensureManualQuestion = async (skill, type, prompt, content, points) => {
    const hit = (await must('tìm câu', call('get', `/questions?skillCode=${skill}&q=${encodeURIComponent('[Demo]')}&pageSize=50`, admin))).find((q) => q.content?.prompt === prompt);
    if (hit) return hit.id;
    return (await must('tạo câu', call('post', '/questions', admin, { skillCode: skill, type, difficulty: 'medium', status: 'published', points, content: { prompt, ...content } }), 201)).id;
  };
  const essay = await ensureManualQuestion('writing', 'essay', WRITING_PROMPT, { responseType: 'long_text', minWords: 150 }, 9);
  const speaking = await ensureManualQuestion('speaking', 'file_submission', SPEAKING_PROMPT, { responseType: 'file', maxFiles: 1, allowedExtensions: ['mp3', 'wav', 'mp4', 'webm'], maxDurationSeconds: 180 }, 9);

  let test = (await must('tìm đề', call('get', `/assessments?classId=${cls.id}&q=${encodeURIComponent(TEST_TITLE)}&pageSize=10`, admin))).find((a) => a.title === TEST_TITLE);
  if (!test) {
    // Một request tạo cả đề lẫn cấu trúc (transaction): lỗi thì không để lại đề dở.
    test = await must('tạo đề', call('post', '/assessments', admin, {
      classId: cls.id, title: TEST_TITLE, type: 'mock_test', timeLimitMinutes: 120, maxAttempts: 2, releasePolicy: 'after_grading',
      instructions: 'Đề mẫu gồm 4 kỹ năng. Listening và Reading chấm tự động; Writing và Speaking do giáo viên chấm.',
      sections: [
        { skillCode: 'listening', title: 'Listening', questionIds: listening },
        { skillCode: 'reading', title: 'Reading', questionIds: reading },
        { skillCode: 'writing', title: 'Writing', questionIds: [essay] },
        { skillCode: 'speaking', title: 'Speaking', questionIds: [speaking] },
      ],
    }), 201);
    await must('publish đề', call('post', `/assessments/${test.id}/publish`, admin), 200);
    log(`đã tạo và publish đề "${TEST_TITLE}" (${listening.length} Listening, ${reading.length} Reading, 1 Writing, 1 Speaking)`);
  } else log(`có sẵn đề "${TEST_TITLE}"`);

  console.log('4. Bài làm mẫu');
  const stToken = await login(STUDENTS[0].email, DEMO_PASSWORD);
  if (!stToken) log('bỏ qua: không đăng nhập được học viên demo (đặt DEMO_PASSWORD đúng mật khẩu đã tạo)');
  else {
    const mine = await must('lượt của tôi', call('get', '/me/attempts?pageSize=100', stToken));
    if (mine.some((a) => a.assessment.id === test.id && a.status !== 'in_progress')) log('đã có bài làm mẫu');
    else {
      const att = await must('bắt đầu', call('post', `/assessments/${test.id}/attempts`, stToken), 200, 201);
      const qs = att.sections.flatMap((s) => s.questions);
      const essayQ = qs.find((q) => q.type === 'essay');
      const words = Array.from({ length: 160 }, (_, i) => (i % 9 === 0 ? 'internet' : 'households')).join(' ');
      await must('lưu essay', call('put', `/attempts/${att.id}/answers/${essayQ.id}`, stToken, { answer: words }), 200);
      await must('nộp bài', call('post', `/attempts/${att.id}/submit`, stToken), 200);
      log('học viên demo 1 đã nộp một bài (Writing chờ giáo viên chấm; Speaking bỏ trống)');
    }
  }

  console.log('\nXong.');
  console.log(`  Giáo viên : ${TEACHER.email}`);
  console.log(`  Học viên  : ${STUDENTS.map((s) => s.email).join(', ')}`);
  if (GENERATED) console.log(`  Mật khẩu demo (chỉ in một lần, ghi lại hoặc đặt DEMO_PASSWORD): ${DEMO_PASSWORD}`);
}

main().catch((err) => { console.error('Không dựng được lớp demo:', err.message); process.exit(1); });
