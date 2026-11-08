'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildWorld } = require('./helpers/world');
const { request, bearer, closeAllPools, login } = require('./helpers/testApp');
const { loadConfig } = require('../src/config/env');
const { sanitizeDisplayName } = require('../src/utils/fileTypes');
const { createLocalStorage } = require('../src/modules/files/localStorage');
const { signFileUrlToken } = require('../src/utils/fileUrlToken');
const { signAccessToken } = require('../src/utils/tokens');
const jwt = require('jsonwebtoken');

test.after(closeAllPools);

const fx = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));

// Gửi multipart: buf là Buffer, filename là tên client khai báo (có thể là tên giả mạo).
const upload = (w, token, buf, filename, purpose = 'lesson_resource') =>
  request(w.app).post('/api/v1/files').set(bearer(token)).field('purpose', purpose).attach('file', buf, { filename });

const tmpEntries = (w) => fs.readdirSync(w.storage.tmpDir);
const diskFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()) : []);

// ============================================================================================
// A. UPLOAD: quyền theo vai trò/mục đích, kiểm tra loại tệp bằng NỘI DUNG
// ============================================================================================
test('Upload hợp lệ: 201, MIME do hệ thống quyết định, tên lưu trên đĩa do hệ thống sinh, không lộ đường dẫn', async () => {
  const w = await buildWorld();
  const res = await upload(w, w.tokens.teacherA, fx('sample.docx'), 'Giáo trình tuần 1.docx');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const f = res.body.data;
  assert.equal(f.originalName, 'Giáo trình tuần 1.docx', 'giữ nguyên tên tiếng Việt (UTF-8)');
  assert.equal(f.mimeType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(f.accessLevel, 'private');
  assert.equal(f.sizeBytes, fx('sample.docx').length);
  const text = JSON.stringify(res.body);
  for (const leak of ['storageKey', 'storage_key', 'files/', w.storage.root, 'sha256']) assert.ok(!text.includes(leak), `không được lộ "${leak}"`);

  // Trên đĩa: nằm trong files/YYYY/MM/<uuid>.docx, KHÔNG chứa tên client; thư mục tạm sạch.
  const stored = await w.repos.fileRepo.findById(f.id);
  assert.match(stored.storageKey, /^files\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.docx$/);
  assert.ok(fs.existsSync(path.join(w.storage.root, stored.storageKey)));
  assert.deepEqual(tmpEntries(w), []);
  assert.equal(stored.sha256, crypto.createHash('sha256').update(fx('sample.docx')).digest('hex'));
});

test('Tên tệp độc hại chỉ ảnh hưởng tên hiển thị: bị bỏ thư mục, ký tự đảo chiều, ký tự điều khiển', async () => {
  const w = await buildWorld();
  const res = await upload(w, w.tokens.teacherA, fx('sample.pdf'), '../../etc/passwd/bài\u202Egpj.pdf');
  assert.equal(res.status, 201);
  assert.ok(!/[\u202e/\\]/.test(res.body.data.originalName), res.body.data.originalName);
  assert.ok(res.body.data.originalName.endsWith('.pdf'));
  const stored = await w.repos.fileRepo.findById(res.body.data.id);
  assert.ok(!stored.storageKey.includes('passwd'));
  assert.deepEqual(diskFiles(path.join(w.storage.root, '..')).filter((e) => e.name === 'passwd'), []);
  assert.equal(sanitizeDisplayName('..\\..\\a.b', 'pdf'), 'a.b');
  assert.equal(sanitizeDisplayName('.htaccess', 'pdf'), 'htaccess');
  assert.equal(sanitizeDisplayName('  \u0000\u0007  ', 'pdf'), 'file.pdf');
  const long = sanitizeDisplayName(`${'x'.repeat(400)}.docx`, 'docx');
  assert.ok(long.length <= 200 && long.endsWith('.docx'));
});

test('Ma trận vai trò x mục đích: chỉ đúng vai trò mới tải lên được', async () => {
  const w = await buildWorld();
  const T = w.tokens;
  const cases = [
    // [token, tệp, tên, purpose, status mong đợi]
    ['teacherA', 'sample.pdf', 'a.pdf', 'lesson_resource', 201],
    ['admin', 'sample.pdf', 'a.pdf', 'lesson_resource', 201],
    ['student1', 'sample.pdf', 'a.pdf', 'lesson_resource', 403],
    ['student1', 'sample.pdf', 'bai-nop.pdf', 'submission', 201],
    ['student1', 'sample.mp3', 'noi.mp3', 'submission', 201],
    ['teacherA', 'sample.pdf', 'a.pdf', 'submission', 403],
    ['admin', 'sample.pdf', 'a.pdf', 'submission', 403],
    ['student1', 'sample.pdf', 'a.pdf', 'feedback', 403],
    ['teacherA', 'sample.docx', 'nx.docx', 'feedback', 201],
    ['teacherA', 'sample.mp3', 'nghe.mp3', 'listening_audio', 201],
    ['teacherA', 'sample.pdf', 'nghe.pdf', 'listening_audio', 415],
    ['admin', 'sample.xlsx', 'cau-hoi.xlsx', 'import', 201],
    ['student1', 'sample.xlsx', 'cau-hoi.xlsx', 'import', 403],
    ['teacherA', 'sample.pdf', 'cau-hoi.pdf', 'import', 415],
    ['manager', 'sample.pdf', 'a.pdf', 'lesson_resource', 403],
  ];
  for (const [who, file, name, purpose, expected] of cases) {
    const res = await upload(w, T[who], fx(file), name, purpose);
    assert.equal(res.status, expected, `${who} ${purpose} ${name}: ${JSON.stringify(res.body.error ?? '')}`);
  }
  assert.equal((await request(w.app).post('/api/v1/files').field('purpose', 'lesson_resource').attach('file', fx('sample.pdf'), 'a.pdf')).status, 401);
  assert.equal((await upload(w, T.teacherA, fx('sample.pdf'), 'a.pdf', 'other')).status, 422, "'other' không tải lên được qua API");
  assert.deepEqual(tmpEntries(w), [], 'mọi nhánh lỗi đều xóa tệp tạm');
});

test('Chặn tệp sai loại: đuôi ngoài danh sách, giả mạo đuôi, đuôi và nội dung không khớp, HTML, rỗng', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const bad = [
    ['png không nằm trong danh sách', fx('sample.png'), 'anh.png'],
    ['html', fx('page.html'), 'trang.html'],
    ['html giả đuôi pdf', fx('page.html'), 'trang.pdf'],
    ['exe giả đuôi pdf', fx('fake-executable.bin'), 'bai-giang.pdf'],
    ['exe giả đuôi docx', fx('fake-executable.bin'), 'bai-giang.docx'],
    ['pdf giả đuôi docx', fx('sample.pdf'), 'bai.docx'],
    ['docx giả đuôi pdf', fx('sample.docx'), 'bai.pdf'],
    ['mp3 giả đuôi mp4', fx('sample.mp3'), 'video.mp4'],
    ['không có đuôi', fx('sample.pdf'), 'taptin'],
    ['đuôi kép .pdf.exe', fx('sample.pdf'), 'bai.pdf.exe'],
  ];
  for (const [label, buf, name] of bad) {
    const res = await upload(w, t, buf, name);
    assert.equal(res.status, 415, `${label}: ${res.status} ${JSON.stringify(res.body.error ?? '')}`);
    assert.equal(res.body.error.code, 'FILE_TYPE_NOT_ALLOWED', label);
  }
  const empty = await upload(w, t, Buffer.alloc(0), 'rong.pdf');
  assert.ok([415, 422].includes(empty.status), `tệp rỗng bị từ chối (nhận ${empty.status})`);
  assert.equal((await w.repos.fileRepo.list({ uploaderId: null, page: 1, pageSize: 50 })).total, 0, 'không có bản ghi nào được tạo');
  assert.deepEqual(diskFiles(path.join(w.storage.root, 'files')), [], 'không có tệp nào được lưu');
  assert.deepEqual(tmpEntries(w), []);
});

test('Hỗ trợ đủ các loại: pdf, doc, docx, xlsx, mp3, wav, mp4, webm', async () => {
  const w = await buildWorld();
  for (const [file, name] of [['sample.pdf', 'a.pdf'], ['sample.doc', 'a.doc'], ['sample.docx', 'a.docx'], ['sample.xlsx', 'a.xlsx'],
    ['sample.mp3', 'a.mp3'], ['sample.wav', 'a.wav'], ['sample.mp4', 'a.mp4'], ['sample.webm', 'a.webm']]) {
    const res = await upload(w, w.tokens.teacherA, fx(file), name);
    assert.equal(res.status, 201, `${name}: ${JSON.stringify(res.body.error ?? '')}`);
  }
});

test('Tệp quá dung lượng => 413 FILE_TOO_LARGE và không để lại tệp tạm', async () => {
  const w = await buildWorld({ env: { MAX_UPLOAD_SIZE_MB: '1' } });
  const big = Buffer.concat([fx('sample.pdf'), Buffer.alloc(1.5 * 1024 * 1024)]);
  const res = await upload(w, w.tokens.teacherA, big, 'lon.pdf');
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'FILE_TOO_LARGE');
  assert.deepEqual(tmpEntries(w), []);
  assert.equal((await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'nho.pdf')).status, 201);
});

test('Request sai định dạng: thiếu tệp, sai tên field, nhiều tệp, purpose sai, không phải multipart => 422', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const post = () => request(w.app).post('/api/v1/files').set(bearer(t));
  assert.equal((await post().field('purpose', 'lesson_resource')).status, 422, 'thiếu tệp');
  assert.equal((await post().field('purpose', 'lesson_resource').attach('document', fx('sample.pdf'), 'a.pdf')).status, 422, 'sai tên field');
  assert.equal((await post().field('purpose', 'lesson_resource').attach('file', fx('sample.pdf'), 'a.pdf').attach('file', fx('sample.pdf'), 'b.pdf')).status, 422, 'nhiều tệp');
  assert.equal((await post().attach('file', fx('sample.pdf'), 'a.pdf')).status, 422, 'thiếu purpose');
  assert.equal((await post().field('purpose', 'hack').attach('file', fx('sample.pdf'), 'a.pdf')).status, 422, 'purpose sai');
  assert.equal((await post().send({ purpose: 'lesson_resource' })).status, 422, 'JSON thay vì multipart');
  assert.deepEqual(tmpEntries(w), []);
});

test('Cấu hình: ALLOWED_FILE_TYPES chứa loại không kiểm chứng được (html/svg/exe) làm khởi động thất bại', () => {
  const base = { JWT_ACCESS_SECRET: 'x'.repeat(40) };
  assert.throws(() => loadConfig({ ...base, ALLOWED_FILE_TYPES: 'pdf,html' }), /html/);
  assert.throws(() => loadConfig({ ...base, ALLOWED_FILE_TYPES: 'svg' }), /svg/);
  assert.doesNotThrow(() => loadConfig({ ...base, ALLOWED_FILE_TYPES: 'pdf,docx' }));
});

// ============================================================================================
// B. TẢI XUỐNG & PHÁT (Range)
// ============================================================================================
test('Tải xuống: nội dung đúng, header an toàn, tài liệu luôn là attachment', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'Tài liệu.pdf')).body.data;
  const res = await request(w.app).get(`/api/v1/files/${f.id}/download`).set(bearer(w.tokens.teacherA)).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, fx('sample.pdf'));
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.match(res.headers['content-disposition'], /^attachment;/);
  assert.match(res.headers['content-disposition'], /filename\*=UTF-8''/i, 'tên tiếng Việt được mã hóa đúng chuẩn');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['content-security-policy'], /sandbox/);
  assert.match(res.headers['cache-control'], /private/);
});

test('Audio phát inline và hỗ trợ HTTP Range (tua được); Range sai => 416', async () => {
  const w = await buildWorld();
  const mp3 = fx('sample.mp3');
  const f = (await upload(w, w.tokens.teacherA, mp3, 'nghe.mp3', 'listening_audio')).body.data;
  const get = () => request(w.app).get(`/api/v1/files/${f.id}/download`).set(bearer(w.tokens.teacherA));
  const full = await get();
  assert.match(full.headers['content-disposition'], /^inline;/);
  assert.equal(full.headers['content-type'], 'audio/mpeg');
  assert.equal(full.headers['accept-ranges'], 'bytes');
  const part = await get().set('Range', 'bytes=10-99');
  assert.equal(part.status, 206);
  assert.equal(part.headers['content-range'], `bytes 10-99/${mp3.length}`);
  assert.equal(part.headers['content-length'], '90');
  assert.equal((await get().set('Range', `bytes=${mp3.length + 100}-`)).status, 416);
  assert.match((await get().query({ download: '1' })).headers['content-disposition'], /^attachment;/, '?download=1 ép tải xuống');
});

test('Quyền tải: chủ tệp/Admin/Manager được; người khác 403; chưa đăng nhập 401; tệp không tồn tại 404', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.student1, fx('sample.pdf'), 'bai-nop.pdf', 'submission')).body.data;
  const dl = (t) => request(w.app).get(`/api/v1/files/${f.id}/download`).set(t ? bearer(t) : {});
  assert.equal((await dl(w.tokens.student1)).status, 200);
  assert.equal((await dl(w.tokens.admin)).status, 200);
  assert.equal((await dl(w.tokens.manager)).status, 200);
  assert.equal((await dl(w.tokens.student2)).status, 403, 'học viên khác không xem được bài nộp');
  assert.equal((await dl(w.tokens.teacherA)).status, 403, 'giáo viên chưa có quan hệ hợp lệ => từ chối (mặc định deny)');
  assert.equal((await dl(null)).status, 401);
  assert.equal((await request(w.app).get('/api/v1/files/99999/download').set(bearer(w.tokens.admin))).status, 404);
  assert.equal((await request(w.app).get('/api/v1/files/abc/download').set(bearer(w.tokens.admin))).status, 422);
  // Metadata cũng theo cùng quy tắc
  assert.equal((await request(w.app).get(`/api/v1/files/${f.id}`).set(bearer(w.tokens.student2))).status, 403);
  assert.equal((await request(w.app).get(`/api/v1/files/${f.id}`).set(bearer(w.tokens.student1))).body.data.id, f.id);
});

test('Storage chặn path traversal và khóa nằm ngoài thư mục gốc', async () => {
  const w = await buildWorld();
  const storage = createLocalStorage({ rootDir: w.storage.root });
  const noop = {};
  for (const key of ['../x.pdf', '../../etc/passwd', '/etc/passwd', 'files/../../x', '', 'a\0b', '_tmp/abc']) {
    assert.throws(() => storage.serve({ set() {}, sendFile() {} }, key, { filename: 'x', contentType: 'x' }, noop), /Invalid|escapes|temp/, `key "${key}"`);
    await assert.rejects(() => storage.moveIn('/nonexistent', key), /Invalid|escapes|temp/, `moveIn "${key}"`);
  }
  assert.equal(await storage.exists('../../etc/passwd'), false);
});

test('Dọn tệp tạm bị bỏ quên: chỉ xóa tệp cũ', async () => {
  const w = await buildWorld();
  const oldF = path.join(w.storage.tmpDir, 'old'); const newF = path.join(w.storage.tmpDir, 'new');
  fs.writeFileSync(oldF, 'x'); fs.writeFileSync(newF, 'y');
  const past = new Date(Date.now() - 3 * 86400 * 1000); fs.utimesSync(oldF, past, past);
  assert.equal(await w.storage.cleanupTemp(24 * 3600 * 1000), 1);
  assert.ok(!fs.existsSync(oldF)); assert.ok(fs.existsSync(newF));
});

// ============================================================================================
// C. GẮN TỆP VÀO BÀI HỌC & QUYỀN THEO LỚP
// ============================================================================================
async function lessonWithFile(w, { published = true, file = 'sample.pdf', name = 'tai-lieu.pdf', type = 'document' } = {}) {
  const lesson = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Bài có tệp', status: published ? 'published' : 'draft' }));
  const f = (await upload(w, w.tokens.teacherA, fx(file), name)).body.data;
  const resource = await w.call('post', `/lessons/${lesson.id}/resources`, w.tokens.teacherA, { type, title: 'Tài liệu', fileId: f.id });
  return { lesson, f, resource };
}
const download = (w, id, token) => request(w.app).get(`/api/v1/files/${id}/download`).set(bearer(token));

test('Tệp gắn vào bài học: học viên đã ghi danh tải được; người ngoài lớp/giáo viên khóa khác thì không', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'tai-lieu.pdf')).body.data;
  assert.equal((await download(w, f.id, w.tokens.student1)).status, 403, 'chưa gắn vào bài học => private');

  const lesson = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Bài 1', status: 'published' }));
  const attached = await w.call('post', `/lessons/${lesson.id}/resources`, w.tokens.teacherA, { type: 'document', title: 'Tài liệu', fileId: f.id });
  assert.equal(attached.status, 201, JSON.stringify(attached.body));
  assert.equal(attached.body.data.fileId, f.id);
  assert.equal(attached.body.data.file.originalName, 'tai-lieu.pdf');
  assert.equal(attached.body.data.externalUrl, null);
  assert.equal((await w.call('get', `/files/${f.id}`, w.tokens.teacherA)).body.data.accessLevel, 'class', 'tự nâng lên class');

  assert.equal((await download(w, f.id, w.tokens.student1)).status, 200, 'học viên đã ghi danh');
  assert.equal((await download(w, f.id, w.tokens.student2)).status, 403, 'học viên chưa ghi danh');
  assert.equal((await download(w, f.id, w.tokens.teacherB)).status, 403, 'giáo viên không dạy khóa học này');
  // Giáo viên B được phân công dạy lớp thuộc khóa học A thì tải được
  await w.ok(w.call('post', `/classes/${w.classA.id}/teachers`, w.tokens.admin, { teacherId: w.users.teacherB.userId }));
  assert.equal((await download(w, f.id, w.tokens.teacherB)).status, 200);
  // Chi tiết bài học trả kèm thông tin tệp
  const detail = (await w.call('get', `/lessons/${lesson.id}`, w.tokens.student1)).body.data;
  assert.equal(detail.resources[0].file.id, f.id);
});

test('Bài học còn NHÁP thì học viên chưa tải được tệp; publish xong tải được; rút khỏi lớp thì mất quyền', async () => {
  const w = await buildWorld();
  const { lesson, f } = await lessonWithFile(w, { published: false });
  assert.equal((await download(w, f.id, w.tokens.student1)).status, 403);
  assert.equal((await download(w, f.id, w.tokens.teacherA)).status, 200);
  await w.ok(w.call('patch', `/lessons/${lesson.id}`, w.tokens.teacherA, { status: 'published' }), 200);
  assert.equal((await download(w, f.id, w.tokens.student1)).status, 200);
  const enr = (await w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.admin)).body.data[0];
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enr.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await download(w, f.id, w.tokens.student1)).status, 403);
});

test('Quy tắc gắn tệp: chỉ tệp của mình, đúng mục đích, đúng loại; không gắn được tệp nộp bài của học viên', async () => {
  const w = await buildWorld();
  const lesson = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Bài 1', status: 'published' }));
  const lessonB = await w.ok(w.call('post', `/courses/${w.courseB.id}/lessons`, w.tokens.teacherB, { title: 'Bài B', status: 'published' }));
  const attach = (token, lessonId, body) => w.call('post', `/lessons/${lessonId}/resources`, token, { title: 'x', ...body });

  const pdfA = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'a.pdf')).body.data;
  const mp4A = (await upload(w, w.tokens.teacherA, fx('sample.mp4'), 'a.mp4')).body.data;
  const submission = (await upload(w, w.tokens.student1, fx('sample.pdf'), 'nop.pdf', 'submission')).body.data;
  const feedback = (await upload(w, w.tokens.teacherA, fx('sample.docx'), 'nx.docx', 'feedback')).body.data;

  assert.equal((await attach(w.tokens.teacherB, lessonB.id, { type: 'document', fileId: pdfA.id })).status, 403, 'tệp của giáo viên khác');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: submission.id })).status, 403, 'tệp nộp bài của học viên (không phải của mình)');
  assert.equal((await attach(w.tokens.admin, lesson.id, { type: 'document', fileId: submission.id })).status, 422, 'Admin cũng không gắn tệp nộp bài (sai purpose)');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: feedback.id })).status, 422, 'purpose feedback không gắn vào bài học');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'video', fileId: pdfA.id })).status, 422, 'loại video nhưng tệp là pdf');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: mp4A.id })).status, 422, 'loại document nhưng tệp là mp4');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'link', fileId: pdfA.id })).status, 422, 'link không dùng fileId');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: 99999 })).status, 422, 'tệp không tồn tại');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: pdfA.id, externalUrl: 'https://a.co' })).status, 422, 'cả hai nguồn');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document' })).status, 422, 'không có nguồn nào');
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'video', fileId: mp4A.id })).status, 201);
  assert.equal((await attach(w.tokens.teacherA, lesson.id, { type: 'document', fileId: pdfA.id })).status, 201);
  assert.equal((await w.call('get', `/files/${submission.id}`, w.tokens.student1)).body.data.accessLevel, 'private', 'bài nộp vẫn private');
});

// ============================================================================================
// D. URL CÓ CHỮ KÝ (cho <audio>/<video>)
// ============================================================================================
test('URL có chữ ký: phát được không cần header Authorization, hỗ trợ Range, CORP cross-origin', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.mp3'), 'nghe.mp3', 'listening_audio')).body.data;
  const issued = await w.call('post', `/files/${f.id}/access-url`, w.tokens.teacherA);
  assert.equal(issued.status, 200);
  assert.equal(issued.body.data.expiresInSeconds, w.config.upload.urlTtlSeconds);
  const { url } = issued.body.data;
  assert.match(url, new RegExp(`^/api/v1/files/${f.id}/content\\?token=`));

  const res = await request(w.app).get(url); // KHÔNG có Authorization
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'audio/mpeg');
  assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.equal((await request(w.app).get(url).set('Range', 'bytes=0-9')).status, 206);
  // Log truy cập không chứa token (logger chỉ ghi path, bỏ query)
});

test('URL có chữ ký: cấp theo quyền; token giả/sai file/hết hạn/loại khác đều bị từ chối', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'a.pdf')).body.data;
  const g = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'b.pdf')).body.data;
  assert.equal((await w.call('post', `/files/${f.id}/access-url`, w.tokens.student2)).status, 403, 'không có quyền thì không được cấp URL');
  assert.equal((await w.call('post', `/files/${f.id}/access-url`, null)).status, 401);

  const url = (await w.call('post', `/files/${f.id}/access-url`, w.tokens.teacherA)).body.data.url;
  const token = new URL(url, 'http://x').searchParams.get('token');
  const content = (id, t) => request(w.app).get(`/api/v1/files/${id}/content`).query({ token: t });
  assert.equal((await content(f.id, token)).status, 200);
  assert.equal((await content(g.id, token)).status, 401, 'token của tệp này không dùng cho tệp khác');
  assert.equal((await content(f.id, `${token}x`)).status, 401, 'chữ ký sai');
  assert.equal((await content(f.id, 'abc.def.ghi-not-a-real-token')).status, 401);
  assert.equal((await request(w.app).get(`/api/v1/files/${f.id}/content`)).status, 422, 'thiếu token');

  const expired = signFileUrlToken({ fileId: f.id, userId: w.users.teacherA.userId }, w.config.auth, -10);
  assert.equal((await content(f.id, expired)).status, 401, 'hết hạn');

  // Hai loại token không dùng lẫn: access token không mở được tệp; token tệp không đăng nhập được.
  const access = signAccessToken({ userId: w.users.teacherA.userId, role: 'teacher' }, w.config.auth);
  assert.equal((await content(f.id, access)).status, 401, 'access token không dùng làm token tệp');
  assert.equal((await request(w.app).get('/api/v1/auth/me').set(bearer(token))).status, 401, 'token tệp không dùng làm access token');
});

test('Khóa ký token tệp tách biệt với JWT_ACCESS_SECRET: token tự ký bằng secret chính bị từ chối', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'a.pdf')).body.data;
  // Kẻ tấn công (hoặc một bug) ký token đúng định dạng nhưng bằng khóa của access token.
  const forged = jwt.sign({ fid: f.id }, w.config.auth.accessSecret, { algorithm: 'HS256', subject: String(w.users.teacherA.userId), audience: 'file-url', expiresIn: 300 });
  assert.equal((await request(w.app).get(`/api/v1/files/${f.id}/content`).query({ token: forged })).status, 401);
});

test('URL có chữ ký kiểm tra LẠI quyền khi dùng: khóa tài khoản hoặc mất quyền thì URL cũ vô hiệu', async () => {
  const w = await buildWorld();
  const { f } = await lessonWithFile(w);
  const url = (await w.call('post', `/files/${f.id}/access-url`, w.tokens.student1)).body.data.url;
  assert.equal((await request(w.app).get(url)).status, 200);
  const enr = (await w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.admin)).body.data[0];
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enr.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await request(w.app).get(url)).status, 403, 'rút khỏi lớp => URL đã cấp không còn tác dụng');

  const url2 = (await w.call('post', `/files/${f.id}/access-url`, w.tokens.teacherA)).body.data.url;
  await w.ok(w.call('patch', `/users/${w.users.teacherA.userId}/status`, w.tokens.admin, { status: 'locked' }), 200);
  assert.equal((await request(w.app).get(url2)).status, 401, 'tài khoản bị khóa');
});

// ============================================================================================
// E. XÓA, DANH SÁCH, AUDIT
// ============================================================================================
test('Xóa tệp: chủ tệp/Admin xóa được tệp chưa dùng (xóa cả nội dung); tệp đang dùng => 409; người khác 403', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'a.pdf')).body.data;
  const key = (await w.repos.fileRepo.findById(f.id)).storageKey;
  assert.equal((await w.call('delete', `/files/${f.id}`, w.tokens.teacherB)).status, 403);
  assert.equal((await w.call('delete', `/files/${f.id}`, w.tokens.student1)).status, 403);
  assert.equal((await w.call('delete', `/files/${f.id}`, null)).status, 401);
  assert.equal((await w.call('delete', `/files/${f.id}`, w.tokens.teacherA)).status, 204);
  assert.ok(!fs.existsSync(path.join(w.storage.root, key)), 'nội dung trên đĩa đã bị xóa');
  assert.equal((await download(w, f.id, w.tokens.admin)).status, 404, 'tệp đã xóa => 404 kể cả Admin');
  assert.equal((await w.call('delete', `/files/${f.id}`, w.tokens.teacherA)).status, 404);

  const { f: used } = await lessonWithFile(w);
  const res = await w.call('delete', `/files/${used.id}`, w.tokens.teacherA);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'FILE_IN_USE');
  assert.equal((await download(w, used.id, w.tokens.teacherA)).status, 200, 'vẫn còn nguyên');

  const other = (await upload(w, w.tokens.teacherB, fx('sample.pdf'), 'b.pdf')).body.data;
  assert.equal((await w.call('delete', `/files/${other.id}`, w.tokens.admin)).status, 204, 'Admin xóa được tệp của người khác');
});

test('Danh sách tệp: người dùng chỉ thấy tệp của mình, Admin thấy tất cả; lọc theo purpose; phân trang', async () => {
  const w = await buildWorld();
  await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'a1.pdf');
  await upload(w, w.tokens.teacherA, fx('sample.mp3'), 'a2.mp3', 'listening_audio');
  await upload(w, w.tokens.teacherB, fx('sample.pdf'), 'b1.pdf');
  await upload(w, w.tokens.student1, fx('sample.pdf'), 's1.pdf', 'submission');
  const mine = await w.call('get', '/files', w.tokens.teacherA);
  assert.deepEqual(mine.body.data.map((x) => x.originalName).sort(), ['a1.pdf', 'a2.mp3']);
  assert.equal(mine.body.pagination.totalItems, 2);
  assert.equal((await w.call('get', '/files?purpose=listening_audio', w.tokens.teacherA)).body.data.length, 1);
  assert.equal((await w.call('get', '/files', w.tokens.admin)).body.pagination.totalItems, 4);
  assert.equal((await w.call('get', '/files?pageSize=2&page=2', w.tokens.admin)).body.data.length, 2);
  assert.equal((await w.call('get', '/files', w.tokens.manager)).body.data.length, 0, 'Manager không tải lên nên danh sách của mình rỗng');
  assert.equal((await w.call('get', '/files?purpose=hack', w.tokens.admin)).status, 422);
});

test('Audit ghi upload/xóa tệp, không chứa tên tệp hay nội dung', async () => {
  const w = await buildWorld();
  const f = (await upload(w, w.tokens.teacherA, fx('sample.pdf'), 'bi-mat.pdf')).body.data;
  await w.call('delete', `/files/${f.id}`, w.tokens.teacherA);
  const audits = await w.audits();
  const actions = audits.map((a) => a.action);
  assert.ok(actions.includes('file.upload') && actions.includes('file.delete'));
  assert.ok(!JSON.stringify(audits).includes('bi-mat'));
});
