'use strict';
/**
 * Việc bảo trì (R7/M14 + AUTH-05): dọn tệp mồ côi và API xem nhật ký đăng nhập. Chạy trên cả bản giả lập lẫn MySQL thật (TEST_DB=1).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools, request, bearer, TEST_PASSWORD, login } = require('./helpers/testApp');
const { buildWorld } = require('./helpers/world');
const { cleanupOrphanFiles } = require('../src/modules/files/orphanCleanup');
const { makeXlsx } = require('./helpers/xlsxKit');

test.after(closeAllPools);

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const upload = async (w, who, buf, purpose, name = 'f.pdf') => {
  const res = await request(w.app).post('/api/v1/files').set(bearer(w.tokens[who])).field('purpose', purpose).attach('file', buf, { filename: name });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id;
};
const days = (n) => new Date(Date.now() + n * 86_400_000);

// ----------------------------- Dọn tệp mồ côi -----------------------------
test('Dọn tệp mồ côi: không đụng tệp đang dùng hoặc còn mới; dryRun không xóa; xóa thật cả storage lẫn DB; chạy lại an toàn', async () => {
  const w = await buildWorld();
  const lesson = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'B1', content: 'x', status: 'published' }));
  const attached = await upload(w, 'teacherA', PDF, 'lesson_resource');
  await w.ok(w.call('post', `/lessons/${lesson.id}/resources`, w.tokens.teacherA, { type: 'document', title: 'Tài liệu', fileId: attached }));
  const orphanDoc = await upload(w, 'teacherA', PDF, 'lesson_resource');                            // tải lên rồi bỏ
  const importFile = await upload(w, 'admin', await makeXlsx({ Students: [['email', 'fullName'], ['a@x.co', 'A']] }), 'import', 'in.xlsx'); // nguồn import đã xong
  const keyOf = async (id) => (await w.repos.fileRepo.findById(id)).storageKey;
  const [kAttached, kOrphan, kImport] = [await keyOf(attached), await keyOf(orphanDoc), await keyOf(importFile)];
  const deps = { fileRepo: w.repos.fileRepo, storage: w.storage };

  // Tệp còn "mới" (cách hôm nay 3 ngày < ngưỡng 7 ngày): không có gì bị coi là mồ côi.
  const fresh = await cleanupOrphanFiles({ ...deps, now: () => days(3), dryRun: false });
  assert.equal(fresh.found, 0);
  assert.ok(await w.storage.exists(kOrphan), 'tệp mới tải lên chưa bị xóa dù chưa gắn vào đâu');

  // dryRun: liệt kê nhưng KHÔNG xóa.
  const dry = await cleanupOrphanFiles({ ...deps, now: () => days(8), dryRun: true });
  assert.deepEqual([dry.dryRun, dry.found, dry.deleted], [true, 2, 0]);
  assert.deepEqual(dry.files.map((f) => f.id).sort(), [orphanDoc, importFile].sort(), 'tệp đã gắn vào bài học không nằm trong danh sách');
  assert.ok(await w.storage.exists(kOrphan) && (await w.repos.fileRepo.findById(orphanDoc)).status === 'ready');

  // Xóa thật.
  const real = await cleanupOrphanFiles({ ...deps, now: () => days(8), dryRun: false });
  assert.deepEqual([real.found, real.deleted], [2, 2]);
  assert.ok(real.bytes > 0);
  for (const [id, key] of [[orphanDoc, kOrphan], [importFile, kImport]]) {
    assert.equal((await w.repos.fileRepo.findById(id)).status, 'deleted');
    assert.equal(await w.storage.exists(key), false, 'nội dung đã bị xóa khỏi storage');
  }
  assert.equal((await w.repos.fileRepo.findById(attached)).status, 'ready');
  assert.ok(await w.storage.exists(kAttached), 'tệp đang được bài học dùng còn nguyên');
  // Học viên vẫn tải được tệp bài học như trước.
  const dl = await request(w.app).get(`/api/v1/files/${attached}/download`).set(bearer(w.tokens.student1));
  assert.equal(dl.status, 200);

  // Chạy lại: không còn gì; tệp đã mất khỏi storage không gây lỗi.
  assert.equal((await cleanupOrphanFiles({ ...deps, now: () => days(8), dryRun: false })).found, 0);
});

test('Dọn tệp mồ côi: tệp không dọn được khi storage đã mất sẵn nội dung vẫn được đánh dấu deleted; ngưỡng ngày không hợp lệ bị từ chối', async () => {
  const w = await buildWorld();
  const id = await upload(w, 'teacherA', PDF, 'lesson_resource');
  await w.storage.remove((await w.repos.fileRepo.findById(id)).storageKey); // mô phỏng nội dung đã mất thủ công
  const r = await cleanupOrphanFiles({ fileRepo: w.repos.fileRepo, storage: w.storage, now: () => days(8), dryRun: false });
  assert.equal(r.deleted, 1);
  assert.equal((await w.repos.fileRepo.findById(id)).status, 'deleted');
  await assert.rejects(cleanupOrphanFiles({ fileRepo: w.repos.fileRepo, storage: w.storage, olderThanDays: 0 }), /at least 1/);
  assert.equal((await cleanupOrphanFiles({ fileRepo: w.repos.fileRepo, storage: w.storage, now: () => days(8), limit: 1 })).hasMore, undefined, 'dryRun không có hasMore');
});

// ----------------------------- Nhật ký đăng nhập -----------------------------
const events = (w, who, id, qs = '') => w.call('get', `/users/${id}/login-events${qs}`, w.tokens[who]);

test('Admin xem nhật ký đăng nhập: mới nhất trước, có cả lần thất bại, lọc success, phân trang, không lộ mật khẩu', async () => {
  const w = await buildWorld();
  const email = w.users.student2.email; const id = w.users.student2.userId;
  assert.equal((await login(w.app, email, 'sai-mat-khau-1')).res.status, 401);
  assert.equal((await login(w.app, email, TEST_PASSWORD)).res.status, 200);
  assert.equal((await login(w.app, email, 'sai-mat-khau-2')).res.status, 401);
  await login(w.app, 'nguoi.la@x.co', 'x'); // email không tồn tại: không gắn với tài khoản nào

  const res = await events(w, 'admin', id);
  assert.equal(res.status, 200);
  const items = res.body.data;
  // 3 lần ở trên + 1 lần đăng nhập thành công lúc dựng "thế giới" test (cũ nhất, nằm cuối).
  assert.deepEqual(items.map((e) => [e.success, e.failureReason]), [[false, 'bad_password'], [true, null], [false, 'bad_password'], [true, null]], 'mới nhất trước');
  assert.ok(items.every((e) => typeof e.id === 'number' && !!e.createdAt));
  assert.equal(res.body.pagination.totalItems, 4);
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('sai-mat-khau') && !text.includes(TEST_PASSWORD) && !text.includes('nguoi.la'), 'không lộ mật khẩu hoặc email lạ');

  const failed = await events(w, 'admin', id, '?success=false');
  assert.equal(failed.body.data.length, 2);
  assert.ok(failed.body.data.every((e) => e.success === false));
  assert.equal((await events(w, 'admin', id, '?success=true')).body.data.length, 2);
  const p = await events(w, 'admin', id, '?page=2&pageSize=3');
  assert.equal(p.body.data.length, 1, 'trang 2 (3/trang) còn đúng 1 sự kiện');
});

test('Nhật ký đăng nhập: chỉ Admin; 404 user không tồn tại; query sai bị từ chối', async () => {
  const w = await buildWorld();
  const id = w.users.student1.userId;
  for (const who of ['manager', 'teacherA', 'student1', 'student2']) assert.equal((await events(w, who, id)).status, 403, `${who} không được xem`);
  assert.equal((await request(w.app).get(`/api/v1/users/${id}/login-events`)).status, 401);
  assert.equal((await events(w, 'admin', 999999)).status, 404);
  assert.equal((await events(w, 'admin', id, '?success=maybe')).status, 422);
  assert.equal((await events(w, 'admin', id, '?foo=1')).status, 422);
});
