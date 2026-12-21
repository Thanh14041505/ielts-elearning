'use strict';
/**
 * Smoke test end-to-end chạy trên SERVER ĐANG CHẠY (npm run dev ở terminal khác).
 * Đi qua luồng chính: Admin tạo dữ liệu -> Teacher soạn bài + tải tệp -> Student học và tải tệp -> các phép thử phân quyền.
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
    method: method.toUpperCase(), // fetch KHÔNG tự viết hoa 'patch' (chỉ GET/POST/PUT/DELETE...), nên phải làm thủ công
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
// Gửi multipart (Node 18+ có sẵn FormData/Blob). Trả về status + body JSON.
async function uploadFile(token, bytes, filename, purpose) {
  const form = new FormData();
  form.append('purpose', purpose);
  form.append('file', new Blob([bytes]), filename);
  const res = await fetch(`${BASE}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
// Tệp mẫu tối thiểu nhưng có magic bytes hợp lệ (PDF, MP3) và một "exe" đội lốt PDF.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const MP3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'latin1'), ...Array.from({ length: 5 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)]))]);
const FAKE_EXE = Buffer.concat([Buffer.from('MZ\x90\x00\x03', 'latin1'), Buffer.alloc(200)]);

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

  console.log('\n6. Tệp: tải lên, gắn vào bài học, URL có chữ ký, quyền tải');
  const up = await uploadFile(teacherToken, PDF, 'Giáo trình tuần 1.pdf', 'lesson_resource');
  check('giáo viên tải PDF lên (201)', up.status === 201, JSON.stringify(up.body));
  const fid = up.body?.data?.id;
  check('response không lộ đường dẫn lưu trữ', !/storage|sha256|files\//i.test(JSON.stringify(up.body)));
  const spoof = await uploadFile(teacherToken, FAKE_EXE, 'bai-giang.pdf', 'lesson_resource');
  check('file .exe đổi tên thành .pdf bị chặn (415)', spoof.status === 415 && spoof.body.error.code === 'FILE_TYPE_NOT_ALLOWED');
  expect('học viên không tải tài liệu học tập lên (403)', await uploadFile(st, PDF, 'x.pdf', 'lesson_resource'), 403);
  const before = await call('get', `/files/${fid}`, st);
  check('trước khi gắn vào bài học: học viên chưa xem được tệp (403)', before.status === 403);
  expect('gắn tệp vào bài 1', await call('post', `/lessons/${l1.id}/resources`, teacherToken, { type: 'document', title: 'Giáo trình', fileId: fid }), 201);
  expect('sau khi gắn: học viên đã ghi danh xem được tệp', await call('get', `/files/${fid}`, st), 200);
  const dl = await fetch(`${BASE}/files/${fid}/download`, { headers: { Authorization: `Bearer ${st}` } });
  const bytes = Buffer.from(await dl.arrayBuffer());
  check('học viên tải đúng nội dung tệp', dl.status === 200 && bytes.equals(PDF) && dl.headers.get('x-content-type-options') === 'nosniff');
  const s2Token = (await call('post', '/auth/login', null, { email: s2.email, password: PASSWORD })).body.data.accessToken;
  const dl2 = await fetch(`${BASE}/files/${fid}/download`, { headers: { Authorization: `Bearer ${s2Token}` } });
  check('học viên chưa ghi danh KHÔNG tải được tệp (403)', dl2.status === 403);

  const audio = await uploadFile(teacherToken, MP3, 'Bài nghe 1.mp3', 'listening_audio');
  check('tải audio Listening lên (tên tiếng Việt giữ nguyên)', audio.status === 201 && audio.body.data.originalName === 'Bài nghe 1.mp3');
  const issued = await call('post', `/files/${audio.body.data.id}/access-url`, teacherToken);
  check('cấp URL có chữ ký', issued.status === 200 && issued.body.data.url.includes('token='));
  const origin = BASE.replace(/\/api\/v1$/, '');
  const noAuth = await fetch(`${origin}${issued.body.data.url}`);
  check('phát bằng URL ký KHÔNG cần header Authorization', noAuth.status === 200 && noAuth.headers.get('content-type') === 'audio/mpeg');
  const ranged = await fetch(`${origin}${issued.body.data.url}`, { headers: { Range: 'bytes=0-9' } });
  check('hỗ trợ Range (tua audio) => 206', ranged.status === 206);
  const tampered = await fetch(`${origin}${issued.body.data.url}x`);
  check('token sửa đổi bị từ chối (401)', tampered.status === 401);
  expect('học viên không xin được URL của tệp không thuộc mình (403)', await call('post', `/files/${audio.body.data.id}/access-url`, st), 403);
  expect('tệp đang được bài học dùng không xóa được (409)', await call('delete', `/files/${fid}`, teacherToken), 409);
  expect('xóa tệp audio chưa dùng (204)', await call('delete', `/files/${audio.body.data.id}`, teacherToken), 204);

  console.log('\n7. Ngân hàng câu hỏi: nhóm, câu hỏi, quyền sở hữu, học viên bị chặn');
  const grp = await call('post', '/question-groups', teacherToken, { skillCode: 'reading', title: `Passage smoke ${suffix}`, passageText: 'Paragraph A: wetlands are being restored.', status: 'published' });
  check('giáo viên tạo nhóm Reading (201)', grp.status === 201, JSON.stringify(grp.body));
  const gid = grp.body?.data?.id;
  const qMc = await call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'multiple_choice', groupId: gid, status: 'published',
    content: { prompt: 'What is the main idea?', responseType: 'single_choice', options: [{ value: 'A', text: 'Restoration' }, { value: 'B', text: 'Growth' }] },
    answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } });
  check('tạo câu trắc nghiệm (201), vị trí tự động = 1, có đáp án (mặt nhìn staff)', qMc.status === 201 && qMc.body.data.groupPosition === 1 && qMc.body.data.answerKey.answer === 'A', JSON.stringify(qMc.body));
  const qTf = await call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'true_false_not_given', groupId: gid,
    content: { prompt: 'The site was once housing.', responseType: 'single_choice', options: ['TRUE', 'FALSE', 'NOT GIVEN'].map((v) => ({ value: v, text: v })) },
    answerKey: { answer: 'FALSE', acceptedAnswers: ['FALSE'], gradingMethod: 'normalized_exact' } });
  check('tạo câu Đúng/Sai/Không có thông tin (mặc định nháp)', qTf.status === 201 && qTf.body.data.status === 'draft');
  expect('essay sai kỹ năng và thiếu nội dung => 422 (essay đã hỗ trợ từ M9b, case này chỉ kiểm tra validate)', await call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'essay', content: {}, answerKey: {} }), 422);
  expect('đáp án ngoài lựa chọn => 422', await call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'multiple_choice',
    content: { prompt: 'x?', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] }, answerKey: { answer: 'Z', acceptedAnswers: ['Z'], gradingMethod: 'normalized_exact' } }), 422);
  const detail = await call('get', `/question-groups/${gid}`, teacherToken);
  check('chi tiết nhóm: 2 câu đúng thứ tự', detail.body?.data?.questions?.map((q) => q.groupPosition).join() === '1,2');
  const found = await call('get', '/questions?q=MAIN%20IDEA', teacherToken);
  check('tìm theo đề bài không phân biệt hoa/thường', found.body?.pagination?.totalItems >= 1);
  expect('học viên xem ngân hàng câu hỏi => 403', await call('get', '/questions', st), 403);
  expect('học viên xem kỹ năng => 403', await call('get', '/skills', st), 403);
  const t2 = (await mkUser('teacher', 2)).body.data;
  const t2Token = (await call('post', '/auth/login', null, { email: t2.email, password: PASSWORD })).body.data.accessToken;
  expect('giáo viên khác xem câu ĐÃ publish => 200', await call('get', `/questions/${qMc.body.data.id}`, t2Token), 200);
  expect('giáo viên khác xem câu NHÁP => 403', await call('get', `/questions/${qTf.body.data.id}`, t2Token), 403);
  expect('giáo viên khác sửa câu của người khác => 403', await call('patch', `/questions/${qMc.body.data.id}`, t2Token, { points: 9 }), 403);
  expect('giáo viên khác thêm câu vào nhóm của người khác => 403', await call('post', '/questions', t2Token, { skillCode: 'reading', type: 'true_false_not_given', groupId: gid,
    content: qTf.body.data.content, answerKey: { answer: 'FALSE', acceptedAnswers: ['FALSE'], gradingMethod: 'normalized_exact' } }), 403);
  expect('Admin sửa được câu của giáo viên', await call('patch', `/questions/${qMc.body.data.id}`, admin, { difficulty: 'hard' }), 200);

  console.log('\n8. Đề thi: dựng đề, chọn câu, tạo tự động, publish + snapshot, học viên chỉ thấy thông tin');
  const mkQ8 = (prompt, o = {}) => call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'multiple_choice', status: 'published',
    content: { prompt, responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] },
    answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, explanation: 'Because B', ...o });
  const qR1 = (await mkQ8(`SMOKE-R1 ${suffix}?`, { points: 2 })).body.data; const qR2 = (await mkQ8(`SMOKE-R2 ${suffix}?`)).body.data;
  const qL1 = (await call('post', '/questions', teacherToken, { skillCode: 'listening', type: 'fill_blank', status: 'published', content: { prompt: `SMOKE-L1 ${suffix} ______`, responseType: 'text', maxWords: 1 },
    answerKey: { answer: 'nine', acceptedAnswers: ['nine'], maxWords: 1, gradingMethod: 'normalized_exact' } })).body.data;
  const asmt8 = await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke mock ${suffix}`, type: 'mock_test', timeLimitMinutes: 60, maxAttempts: 2 });
  check('giáo viên tạo đề nháp cho lớp mình dạy (201)', asmt8.status === 201 && asmt8.body.data.status === 'draft', JSON.stringify(asmt8.body));
  const aid8 = asmt8.body.data.id;
  expect('giáo viên tạo đề cho lớp KHÔNG dạy => 403', await call('post', '/assessments', teacherToken, { classId: class2.id, title: 'x', type: 'practice' }), 403);
  expect('học viên tạo đề => 403', await call('post', '/assessments', st, { classId: class1.id, title: 'x', type: 'practice' }), 403);
  const secR8 = (await call('post', `/assessments/${aid8}/sections`, teacherToken, { skillCode: 'reading', title: 'Reading' })).body.data.sections[0].id;
  const secL8 = (await call('post', `/assessments/${aid8}/sections`, teacherToken, { skillCode: 'listening', title: 'Listening' })).body.data.sections[1].id;
  const added8 = await call('post', `/assessments/${aid8}/sections/${secR8}/questions`, teacherToken, { questionIds: [qR1.id, qR2.id] });
  check('chọn thủ công 2 câu Reading (201), tổng 3 điểm', added8.status === 201 && added8.body.data.totalPoints === 3);
  expect('câu Listening vào section Reading => 422', await call('post', `/assessments/${aid8}/sections/${secR8}/questions`, teacherToken, { questionIds: [qL1.id] }), 422);
  expect('thêm lại câu đã có => 409', await call('post', `/assessments/${aid8}/sections/${secR8}/questions`, teacherToken, { questionIds: [qR1.id] }), 409);
  const gen8 = await call('post', `/assessments/${aid8}/generate`, teacherToken, { sectionId: secL8, count: 1, type: 'fill_blank', seed: 11 });
  check('tạo tự động 1 câu Listening với seed cố định (201)', gen8.status === 201 && gen8.body.data.generated.seed === 11 && gen8.body.data.generated.count === 1, JSON.stringify(gen8.body));
  expect('học viên xem đề nháp => 404', await call('get', `/assessments/${aid8}`, st), 404);
  expect('giáo viên khác publish đề lớp này => 403', await call('post', `/assessments/${aid8}/publish`, t2Token), 403);
  const pub8 = await call('post', `/assessments/${aid8}/publish`, teacherToken);
  check('publish đề (200), có thời điểm publish', pub8.status === 200 && pub8.body.data.status === 'published' && pub8.body.data.publishedAt, JSON.stringify(pub8.body));
  expect('publish lần 2 => 409', await call('post', `/assessments/${aid8}/publish`, teacherToken), 409);
  // SNAPSHOT: sửa và lưu trữ câu hỏi gốc, đề đã publish phải giữ nguyên
  await call('patch', `/questions/${qR1.id}`, teacherToken, { content: { prompt: 'SMOKE-EDITED', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] }, points: 9 });
  await call('patch', `/questions/${qR2.id}`, teacherToken, { status: 'archived' });
  const frozen8 = await call('get', `/assessments/${aid8}`, teacherToken);
  const q1v8 = frozen8.body.data.sections[0].questions.find((q) => q.questionId === qR1.id);
  check('SNAPSHOT: đề đã publish giữ nguyên đề bài + điểm dù câu gốc bị sửa/lưu trữ', q1v8.content.prompt.startsWith('SMOKE-R1') && q1v8.points === 2 && frozen8.body.data.questionCount === 3 && frozen8.body.data.totalPoints === 4, JSON.stringify(q1v8));
  expect('đề đã publish: thêm section => 409', await call('post', `/assessments/${aid8}/sections`, teacherToken, { skillCode: 'reading', title: 'x' }), 409);
  expect('đề đã publish: đổi thời lượng => 409', await call('patch', `/assessments/${aid8}`, teacherToken, { timeLimitMinutes: 90 }), 409);
  const sv8 = await call('get', `/assessments/${aid8}`, st);
  const svText8 = JSON.stringify(sv8.body);
  check('học viên xem thông tin đề (200): 3 câu, availability=open', sv8.status === 200 && sv8.body.data.questionCount === 3 && sv8.body.data.availability === 'open');
  check('học viên KHÔNG thấy câu hỏi/đáp án/giải thích', !/answerKey|acceptedAnswers|explanation|passageText|SMOKE-R1|"questions"/.test(svText8), svText8.slice(0, 200));
  const sl8 = await call('get', '/assessments', st);
  check('danh sách của học viên có đề, không lộ đáp án', sl8.body.data.some((x) => x.id === aid8) && !/answerKey|SMOKE-R1/.test(JSON.stringify(sl8.body)));
  expect('học viên chưa ghi danh xem đề => 403', await call('get', `/assessments/${aid8}`, (await call('post', '/auth/login', null, { email: s2.email, password: PASSWORD })).body.data.accessToken), 403);
  const dup8 = await call('post', `/assessments/${aid8}/duplicate`, teacherToken);
  check('nhân bản thành đề nháp mới (201)', dup8.status === 201 && dup8.body.data.status === 'draft' && dup8.body.data.sections.length === 2);
  expect('lưu trữ đề', await call('patch', `/assessments/${aid8}`, teacherToken, { status: 'archived' }), 200);
  expect('học viên không còn thấy đề đã lưu trữ => 404', await call('get', `/assessments/${aid8}`, st), 404);

  // ============================================================================================
  // M7-M12 + AUTH-06 (bổ sung ở phiên làm tiếp PRD v2.3; Postman chưa phủ các phần này nên smoke là bằng chứng chạy thật trên MySQL)
  // ============================================================================================
  const s2Login = async (pw = PASSWORD) => call('post', '/auth/login', null, { email: s2.email, password: pw });
  const login200 = async (email, pw) => (await call('post', '/auth/login', null, { email, password: pw })).status === 200;

  console.log('\n9. Đổi mật khẩu và Admin đặt lại mật khẩu (AUTH-06)');
  const s2Session = (await s2Login()).body.data;
  const NEWPW = `Changed-${suffix}-Pass2`;
  const wrongCur = await call('post', '/auth/change-password', s2Session.accessToken, { currentPassword: 'khong-dung-123', newPassword: NEWPW });
  check('sai mật khẩu hiện tại => 422 (không phải 401), field currentPassword', wrongCur.status === 422 && wrongCur.body.error.details[0].field === 'currentPassword');
  expect('mật khẩu mới trùng mật khẩu cũ => 422', await call('post', '/auth/change-password', s2Session.accessToken, { currentPassword: PASSWORD, newPassword: PASSWORD }), 422);
  const changed = await call('post', '/auth/change-password', s2Session.accessToken, { currentPassword: PASSWORD, newPassword: NEWPW });
  check('đổi mật khẩu thành công (200) và cấp phiên mới', changed.status === 200 && !!changed.body.data.accessToken);
  check('mật khẩu cũ không còn đăng nhập được, mật khẩu mới thì được', !(await login200(s2.email, PASSWORD)) && (await login200(s2.email, NEWPW)));
  expect('học viên đặt lại mật khẩu người khác => 403', await call('post', `/users/${s1.id}/reset-password`, st, {}), 403);
  expect('Admin đặt lại mật khẩu cho chính mình => 403', await call('post', `/users/${(await call('get', '/auth/me', admin)).body.data.id}/reset-password`, admin, {}), 403);
  const reset = await call('post', `/users/${s2.id}/reset-password`, admin, {});
  check('Admin đặt lại mật khẩu học viên: nhận mật khẩu tạm 1 lần', reset.status === 200 && /^[A-Za-z0-9]{14}$/.test(reset.body.data.temporaryPassword));
  check('mật khẩu tạm đăng nhập được, mật khẩu trước đó thì không', (await login200(s2.email, reset.body.data.temporaryPassword)) && !(await login200(s2.email, NEWPW)));
  // Trả mật khẩu của s2 về PASSWORD để các bước sau (nếu dùng) không bị lệch.
  const s2Tmp = (await s2Login(reset.body.data.temporaryPassword)).body.data;
  await call('post', '/auth/change-password', s2Tmp.accessToken, { currentPassword: reset.body.data.temporaryPassword, newPassword: PASSWORD });

  console.log('\n10. Làm bài: bắt đầu idempotent, autosave, nộp, tự chấm, kết quả');
  const mkMc = (prompt, points) => call('post', '/questions', teacherToken, { skillCode: 'reading', type: 'multiple_choice', status: 'published', points,
    content: { prompt, responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] },
    answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, explanation: 'SECRET-EXPLAIN' });
  const m1 = (await mkMc(`SMOKE-M1 ${suffix}?`, 1)).body.data; const m2 = (await mkMc(`SMOKE-M2 ${suffix}?`, 2)).body.data;
  const asm10 = (await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke làm bài ${suffix}`, type: 'practice', timeLimitMinutes: 30, maxAttempts: 2, releasePolicy: 'after_submit' })).body.data;
  const sec10 = (await call('post', `/assessments/${asm10.id}/sections`, teacherToken, { skillCode: 'reading', title: 'Reading' })).body.data.sections[0].id;
  await call('post', `/assessments/${asm10.id}/sections/${sec10}/questions`, teacherToken, { questionIds: [m1.id, m2.id] });
  expect('publish đề làm bài', await call('post', `/assessments/${asm10.id}/publish`, teacherToken), 200);
  const start1 = await call('post', `/assessments/${asm10.id}/attempts`, st);
  const start2 = await call('post', `/assessments/${asm10.id}/attempts`, st);
  check('bắt đầu lần 1 => 201; bắt đầu lại trả đúng lượt đang làm (200, cùng id)', start1.status === 201 && start2.status === 200 && start1.body.data.id === start2.body.data.id);
  const att = start1.body.data; const aqs = att.sections.flatMap((x) => x.questions);
  check('đề làm bài có deadline do server tính và KHÔNG lộ đáp án/giải thích', !!att.deadlineAt && !/answerKey|acceptedAnswers|SECRET-EXPLAIN|explanation/.test(JSON.stringify(att)));
  expect('học viên chưa ghi danh bắt đầu làm bài => 403', await call('post', `/assessments/${asm10.id}/attempts`, s2Tmp.accessToken), 403);
  expect('giáo viên không làm bài => 403', await call('post', `/assessments/${asm10.id}/attempts`, teacherToken), 403);
  const ans1 = aqs.find((x) => x.points === 1); const ans2 = aqs.find((x) => x.points === 2);
  const sv1 = await call('put', `/attempts/${att.id}/answers/${ans1.id}`, st, { answer: 'B' });
  check('autosave trả remainingSeconds/serverTime để FE đồng bộ đồng hồ', sv1.status === 200 && 'serverTime' in sv1.body.data);
  expect('autosave đáp án sai (A)', await call('put', `/attempts/${att.id}/answers/${ans2.id}`, st, { answer: 'A' }), 200);
  expect('học viên khác không đọc được lượt của người khác (404, không lộ sự tồn tại)', await call('get', `/attempts/${att.id}`, s2Tmp.accessToken), 404);
  expect('giáo viên không đọc được lượt làm bài của học viên (403)', await call('get', `/attempts/${att.id}`, t2Token), 403);
  const sub1 = await call('post', `/attempts/${att.id}/submit`, st); const sub2 = await call('post', `/attempts/${att.id}/submit`, st);
  check('nộp bài (200) và nộp lần hai không đổi giờ nộp (idempotent)', sub1.status === 200 && sub2.status === 200 && sub1.body.data.submittedAt === sub2.body.data.submittedAt);
  expect('autosave sau khi nộp bị từ chối (409)', await call('put', `/attempts/${att.id}/answers/${ans1.id}`, st, { answer: 'A' }), 409);
  const res10 = await call('get', `/attempts/${att.id}/result`, st);
  check('kết quả tự chấm: 1/3 điểm (chỉ đúng câu 1 điểm)', res10.status === 200 && res10.body.data.released === true && res10.body.data.score.rawScore === 1 && res10.body.data.score.maxScore === 3, JSON.stringify(res10.body.data?.score));
  const hist = await call('get', '/me/attempts', st);
  check('lịch sử làm bài có lượt vừa nộp', hist.status === 200 && JSON.stringify(hist.body).includes(`"id":${att.id}`));

  console.log('\n11. Chấm tay Writing theo rubric');
  const essayQ = (await call('post', '/questions', teacherToken, { skillCode: 'writing', type: 'essay', status: 'published', content: { prompt: `SMOKE essay ${suffix}`, responseType: 'long_text', minWords: 3 } })).body.data;
  const asm11 = (await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke Writing ${suffix}`, type: 'practice', maxAttempts: 1, releasePolicy: 'after_grading' })).body.data;
  const sec11 = (await call('post', `/assessments/${asm11.id}/sections`, teacherToken, { skillCode: 'writing', title: 'Writing' })).body.data.sections[0].id;
  await call('post', `/assessments/${asm11.id}/sections/${sec11}/questions`, teacherToken, { questionIds: [essayQ.id] });
  await call('post', `/assessments/${asm11.id}/publish`, teacherToken);
  const att11 = (await call('post', `/assessments/${asm11.id}/attempts`, st)).body.data;
  await call('put', `/attempts/${att11.id}/answers/${att11.sections[0].questions[0].id}`, st, { answer: 'This is a short smoke essay for grading.' });
  await call('post', `/attempts/${att11.id}/submit`, st);
  const before11 = await call('get', `/attempts/${att11.id}/result`, st);
  check('chưa chấm xong: học viên chỉ thấy trạng thái, KHÔNG thấy điểm (after_grading)', before11.status === 200 && before11.body.data.released === false && !('score' in before11.body.data && before11.body.data.score?.rawScore !== undefined));
  const queue = await call('get', '/grading/queue', teacherToken);
  const item = queue.body.data.find((x) => x.attemptId === att11.id);
  check('bài Writing nằm trong hàng đợi của giáo viên phụ trách lớp', queue.status === 200 && !!item);
  expect('học viên xem hàng đợi chấm => 403', await call('get', '/grading/queue', st), 403);
  const otherGrade = await call('patch', `/answers/${item.answerId}/grade`, t2Token, { rubricScores: { task_response: 6, coherence_cohesion: 6, lexical_resource: 6, grammatical_range_accuracy: 6 } });
  check('giáo viên không phụ trách lớp không chấm được bài (403/404)', [403, 404].includes(otherGrade.status), `(nhận ${otherGrade.status})`);
  expect('thiếu tiêu chí rubric => 422', await call('patch', `/answers/${item.answerId}/grade`, teacherToken, { rubricScores: { task_response: 6 } }), 422);
  expect('điểm 6.3 (không theo bước 0,5) => 422', await call('patch', `/answers/${item.answerId}/grade`, teacherToken, { rubricScores: { task_response: 6.3, coherence_cohesion: 6, lexical_resource: 6, grammatical_range_accuracy: 6 } }), 422);
  const graded = await call('patch', `/answers/${item.answerId}/grade`, teacherToken, { rubricScores: { task_response: 7, coherence_cohesion: 7, lexical_resource: 6.5, grammatical_range_accuracy: 6.5 }, feedback: 'Bố cục rõ ràng.' });
  check('chấm theo rubric (200), lượt chuyển sang graded', graded.status === 200 && graded.body.data.attemptStatus === 'graded', JSON.stringify(graded.body).slice(0, 200));
  const after11 = await call('get', `/attempts/${att11.id}/result`, st);
  check('sau khi chấm xong học viên thấy điểm giáo viên chấm', after11.status === 200 && after11.body.data.released === true && after11.body.data.score.rawScore > 0, JSON.stringify(after11.body.data?.score));

  console.log('\n12. Thống kê');
  expect('Admin xem tổng quan hệ thống', await call('get', '/analytics/overview', admin), 200);
  expect('học viên xem tổng quan hệ thống => 403', await call('get', '/analytics/overview', st), 403);
  expect('giáo viên xem thống kê lớp mình dạy', await call('get', `/classes/${class1.id}/analytics`, teacherToken), 200);
  expect('giáo viên xem thống kê lớp KHÔNG dạy => 403', await call('get', `/classes/${class2.id}/analytics`, teacherToken), 403);
  const dash = await call('get', '/me/dashboard', st);
  check('dashboard học viên có điểm TB và danh sách đề', dash.status === 200 && 'averageBestPercentage' in dash.body.data && Array.isArray(dash.body.data.assessments));

  console.log('\n13. Thảo luận lớp');
  const th = await call('post', `/classes/${class1.id}/discussions`, st, { title: `Hỏi đáp ${suffix}`, body: 'Cách phân biệt FALSE và NOT GIVEN?' });
  check('học viên đã ghi danh tạo chủ đề (201)', th.status === 201, JSON.stringify(th.body));
  const thId = th.body?.data?.id;
  expect('giáo viên của lớp trả lời (201)', await call('post', `/discussions/${thId}/replies`, teacherToken, { body: 'FALSE là mâu thuẫn, NOT GIVEN là không nhắc tới.' }), 201);
  expect('học viên chưa ghi danh viết vào lớp => 403', await call('post', `/classes/${class1.id}/discussions`, s2Tmp.accessToken, { title: 'x', body: 'y' }), 403);
  expect('nội dung có thẻ HTML được lưu như văn bản thuần (201)', await call('post', `/discussions/${thId}/replies`, st, { body: '<script>alert(1)</script> cảm ơn thầy' }), 201);
  const listTh = await call('get', `/classes/${class1.id}/discussions`, st);
  check('danh sách chủ đề của lớp có chủ đề vừa tạo', listTh.status === 200 && listTh.body.data.some((x) => x.id === thId));

  console.log('\n14. Import/Export Excel');
  const { default: writeXlsx } = await import('write-excel-file/node');
  const xl = (name, rows) => writeXlsx([{ sheet: name, data: rows.map((r) => r.map((v) => (v == null ? null : { value: String(v), type: String }))) }]).toBuffer();
  const tpl = await fetch(`${BASE}/questions/import/template`, { headers: { Authorization: `Bearer ${teacherToken}` } });
  const tplBytes = Buffer.from(await tpl.arrayBuffer());
  check('tải tệp mẫu import câu hỏi (xlsx)', tpl.status === 200 && /spreadsheetml/.test(tpl.headers.get('content-type')) && tplBytes.length > 1000);
  const tplFile = await uploadFile(teacherToken, tplBytes, 'mau.xlsx', 'import');
  const dry = await call('post', '/questions/import', teacherToken, { fileId: tplFile.body.data.id, dryRun: true });
  check('chạy thử import chính tệp mẫu: hợp lệ, không ghi gì', dry.status === 200 && dry.body.data.valid === true, JSON.stringify(dry.body).slice(0, 200));
  expect('học viên import câu hỏi => 403', await call('post', '/questions/import', st, { fileId: tplFile.body.data.id }), 403);
  const expQ = await fetch(`${BASE}/questions/export`, { headers: { Authorization: `Bearer ${teacherToken}` } });
  check('xuất ngân hàng câu hỏi ra Excel (nosniff, no-store)', expQ.status === 200 && expQ.headers.get('x-content-type-options') === 'nosniff' && /no-store/.test(expQ.headers.get('cache-control')));
  expect('học viên xuất ngân hàng câu hỏi => 403', await call('get', '/questions/export', st), 403);
  const expR = await fetch(`${BASE}/classes/${class1.id}/results/export`, { headers: { Authorization: `Bearer ${teacherToken}` } });
  check('giáo viên xuất kết quả lớp mình dạy (xlsx)', expR.status === 200 && /spreadsheetml/.test(expR.headers.get('content-type')));
  expect('giáo viên xuất kết quả lớp KHÔNG dạy => 403', await call('get', `/classes/${class2.id}/results/export`, teacherToken), 403);

  const newEmail = `import.${suffix}@smoke.test`;
  const stuFile = await uploadFile(admin, await xl('Students', [['email', 'fullName', 'phone', 'classCode'], [newEmail, `Học viên import ${suffix}`, null, `smoke-b-${suffix}`.toUpperCase()], ['teacher1.' + suffix + '@smoke.test', 'Trùng giáo viên', null, null]]), 'hv.xlsx', 'import');
  const badImp = await call('post', '/users/import', admin, { fileId: stuFile.body.data.id });
  check('import học viên có email của GIÁO VIÊN => 422 IMPORT_FAILED, không tạo gì', badImp.status === 422 && badImp.body.error.code === 'IMPORT_FAILED' && !(await login200(newEmail, 'x')));
  const okFile = await uploadFile(admin, await xl('Students', [['email', 'fullName', 'phone', 'classCode'], [newEmail, `Học viên import ${suffix}`, null, `smoke-b-${suffix}`.toUpperCase()]]), 'hv2.xlsx', 'import');
  expect('giáo viên import học viên => 403 (chỉ Admin)', await call('post', '/users/import', teacherToken, { fileId: okFile.body.data.id }), 403);
  const impOk = await call('post', '/users/import', admin, { fileId: okFile.body.data.id });
  const created = impOk.body?.data?.accounts?.[0];
  check('Admin import học viên (201): tạo tài khoản + ghi danh lớp B + mật khẩu tạm', impOk.status === 201 && created?.created === true && created.enrollment === 'created' && !!created.temporaryPassword);
  check('mật khẩu tạm từ import đăng nhập được với vai trò student', created && (await call('post', '/auth/login', null, { email: newEmail, password: created.temporaryPassword })).body?.data?.user?.role === 'student');
  const rosterB = await call('get', `/classes/${class2.id}/enrollments`, admin);
  check('học viên import đã vào danh sách lớp B', rosterB.body.data.some((e) => e.student.email === newEmail));
  const again = await call('post', '/users/import', admin, { fileId: okFile.body.data.id });
  check('import lại cùng tệp: không tạo trùng, không cấp mật khẩu mới', again.status === 201 && again.body.data.summary.usersCreated === 0 && again.body.data.accounts[0].temporaryPassword === null);
  const jobs = await call('get', '/imports?type=students', admin);
  check('lịch sử import học viên có job thành công và job thất bại', jobs.status === 200 && jobs.body.data.some((j) => j.status === 'completed') && jobs.body.data.some((j) => j.status === 'failed'));

  const inputTemplate = await fetch(`${BASE}/users/import/template?format=input`, { headers: { Authorization: `Bearer ${admin}` } });
  check('tải mẫu INPUT', inputTemplate.ok && /spreadsheetml/.test(inputTemplate.headers.get('content-type')));
  await inputTemplate.arrayBuffer();
  const input = await xl('INPUT', [
    ['Họ và tên đệm', 'Tên', 'Ngày sinh', 'Nơi sinh', 'Mã học viên', 'Mã lớp'],
    ['Nguyễn Demo', 'An', '15/04/2000', 'Đồng Nai', `SMOKE-${suffix}`, class2.code],
  ]);
  const inputUpload = await uploadFile(admin, input, 'mau-input.xlsx', 'import');
  const inputFileId = inputUpload.body.data.id;
  const inputTrial = await call('post', '/users/import', admin, { fileId: inputFileId, dryRun: true });
  check('INPUT dry-run dự kiến tạo đúng một tài khoản', inputTrial.status === 200 && inputTrial.body.data.summary?.usersCreated === 1);
  const inputCommit = await call('post', '/users/import', admin, { fileId: inputFileId });
  const account = inputCommit.body.data?.accounts?.[0];
  check('INPUT tạo Student có hồ sơ và username', inputCommit.status === 201 && account?.username === `hv-${account.userId}` &&
    account.hasContactEmail === false && account.dateOfBirth === '2000-04-15' && account.placeOfBirth === 'Đồng Nai');
  const inputLogin = account && await call('post', '/auth/login', null, { username: account.username, password: account.temporaryPassword });
  check('Student đăng nhập bằng username sau khi nhập INPUT', inputLogin?.status === 200 && inputLogin.body.data.user.id === account.userId);
  const inputAgain = await call('post', '/users/import', admin, { fileId: inputFileId });
  check('Nhập lại INPUT giữ tài khoản và không cấp lại mật khẩu', inputAgain.status === 201 &&
    inputAgain.body.data.accounts[0].userId === account?.userId && inputAgain.body.data.accounts[0].temporaryPassword === null);

  console.log('\n15. Trắc nghiệm chọn nhiều đáp án (M9d)');
  const msBody = { skillCode: 'reading', type: 'multiple_select', status: 'published', explanation: 'SECRET-MS-EXPLAIN',
    content: { prompt: `SMOKE-MS ${suffix}: which TWO?`, responseType: 'multi_choice', selectCount: 2, options: ['A', 'B', 'C', 'D', 'E'].map((v) => ({ value: v, text: `Option ${v}` })) },
    answerKey: { answers: ['B', 'D'], gradingMethod: 'normalized_exact' } };
  const msQ = await call('post', '/questions', teacherToken, msBody);
  check('tạo câu chọn nhiều đáp án: điểm mặc định = số đáp án phải chọn (2)', msQ.status === 201 && msQ.body.data.points === 2, JSON.stringify(msQ.body).slice(0, 200));
  expect('đáp án thiếu (1 thay vì 2) => 422', await call('post', '/questions', teacherToken, { ...msBody, answerKey: { answers: ['B'], gradingMethod: 'normalized_exact' } }), 422);
  const msMc = (await mkMc(`SMOKE-MS-MC ${suffix}?`, 1)).body.data;
  const msAsm = (await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke chọn nhiều ${suffix}`, type: 'practice', maxAttempts: 1, releasePolicy: 'after_submit' })).body.data;
  const msSec = (await call('post', `/assessments/${msAsm.id}/sections`, teacherToken, { skillCode: 'reading', title: 'Reading' })).body.data.sections[0].id;
  await call('post', `/assessments/${msAsm.id}/sections/${msSec}/questions`, teacherToken, { questionIds: [msQ.body.data.id, msMc.id] });
  await call('post', `/assessments/${msAsm.id}/publish`, teacherToken);
  const msAtt = (await call('post', `/assessments/${msAsm.id}/attempts`, st)).body.data;
  const [msqa, msqb] = msAtt.sections[0].questions;
  check('câu chọn nhiều chiếm 2 số hiển thị (1-2), câu sau đánh số 3; KHÔNG lộ đáp án', msqa.number === 1 && msqa.numberEnd === 2 && msqb.number === 3 && !/"answers"|SECRET-MS-EXPLAIN/.test(JSON.stringify(msAtt)));
  expect('chọn quá 2 đáp án => 422', await call('put', `/attempts/${msAtt.id}/answers/${msqa.id}`, st, { answer: ['A', 'B', 'C'] }), 422);
  expect('gửi chuỗi cho câu chọn nhiều => 422', await call('put', `/attempts/${msAtt.id}/answers/${msqa.id}`, st, { answer: 'B' }), 422);
  expect('gửi mảng cho câu một đáp án => 422', await call('put', `/attempts/${msAtt.id}/answers/${msqb.id}`, st, { answer: ['B'] }), 422);
  const msSave = await call('put', `/attempts/${msAtt.id}/answers/${msqa.id}`, st, { answer: ['A', 'B'] });
  expect('chọn 1 đúng + 1 sai (autosave)', msSave, 200);
  await call('put', `/attempts/${msAtt.id}/answers/${msqb.id}`, st, { answer: 'B' });
  await call('post', `/attempts/${msAtt.id}/submit`, st);
  const msRes = await call('get', `/attempts/${msAtt.id}/result`, st);
  const msq = msRes.body?.data?.sections?.[0]?.questions?.[0];
  check('điểm một phần: 1/2 cho câu chọn nhiều + 1/1 câu thường = 2/3, isCorrect=false, có correctAnswers',
    msRes.status === 200 && msRes.body.data.score.rawScore === 2 && msRes.body.data.score.maxScore === 3 && msq.isCorrect === false && msq.score === 1 && JSON.stringify(msq.correctAnswers) === '["B","D"]' && msq.selectedCorrectCount === 1, JSON.stringify(msRes.body.data?.score));

  // ---- 16. v2.8: các API hỗ trợ FE (sắp xếp đề nháp, sửa cả bộ ghép nối, lọc hỏi đáp) ----
  console.log('\n16. Sắp xếp đề nháp, sửa cả bộ ghép nối, lọc hỏi đáp (v2.8)');
  const oq = [];
  for (let i = 0; i < 3; i += 1) oq.push((await mkMc(`SMOKE-ORD ${suffix} #${i}?`, 1)).body.data.id);
  const ordAsm = (await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke sắp xếp ${suffix}`, type: 'practice', maxAttempts: 1, releasePolicy: 'after_submit' })).body.data;
  await call('post', `/assessments/${ordAsm.id}/sections`, teacherToken, { skillCode: 'reading', title: 'S1' });
  const two = (await call('post', `/assessments/${ordAsm.id}/sections`, teacherToken, { skillCode: 'reading', title: 'S2' })).body.data;
  const [sec1, sec2] = two.sections.map((x) => x.id);
  await call('post', `/assessments/${ordAsm.id}/sections/${sec1}/questions`, teacherToken, { questionIds: oq });
  const withQ = (await call('get', `/assessments/${ordAsm.id}`, teacherToken)).body.data;
  const aqIds = withQ.sections.find((x) => x.id === sec1).questions.map((q) => q.id);
  const rs = await call('put', `/assessments/${ordAsm.id}/sections/order`, teacherToken, { sectionIds: [sec2, sec1] });
  check('đổi chỗ section của đề nháp: position đánh lại 1..n', rs.status === 200 && rs.body.data.sections.map((x) => x.id).join() === [sec2, sec1].join() && rs.body.data.sections.map((x) => x.position).join() === '1,2', JSON.stringify(rs.body).slice(0, 200));
  const rq = await call('put', `/assessments/${ordAsm.id}/sections/${sec1}/questions/order`, teacherToken, { assessmentQuestionIds: [aqIds[2], aqIds[0], aqIds[1]] });
  check('đổi thứ tự câu trong section (khóa duy nhất không vướng)', rq.status === 200 && rq.body.data.sections.find((x) => x.id === sec1).questions.map((q) => q.id).join() === [aqIds[2], aqIds[0], aqIds[1]].join());
  expect('thiếu một câu trong danh sách => 422', await call('put', `/assessments/${ordAsm.id}/sections/${sec1}/questions/order`, teacherToken, { assessmentQuestionIds: [aqIds[0], aqIds[1]] }), 422);
  expect('section trùng id => 422', await call('put', `/assessments/${ordAsm.id}/sections/order`, teacherToken, { sectionIds: [sec1, sec1] }), 422);
  expect('học viên sắp xếp đề => 403', await call('put', `/assessments/${ordAsm.id}/sections/order`, st, { sectionIds: [sec1, sec2] }), 403);
  await call('delete', `/assessments/${ordAsm.id}/sections/${sec2}`, teacherToken); // section trống không được publish: bỏ đi rồi publish
  expect('publish đề', await call('post', `/assessments/${ordAsm.id}/publish`, teacherToken), 200);
  const ordAfter = await call('put', `/assessments/${ordAsm.id}/sections/order`, teacherToken, { sectionIds: [sec1] });
  check('đề đã publish: sắp xếp => 409 ASSESSMENT_NOT_DRAFT', ordAfter.status === 409 && ordAfter.body.error.code === 'ASSESSMENT_NOT_DRAFT');

  const HD = ['i', 'ii', 'iii', 'iv'].map((v) => ({ value: v, text: `Heading ${v}` }));
  const mItem = (a, over = {}) => ({ type: 'matching', content: { prompt: `Paragraph ${a}`, responseType: 'single_choice', options: HD }, answerKey: { answer: a, acceptedAnswers: [a], gradingMethod: 'normalized_exact' }, ...over });
  const v28Grp = await call('post', '/question-groups', teacherToken, { skillCode: 'reading', title: `Smoke matching ${suffix}`, passageText: 'A ... B ...', status: 'published', questions: [mItem('i'), mItem('ii'), mItem('iii')] });
  const [g1, g2] = v28Grp.body.data.questions.map((q) => q.id);
  const gs = await call('put', `/question-groups/${v28Grp.body.data.id}/structure`, teacherToken, { questions: [{ ...mItem('iv'), questionId: g2 }, mItem('i'), { ...mItem('ii'), questionId: g1 }] });
  check('sửa cả bộ ghép nối: giữ id, thêm câu mới, bỏ câu thứ 3, vị trí theo thứ tự mảng',
    gs.status === 200 && gs.body.data.questions.length === 3 && gs.body.data.questions[0].id === g2 && gs.body.data.questions[2].id === g1 && gs.body.data.questions.map((q) => q.groupPosition).join() === '1,2,3', JSON.stringify(gs.body).slice(0, 200));
  expect('questionId của nhóm khác => 422', await call('put', `/question-groups/${v28Grp.body.data.id}/structure`, teacherToken, { questions: [{ ...mItem('i'), questionId: oq[0] }] }), 422);
  const gAsm = (await call('post', '/assessments', teacherToken, { classId: class1.id, title: `Smoke nhóm ${suffix}`, type: 'practice', maxAttempts: 1, releasePolicy: 'after_submit' })).body.data;
  const gSec = (await call('post', `/assessments/${gAsm.id}/sections`, teacherToken, { skillCode: 'reading', title: 'R' })).body.data.sections[0].id;
  await call('post', `/assessments/${gAsm.id}/sections/${gSec}/questions`, teacherToken, { questionIds: [g1, g2] });
  const dropDraft = await call('put', `/question-groups/${v28Grp.body.data.id}/structure`, teacherToken, { questions: [{ ...mItem('iv'), questionId: g2 }] });
  check('câu bị bỏ còn trong đề nháp => 409 QUESTION_GROUP_IN_DRAFT_ASSESSMENT', dropDraft.status === 409 && dropDraft.body.error.code === 'QUESTION_GROUP_IN_DRAFT_ASSESSMENT', JSON.stringify(dropDraft.body).slice(0, 200));
  expect('publish đề dùng bộ ghép nối', await call('post', `/assessments/${gAsm.id}/publish`, teacherToken), 200);
  const blocked = await call('put', `/question-groups/${v28Grp.body.data.id}/structure`, teacherToken, { questions: [{ ...mItem('iv'), questionId: g2 }, { ...mItem('ii'), questionId: g1 }] });
  check('đề đã xuất bản dùng câu => 409 QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT', blocked.status === 409 && blocked.body.error.code === 'QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT', JSON.stringify(blocked.body).slice(0, 200));

  const th1 = await call('post', `/classes/${class1.id}/discussions`, st, { title: `Smoke hỏi đáp ${suffix} 50%`, body: 'Em chưa hiểu phần map.' });
  const th2 = await call('post', `/classes/${class1.id}/discussions`, teacherToken, { title: `Thông báo ${suffix}`, body: 'Nộp bài trước thứ sáu.' });
  const idsOf = (r) => (r.body?.data ?? []).map((x) => x.id);
  check('?q= khớp tiêu đề (ký tự % là chữ thường)', idsOf(await call('get', `/classes/${class1.id}/discussions?q=${encodeURIComponent(`${suffix} 50%`)}`, st)).join() === String(th1.body.data.id));
  check('?q= khớp nội dung', idsOf(await call('get', `/classes/${class1.id}/discussions?q=${encodeURIComponent('thứ sáu')}`, st)).includes(th2.body.data.id));
  const mineRes = await call('get', `/classes/${class1.id}/discussions?mine=true`, st);
  check('?mine=true chỉ trả bài của chính người gọi, total khớp', mineRes.status === 200 && idsOf(mineRes).includes(th1.body.data.id) && !idsOf(mineRes).includes(th2.body.data.id) && mineRes.body.pagination.totalItems === idsOf(mineRes).length);
  expect('?mine=yes => 422', await call('get', `/classes/${class1.id}/discussions?mine=yes`, st), 422);

  console.log(`\nKết quả: ${passed} đạt, ${failed} lỗi.`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('Smoke test lỗi:', e.message); process.exit(1); });
