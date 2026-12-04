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

  console.log(`\nKết quả: ${passed} đạt, ${failed} lỗi.`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('Smoke test lỗi:', e.message); process.exit(1); });
