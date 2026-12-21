'use strict';
/**
 * M12 phần 2: Import học viên từ Excel (tạo tài khoản + ghi danh hàng loạt). Chạy trên bản giả lập và MySQL thật (TEST_DB=1).
 *
 * Bảo vệ: chỉ Admin · kiểm tra TOÀN BỘ trước khi ghi ("một dòng sai thì không tạo gì") · báo lỗi theo dòng/cột ·
 * import lại không tạo trùng và KHÔNG đổi mật khẩu/hồ sơ tài khoản có sẵn · mật khẩu tạm chỉ ở response (không vào DB thô, job, audit) ·
 * sĩ số lớp được tôn trọng kể cả khi hai lần import chạy đồng thời · chống chèn công thức/zip bomb dùng lại từ phần 1.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools, request, bearer, TEST_PASSWORD, login } = require('./helpers/testApp');
const { world } = require('./helpers/attemptKit');
const { makeXlsx, parts, repack } = require('./helpers/xlsxKit');
const { readWorkbook } = require('../src/modules/importExport/safeXlsx');
const { parseStudentWorkbook, INPUT_COLUMNS, MAX_STUDENT_ROWS } = require('../src/modules/importExport/studentExcel');

test.after(closeAllPools);

const HEADER = ['email', 'fullName', 'phone', 'classCode'];
const studentsFile = (rows, header = HEADER) => makeXlsx({ Students: [header, ...rows] });
const tok = (w, who) => w.tokens[who];

async function fileOf(w, who, buf, purpose = 'import') {
  const res = await request(w.app).post('/api/v1/files').set(bearer(tok(w, who))).field('purpose', purpose).attach('file', buf, { filename: 'students.xlsx' });
  assert.equal(res.status, 201, `upload: ${JSON.stringify(res.body)}`);
  return res.body.data.id;
}
const importAs = async (w, who, buf, extra = {}) => w.call('post', '/users/import', tok(w, who), { fileId: await fileOf(w, 'admin', buf), ...extra });
const roster = async (w, classId) => (await w.call('get', `/classes/${classId}/enrollments?pageSize=100`, tok(w, 'admin'))).body.data;
const detailsOf = (res) => res.body.error.details.map((d) => `${d.row}:${d.field}`);
const loginAs = (w, email, pw) => login(w.app, email, pw);

// ============================================================================================
test('Import thành công: tạo tài khoản mới + ghi danh; tài khoản có sẵn chỉ được ghi danh, KHÔNG đổi mật khẩu/hồ sơ', async () => {
  const w = await world();
  const res = await importAs(w, 'admin', await studentsFile([
    ['New.One@X.co', 'Nguyễn Một', '0901 234 567', 'class-a'],      // email viết hoa/thường lẫn lộn, mã lớp viết thường
    ['new.two@x.co', 'Trần Hai', null, null],                       // chỉ tạo tài khoản, chưa vào lớp
    ['student1@x.co', 'TÊN KHÁC KHÔNG ĐƯỢC GHI ĐÈ', null, 'CLASS-B'], // học viên có sẵn: chỉ ghi danh thêm lớp B
  ]));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(res.headers['cache-control'], /no-store/, 'response có mật khẩu tạm: cấm cache');
  const d = res.body.data;
  assert.deepEqual([d.status, d.type, d.totalRows, d.errorCount], ['completed', 'students', 3, 0]);
  assert.deepEqual(d.summary, { usersCreated: 2, usersExisting: 1, enrollmentsCreated: 2, enrollmentsSkipped: 0 });

  const by = Object.fromEntries(d.accounts.map((a) => [a.email, a]));
  assert.deepEqual(Object.keys(by).sort(), ['new.one@x.co', 'new.two@x.co', 'student1@x.co'], 'email được chuẩn hóa chữ thường');
  assert.equal(by['new.one@x.co'].created, true);
  assert.equal(by['new.one@x.co'].enrollment, 'created');
  assert.equal(by['new.two@x.co'].enrollment, null);
  assert.equal(by['student1@x.co'].created, false);
  assert.equal(by['student1@x.co'].temporaryPassword, null, 'tài khoản có sẵn không có mật khẩu mới');
  const pw1 = by['new.one@x.co'].temporaryPassword; const pw2 = by['new.two@x.co'].temporaryPassword;
  assert.match(pw1, /^[A-Za-z0-9]{14}$/); assert.notEqual(pw1, pw2, 'mỗi tài khoản một mật khẩu khác nhau');

  // Mật khẩu tạm đăng nhập được, đúng vai trò student, và hồ sơ đúng như tệp.
  const l = await loginAs(w, 'new.one@x.co', pw1);
  assert.equal(l.res.status, 200);
  assert.equal(l.res.body.data.user.role, 'student');
  assert.equal(l.res.body.data.user.fullName, 'Nguyễn Một');
  assert.equal(l.res.body.data.user.phone, '0901 234 567');
  assert.equal((await loginAs(w, 'new.two@x.co', pw2)).res.status, 200);

  // Tài khoản có sẵn: mật khẩu cũ vẫn dùng được, tên không bị ghi đè.
  const old = await loginAs(w, 'student1@x.co', TEST_PASSWORD);
  assert.equal(old.res.status, 200);
  assert.notEqual(old.res.body.data.user.fullName, 'TÊN KHÁC KHÔNG ĐƯỢC GHI ĐÈ');

  // Ghi danh đúng lớp.
  assert.ok((await roster(w, w.classA.id)).some((e) => e.student.email === 'new.one@x.co' && e.status === 'active'));
  assert.ok((await roster(w, w.classB.id)).some((e) => e.student.email === 'student1@x.co' && e.status === 'active'));
  assert.ok(!(await roster(w, w.classA.id)).some((e) => e.student.email === 'new.two@x.co'));
});

test('Mật khẩu tạm KHÔNG nằm trong DB (chỉ hash), lịch sử import, audit; audit chỉ ghi số liệu', async () => {
  const w = await world();
  const res = await importAs(w, 'admin', await studentsFile([['a1@x.co', 'A Một', null, 'CLASS-A'], ['a2@x.co', 'A Hai', null, null]]));
  assert.equal(res.status, 201);
  const pws = res.body.data.accounts.map((a) => a.temporaryPassword);
  const stored = await w.repos.userRepo.findByEmail('a1@x.co');
  assert.match(stored.passwordHash, /^\$2[aby]\$/);
  const jobs = await w.call('get', '/imports?type=students', tok(w, 'admin'));
  assert.equal(jobs.status, 200);
  assert.equal(jobs.body.data.length, 1);
  const job = await w.call('get', `/imports/${res.body.data.id}`, tok(w, 'admin'));
  const audits = JSON.stringify(await w.audits());
  for (const pw of pws) {
    assert.ok(!JSON.stringify(jobs.body).includes(pw) && !JSON.stringify(job.body).includes(pw), 'job không chứa mật khẩu');
    assert.ok(!audits.includes(pw), 'audit không chứa mật khẩu');
  }
  assert.ok(!audits.includes('a1@x.co'), 'audit không chứa email học viên');
  const log = (await w.audits()).filter((a) => a.action === 'import.students');
  assert.equal(log.length, 1);
});

test('Import lại cùng tệp không tạo trùng, không đổi mật khẩu đã cấp và không ghi danh lặp', async () => {
  const w = await world();
  const buf = await studentsFile([['r1@x.co', 'R Một', null, 'CLASS-A'], ['r2@x.co', 'R Hai', null, 'CLASS-A']]);
  const first = await importAs(w, 'admin', buf);
  assert.equal(first.status, 201);
  const pw = first.body.data.accounts[0].temporaryPassword;

  const again = await importAs(w, 'admin', buf);
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.deepEqual(again.body.data.summary, { usersCreated: 0, usersExisting: 2, enrollmentsCreated: 0, enrollmentsSkipped: 2 });
  assert.ok(again.body.data.accounts.every((a) => a.created === false && a.temporaryPassword === null));
  assert.equal((await loginAs(w, 'r1@x.co', pw)).res.status, 200, 'mật khẩu cấp lần đầu vẫn dùng được');
  assert.equal((await roster(w, w.classA.id)).filter((e) => e.student.email.startsWith('r')).length, 2, 'không ghi danh trùng');
});

test('Chạy thử (dryRun): báo kế hoạch, KHÔNG tạo tài khoản, ghi danh hay job', async () => {
  const w = await world();
  const res = await importAs(w, 'admin', await studentsFile([['d1@x.co', 'D Một', null, 'CLASS-A']]), { dryRun: true });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.data.dryRun, res.body.data.valid, res.body.data.errorCount], [true, true, 0]);
  assert.deepEqual(res.body.data.summary, { usersCreated: 1, usersExisting: 0, enrollmentsCreated: 1, enrollmentsSkipped: 0 });
  assert.ok(!JSON.stringify(res.body).includes('temporaryPassword'), 'chạy thử không sinh mật khẩu');
  assert.equal(await w.repos.userRepo.findByEmail('d1@x.co'), null);
  assert.equal((await w.call('get', '/imports?type=students', tok(w, 'admin'))).body.data.length, 0);
});

test('Một dòng sai thì KHÔNG có gì được tạo; lỗi báo theo dòng/cột (2 giai đoạn: đọc tệp rồi đối chiếu DB) và ghi job failed', async () => {
  const w = await world();
  await w.ok(w.call('patch', `/users/${w.users.student2.userId}/status`, tok(w, 'admin'), { status: 'locked' }), 200);

  // Giai đoạn 1: lỗi ngay trong tệp (email sai, trùng, thiếu họ tên). Báo trước, CHƯA đụng DB.
  const fileErrors = await importAs(w, 'admin', await studentsFile([
    ['good@x.co', 'Hợp lệ', null, 'CLASS-A'],               // dòng 2: tốt, nhưng cả tệp sẽ không được ghi
    ['not-an-email', 'Sai email', null, null],              // dòng 3
    ['good@x.co', 'Trùng email', null, null],               // dòng 4: trùng dòng 2
    ['x2@x.co', '', null, null],                            // dòng 5: thiếu họ tên
  ]));
  assert.equal(fileErrors.status, 422);
  assert.equal(fileErrors.body.error.code, 'IMPORT_FAILED');
  assert.deepEqual(detailsOf(fileErrors).sort(), ['3:email', '4:email', '5:fullName'].sort());
  assert.equal(await w.repos.userRepo.findByEmail('good@x.co'), null, 'dòng hợp lệ cũng không được ghi');

  // Giai đoạn 2: tệp đúng định dạng nhưng sai so với dữ liệu hiện có.
  const dbErrors = await importAs(w, 'admin', await studentsFile([
    ['good@x.co', 'Hợp lệ', null, 'CLASS-A'],               // dòng 2: tốt
    ['teachera@x.co', 'Giáo viên', null, null],             // dòng 3: email của giáo viên
    ['student2@x.co', 'Bị khóa', null, null],               // dòng 4: tài khoản đang khóa
    ['x1@x.co', 'Lớp lạ', null, 'NO-SUCH-CLASS'],           // dòng 5: lớp không tồn tại
  ]));
  assert.equal(dbErrors.status, 422);
  assert.deepEqual(detailsOf(dbErrors).sort(), ['3:email', '4:email', '5:classCode'].sort());
  assert.equal(await w.repos.userRepo.findByEmail('good@x.co'), null, 'dòng hợp lệ cũng không được ghi');
  assert.equal(await w.repos.userRepo.findByEmail('x1@x.co'), null);

  const jobs = (await w.call('get', '/imports?type=students', tok(w, 'admin'))).body.data;
  assert.equal(jobs.length, 2, 'cả hai lần thất bại đều được ghi lịch sử');
  assert.ok(jobs.every((j) => j.status === 'failed' && j.successRows === 0));
  const detail = await w.call('get', `/imports/${jobs[0].id}`, tok(w, 'admin'));
  assert.equal(detail.body.data.errors.length, 3);
});

test('Sĩ số lớp được tôn trọng: dòng làm lớp vượt chỗ bị báo lỗi và không có gì được ghi', async () => {
  const w = await world();
  const small = await w.ok(w.call('post', '/classes', tok(w, 'admin'), { courseId: w.courseA.id, code: 'SMALL', name: 'Lớp nhỏ', capacity: 2, status: 'active' }));
  assert.ok(small.id);
  const res = await importAs(w, 'admin', await studentsFile([
    ['c1@x.co', 'C Một', null, 'SMALL'], ['c2@x.co', 'C Hai', null, 'SMALL'], ['c3@x.co', 'C Ba', null, 'SMALL'],
  ]));
  assert.equal(res.status, 422);
  assert.deepEqual(detailsOf(res), ['4:classCode'], 'chỉ dòng thứ ba (vượt sĩ số) bị báo');
  assert.equal(await w.repos.userRepo.findByEmail('c1@x.co'), null);
  // Vừa đủ thì được.
  const ok = await importAs(w, 'admin', await studentsFile([['c1@x.co', 'C Một', null, 'SMALL'], ['c2@x.co', 'C Hai', null, 'SMALL']]));
  assert.equal(ok.status, 201);
  assert.equal((await roster(w, small.id)).length, 2);
});

test('Lớp đã hoàn thành/lưu trữ không nhận học viên; học viên từng rút được ghi danh lại', async () => {
  const w = await world();
  const done = await w.ok(w.call('post', '/classes', tok(w, 'admin'), { courseId: w.courseA.id, code: 'DONE', name: 'Đã xong', status: 'completed' }));
  assert.ok(done.id);
  const bad = await importAs(w, 'admin', await studentsFile([['e1@x.co', 'E', null, 'DONE']]));
  assert.equal(bad.status, 422);
  assert.deepEqual(detailsOf(bad), ['2:classCode']);

  // student1 rút khỏi lớp A rồi được import ghi danh lại.
  const enr = (await roster(w, w.classA.id)).find((e) => e.student.email === 'student1@x.co');
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enr.id}`, tok(w, 'admin'), { status: 'withdrawn' }), 200);
  const res = await importAs(w, 'admin', await studentsFile([['student1@x.co', 'S1', null, 'CLASS-A']]));
  assert.equal(res.status, 201);
  assert.equal(res.body.data.accounts[0].enrollment, 'reactivated');
  assert.deepEqual(res.body.data.summary, { usersCreated: 0, usersExisting: 1, enrollmentsCreated: 1, enrollmentsSkipped: 0 });
  assert.equal((await roster(w, w.classA.id)).find((e) => e.student.email === 'student1@x.co').status, 'active');
});

test('responseFormat=xlsx trả tệp kết quả kèm mật khẩu tạm đăng nhập được', async () => {
  const w = await world();
  const fileId = await fileOf(w, 'admin', await studentsFile([['x1@x.co', 'X Một', null, 'CLASS-A'], ['student1@x.co', 'S1', null, null]]));
  const res = await request(w.app).post('/api/v1/users/import').set(bearer(tok(w, 'admin'))).send({ fileId, responseFormat: 'xlsx' }).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(res.status, 201);
  assert.match(res.headers['content-type'], /spreadsheetml/);
  assert.match(res.headers['cache-control'], /no-store/);
  assert.match(res.headers['x-content-type-options'], /nosniff/);
  assert.ok(Number(res.headers['x-import-job-id']) > 0);
  const sheets = await readWorkbook(res.body);
  const table = sheets.find((s) => s.sheet === 'Kết quả').data;
  assert.deepEqual(table[0], ['Dòng', 'Email', 'Họ tên', 'Mã lớp', 'Tài khoản', 'Ghi danh', 'Mật khẩu tạm']);
  const row = table.find((r) => r[1] === 'x1@x.co');
  assert.equal(row[4], 'Đã tạo mới');
  assert.equal((await loginAs(w, 'x1@x.co', row[6])).res.status, 200, 'mật khẩu trong tệp đăng nhập được');
  assert.equal(table.find((r) => r[1] === 'student1@x.co')[6], null, 'tài khoản có sẵn: không có mật khẩu');
});

test('Phân quyền: chỉ Admin; chưa đăng nhập 401; tệp sai mục đích/không tồn tại; body lạ bị từ chối', async () => {
  const w = await world();
  const buf = await studentsFile([['p1@x.co', 'P', null, null]]);
  const fileId = await fileOf(w, 'admin', buf);
  for (const who of ['teacherA', 'manager', 'student1']) {
    assert.equal((await w.call('post', '/users/import', tok(w, who), { fileId })).status, 403, `${who} không được import học viên`);
    assert.equal((await w.call('get', '/users/import/template', tok(w, who))).status, 403);
  }
  assert.equal((await w.call('post', '/users/import', null, { fileId })).status, 401);
  assert.equal(await w.repos.userRepo.findByEmail('p1@x.co'), null);

  assert.equal((await w.call('post', '/users/import', tok(w, 'admin'), { fileId, roleCode: 'admin' })).status, 422, 'không nhận field lạ (chặn gán vai trò)');
  assert.equal((await w.call('post', '/users/import', tok(w, 'admin'), { fileId, responseFormat: 'csv' })).status, 422);
  assert.equal((await w.call('post', '/users/import', tok(w, 'admin'), { fileId: 999999 })).status, 404);
  const wrongPurpose = await fileOf(w, 'admin', buf, 'lesson_resource');
  assert.equal((await w.call('post', '/users/import', tok(w, 'admin'), { fileId: wrongPurpose })).status, 422);
});

test('Tệp mẫu tải được, đọc được và không có lỗi cấu trúc; xuất kèm hướng dẫn', async () => {
  const w = await world();
  const res = await request(w.app).get('/api/v1/users/import/template').set(bearer(tok(w, 'admin'))).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /spreadsheetml/);
  const sheets = await readWorkbook(res.body);
  assert.deepEqual(sheets.map((s) => s.sheet), ['Students', 'Hướng dẫn']);
  const parsed = parseStudentWorkbook(sheets);
  assert.deepEqual(parsed.errors, [], 'tệp mẫu phải hợp lệ về cấu trúc');
  assert.equal(parsed.rows.length, 2);
  assert.ok(parsed.rows.every((r) => r.email.endsWith('@example.invalid')), 'email ví dụ không thể là email thật');
});

test('Hai lần import chạy đồng thời vào lớp chỉ còn 1 chỗ: đúng một lần thắng, lớp không vượt sĩ số', async () => {
  const w = await world();
  const one = await w.ok(w.call('post', '/classes', tok(w, 'admin'), { courseId: w.courseA.id, code: 'ONE-SEAT', name: 'Một chỗ', capacity: 1, status: 'active' }));
  const f1 = await fileOf(w, 'admin', await studentsFile([['race1@x.co', 'Race 1', null, 'ONE-SEAT']]));
  const f2 = await fileOf(w, 'admin', await studentsFile([['race2@x.co', 'Race 2', null, 'ONE-SEAT']]));
  const [a, b] = await Promise.all([
    w.call('post', '/users/import', tok(w, 'admin'), { fileId: f1 }),
    w.call('post', '/users/import', tok(w, 'admin'), { fileId: f2 }),
  ]);
  const statuses = [a.status, b.status].sort();
  // Trên MySQL thật, bên thua có thể nhận 409 IMPORT_CONFLICT (deadlock/khóa) thay vì 422; cả hai đều "không ghi gì".
  assert.equal(statuses[0], 201, JSON.stringify([a.body, b.body]));
  assert.ok([409, 422].includes(statuses[1]), `bên thua phải bị từ chối, nhận ${statuses[1]}`);
  assert.equal((await roster(w, one.id)).length, 1, 'lớp 1 chỗ chỉ có đúng 1 học viên');
  const created = ['race1@x.co', 'race2@x.co'].filter(Boolean);
  const exist = (await Promise.all(created.map((e) => w.repos.userRepo.findByEmail(e)))).filter(Boolean);
  assert.equal(exist.length, 1, 'bên thua không để lại tài khoản mồ côi');
});

test('Hai lần import ghi danh học viên CÓ SẴN đồng thời vào lớp 1 chỗ: chỉ khóa dòng lớp mới giữ được sĩ số (lặp nhiều vòng)', async () => {
  // Không có tài khoản mới nên khóa dòng user không phân xử được: chính khóa FOR UPDATE trên dòng lớp là chốt chặn duy nhất.
  // Lặp nhiều vòng vì lỗi đồng thời chỉ lộ khi hai giao dịch chồng nhau đúng lúc (một vòng may mắn vẫn "pass"). Lỗi thật đã từng lộ
  // đúng kiểu này: đọc đếm sĩ số bằng snapshot cũ (REPEATABLE READ) sau khi đã chờ khóa lớp.
  const w = await world();
  for (let round = 1; round <= 8; round += 1) {
    const one = await w.ok(w.call('post', '/classes', tok(w, 'admin'), { courseId: w.courseA.id, code: `ONE-SEAT-R${round}`, name: 'Một chỗ', capacity: 1, status: 'active' }));
    const f1 = await fileOf(w, 'admin', await studentsFile([['student1@x.co', 'S1', null, `ONE-SEAT-R${round}`]]));
    const f2 = await fileOf(w, 'admin', await studentsFile([['student2@x.co', 'S2', null, `ONE-SEAT-R${round}`]]));
    const [a, b] = await Promise.all([
      w.call('post', '/users/import', tok(w, 'admin'), { fileId: f1 }),
      w.call('post', '/users/import', tok(w, 'admin'), { fileId: f2 }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.equal(statuses[0], 201, `vòng ${round}: ${JSON.stringify([a.body, b.body])}`);
    assert.ok([409, 422].includes(statuses[1]), `vòng ${round}: bên thua phải bị từ chối, nhận ${statuses[1]}`);
    assert.equal((await roster(w, one.id)).length, 1, `vòng ${round}: lớp 1 chỗ chỉ có đúng 1 học viên`);
  }
});

// ============================================================================================
// Bộ phân tích thuần (không cần app).
test('Parser: thiếu sheet / cột lạ / thiếu cột bắt buộc / không có dòng dữ liệu bị báo lỗi rõ ràng', async () => {
  const noSheet = parseStudentWorkbook(await readWorkbook(await makeXlsx({ Other: [['a']] })));
  assert.match(noSheet.errors[0].message, /sheet named "Students"/);

  const unknown = parseStudentWorkbook(await readWorkbook(await studentsFile([['a@x.co', 'A', null, null, 'x']], [...HEADER, 'password'])));
  assert.ok(unknown.errors.some((e) => e.field === 'password' && /Unknown column/.test(e.message)), 'cột password lạ bị từ chối (không có đường nhập mật khẩu)');

  const missing = parseStudentWorkbook(await readWorkbook(await studentsFile([['a']], ['email'])));
  assert.ok(missing.errors.some((e) => e.field === 'fullName' && /Missing required column/.test(e.message)));

  const empty = parseStudentWorkbook(await readWorkbook(await studentsFile([])));
  assert.ok(empty.errors.some((e) => /no data rows/.test(e.message)));
});

test('Parser: email trùng không phân biệt hoa/thường, số điện thoại sai, mã lớp sai, chuỗi giống công thức đều bị từ chối', async () => {
  const sheets = await readWorkbook(await studentsFile([
    ['Dup@x.co', 'A', null, null],
    ['dup@X.co', 'B', null, null],            // trùng dòng 2
    ['ok@x.co', 'C', 'abc!!', null],          // phone sai
    ['ok2@x.co', 'D', null, 'bad code!'],     // mã lớp sai
    ['=HYPERLINK("http://evil")', 'E', null, null],
    ['ok3@x.co', 'F', null, 'class-a'],       // hợp lệ, mã lớp được viết HOA
  ]));
  const { rows, errors } = parseStudentWorkbook(sheets);
  assert.deepEqual(errors.map((e) => `${e.row}:${e.field}`).sort(), ['3:email', '4:phone', '5:classCode', '6:email'].sort());
  assert.deepEqual(rows.map((r) => r.email), ['dup@x.co', 'ok3@x.co']);
  assert.equal(rows[1].classCode, 'CLASS-A');
});

test(`Parser: vượt ${MAX_STUDENT_ROWS} dòng bị từ chối cả tệp`, async () => {
  const many = Array.from({ length: MAX_STUDENT_ROWS + 1 }, (_, i) => [`s${i}@x.co`, `S ${i}`, null, null]);
  const { errors, rows } = parseStudentWorkbook(await readWorkbook(await studentsFile(many)));
  assert.equal(rows.length, 0);
  assert.match(errors[0].message, /Too many rows/);
  const atLimit = Array.from({ length: MAX_STUDENT_ROWS }, (_, i) => [`s${i}@x.co`, `S ${i}`, null, null]);
  assert.equal(parseStudentWorkbook(await readWorkbook(await studentsFile(atLimit))).errors.length, 0, 'đúng bằng giới hạn thì được');
});

const inputHeader = INPUT_COLUMNS.map((c) => c.header);
const inputFile = (rows) => makeXlsx({ INPUT: [inputHeader, ...rows] });

test('INPUT: kiểm tra trước, tạo ba tài khoản, giữ hồ sơ chuẩn và chỉ xuất mật khẩu một lần', async () => {
  const w = await world();
  const admin = tok(w, 'admin');
  const fileId = await fileOf(w, 'admin', await inputFile([
    [1, 'Nguye\u0302̃n Test', 'An', '15/04/2000', ' Đồng Nai ', 'hv-a001', null, '0901234567', 'CLASS-A'],
    [2, 'Nguyễn Test', 'An', null, null, 'HV-A002', null, null, 'CLASS-A'],
    [3, null, 'Bình', null, null, 'HV-A003', null, null, 'CLASS-A'],
  ]));
  const check = await w.call('post', '/users/import', admin, { fileId, dryRun: true });
  assert.equal(check.body.data.valid, true);
  assert.equal(check.body.data.summary.usersCreated, 3);
  assert.equal((await w.call('get', '/imports?type=students', admin)).body.data.length, 0);
  assert.equal(await w.repos.userRepo.findByEmail('student.hv-a001@accounts.invalid'), null);
  assert.equal((await roster(w, w.classA.id)).length, 1);

  const imported = await w.ok(w.call('post', '/users/import', admin, { fileId }));
  assert.equal(new Set(imported.accounts.map((a) => a.username)).size, 3);
  const [first, second] = imported.accounts;
  assert.deepEqual([first.fullName, first.hasContactEmail, first.dateOfBirth, first.placeOfBirth],
    ['Nguyễn Test An', false, '2000-04-15', 'Đồng Nai']);
  assert.deepEqual([second.dateOfBirth, second.placeOfBirth], [null, null]);
  assert.equal((await roster(w, w.classA.id)).length, 4);

  const user = async (id, token = admin) => w.ok(w.call('get', `/users/${id}`, token), 200);
  const saved = await user(first.userId);
  assert.equal(saved.phone, '0901234567');
  assert.equal(saved.dateOfBirth, '2000-04-15');
  const loginWith = (input) => w.call('post', '/auth/login', null, { password: first.temporaryPassword, ...input });
  const signedIn = await loginWith({ username: ` ${first.username.toUpperCase()} ` });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.data.user.id, first.userId);
  const token = signedIn.body.data.accessToken;
  assert.equal((await user(first.userId, token)).placeOfBirth, 'Đồng Nai');
  assert.equal((await w.call('get', `/users/${first.userId}`, tok(w, 'manager'))).status, 403);
  assert.equal((await w.call('patch', `/users/${first.userId}`, token, { dateOfBirth: null })).status, 403);
  for (const [payload, status] of [[{ username: 'hv-999' }, 422], [{ email: 'new-email@example.invalid' }, 403], [{ roleCode: 'teacher' }, 403]]) {
    assert.equal((await w.call('patch', `/users/${first.userId}`, admin, payload)).status, status);
  }
  assert.equal((await loginWith({ email: first.email })).status, 401);
  const changed = await w.ok(w.call('post', '/auth/change-password', token, {
    currentPassword: first.temporaryPassword, newPassword: 'New-demo-password-123',
  }), 200);
  assert.equal(changed.user.username, first.username);
  assert.equal((await loginWith({ username: first.username })).status, 401);
  assert.equal((await loginWith({ username: first.username, password: 'New-demo-password-123' })).status, 200);
  const refreshCookie = signedIn.headers['set-cookie'][0].split(';')[0];
  assert.equal((await request(w.app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie)).status, 401);

  await w.ok(w.call('patch', `/users/${first.userId}`, admin, { fullName: 'Tên đã cập nhật', dateOfBirth: null, placeOfBirth: 'Huế' }), 200);
  const reimportId = await fileOf(w, 'admin', await inputFile([[1, 'Tên trong tệp', 'An', '01/01/2000', 'Cần Thơ', 'HV-A001']]));
  const output = await request(w.app).post('/api/v1/users/import').set(bearer(admin))
    .send({ fileId: reimportId, responseFormat: 'xlsx' }).buffer(true)
    .parse((res, callback) => { const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => callback(null, Buffer.concat(chunks))); });
  assert.equal(output.status, 201);
  assert.match(output.headers['cache-control'], /no-store/);
  const workbook = await readWorkbook(output.body);
  const [, existing] = workbook.find((sheet) => sheet.sheet === 'OUTPUT').data;
  assert.deepEqual(existing.slice(1, 7), ['Tên trong tệp', 'An', null, 'Huế', first.username, null]);
  assert.equal(existing[9], 'Đã có sẵn');
  assert.equal(existing[11], 'Tên đã cập nhật');
  assert.equal((await user(first.userId)).dateOfBirth, null);
  const job = await w.ok(w.call('get', `/imports/${imported.id}`, admin), 200);
  assert.ok(!JSON.stringify([job, await w.audits()]).includes(first.temporaryPassword));
  assert.ok(!JSON.stringify(job).includes('Đồng Nai'));
});

test('INPUT: tiêu đề NFC, ngày Excel, mã trùng không phân biệt hoa thường và lỗi định danh', async () => {
  const table = parseStudentWorkbook([
    { sheet: ' input ', data: [inputHeader.map((h) => h.normalize('NFD')),
      [1, null, 'Đỗ', new Date('2000-02-29T00:00:00Z'), '=Địa danh', 'AA'],
      [2, null, 'Đỗ', '29-02-2001', null, 'BB'],
      [3, null, 'Đỗ', '2999-01-01', null, 'CC'],
      [4, null, 'Đỗ', null, null, 'aa'],
      [5, null, 'Đỗ', null, null, 'CC', 'e@x.co'],
      [6, null, 'Đỗ', null, null, 'Mã'],
      [7, null, 'Đỗ'],
      [8, null, 'Đỗ', null, null, 'AB', null, 'invalid phone'],
    ] },
    { sheet: 'OUTPUT', data: [['ignored']] },
  ]);
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0].dateOfBirth, '2000-02-29');
  assert.deepEqual(table.errors.map((e) => [e.row, e.field]), [
    [3, 'dateOfBirth'], [4, 'dateOfBirth'], [5, 'studentCode'], [6, 'studentCode'],
    [7, 'studentCode'], [8, 'email'], [9, 'phone'],
  ]);
  const two = parseStudentWorkbook([{ sheet: 'Students', data: [] }, { sheet: 'INPUT', data: [] }]);
  assert.match(two.errors[0].message, /only one source sheet/);
  const unknown = parseStudentWorkbook([{ sheet: 'INPUT', data: [[...inputHeader, 'password']] }]);
  assert.equal(unknown.errors[0].field, 'password');
  const duplicate = parseStudentWorkbook([{ sheet: 'INPUT', data: [[...inputHeader, 'givenName']] }]);
  assert.match(duplicate.errors[0].message, /Duplicate/);
});

test('INPUT: mẫu mới, công thức, macro và địa chỉ email nội bộ bị từ chối', async () => {
  const w = await world();
  const admin = tok(w, 'admin');
  const template = await request(w.app).get('/api/v1/users/import/template?format=input').set(bearer(admin))
    .buffer(true).parse((res, callback) => { const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => callback(null, Buffer.concat(chunks))); });
  assert.equal(template.status, 200);
  assert.deepEqual((await readWorkbook(template.body))[0].data[0], inputHeader);
  const ok = await inputFile([[1, null, 'Ánh', null, null, 'V2-A']]);
  const sheet = 'xl/worksheets/sheet1.xml';
  const xml = Buffer.from(parts(ok)[sheet]).toString();
  const formula = repack(ok, { [sheet]: Buffer.from(xml.replace('</sheetData>', '<row r="3"><c r="F3"><f>1+1</f><v>2</v></c></row></sheetData>')) });
  const macro = repack(ok, { 'xl/vbaProject.bin': Buffer.from([0]) });
  for (const [buf, message] of [[formula, /formulas/i], [macro, /macro/i]]) {
    const fileId = await fileOf(w, 'admin', buf);
    const res = await w.call('post', '/users/import', admin, { fileId, dryRun: true });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body.error.details), message);
  }
  const reserved = 'student.v2-a@Accounts.INVALID';
  const invalid = await importAs(w, 'admin', await studentsFile([[reserved, 'Ánh']]), { dryRun: true });
  assert.equal(invalid.body.data.valid, false);
  assert.equal((await w.call('post', '/auth/register', null, { fullName: 'Ánh', email: reserved, password: TEST_PASSWORD })).status, 422);
  assert.equal((await w.call('post', '/users', admin, { fullName: 'Ánh', email: reserved, password: TEST_PASSWORD, roleCode: 'student' })).status, 422);
  assert.equal((await w.call('patch', `/users/${w.users.student1.userId}`, admin, { email: reserved })).status, 422);
});

test('Username: sai định dạng, tài khoản staff, không tồn tại, sai mật khẩu và khóa', async () => {
  const w = await world();
  const username = `hv-${w.users.student1.userId}`;
  const login = (payload) => w.call('post', '/auth/login', null, { password: TEST_PASSWORD, ...payload });
  for (const input of [{}, { username, email: 'student1@x.co' }, { username: 'hv-01' }, { username: 'hv-9007199254740992' }]) {
    assert.equal((await login(input)).status, 422);
  }
  for (const input of [{ username: 'hv-999999' }, { username: `hv-${w.users.admin.userId}` }, { username, password: 'wrong' }]) {
    assert.equal((await login(input)).status, 401);
  }
  await w.ok(w.call('patch', `/users/${w.users.student1.userId}/status`, tok(w, 'admin'), { status: 'locked' }), 200);
  assert.equal((await login({ username, password: 'wrong' })).status, 401);
  assert.equal((await login({ username })).body.error.code, 'ACCOUNT_LOCKED');
});

test('Hai commit INPUT đồng thời theo cùng mã không cấp hai tài khoản hoặc hai mật khẩu', { skip: process.env.TEST_DB !== '1' }, async () => {
  const w = await world();
  const admin = tok(w, 'admin');
  const fileId = await fileOf(w, 'admin', await inputFile([[1, null, 'Bình', null, null, 'SAME-01']]));
  const results = await Promise.all([1, 2].map(() => w.call('post', '/users/import', admin, { fileId })));
  assert.equal(results.filter((res) => res.status === 201 && res.body.data.accounts[0].temporaryPassword).length, 1);
  for (const res of results) assert.ok(res.status === 201 || (res.status === 409 && res.body.error.code === 'IMPORT_CONFLICT'));
  const data = await w.ok(w.call('get', '/users?q=student.same-01@accounts.invalid', admin), 200);
  assert.equal(data.length, 1);
});
