'use strict';
/**
 * M11: thảo luận lớp. Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1).
 *
 * Quy tắc cần bảo vệ (PRD 13.4):
 *  - đọc: ai xem được lớp; viết: Admin/giáo viên của lớp/học viên ghi danh; Manager chỉ đọc;
 *  - chỉ TÁC GIẢ sửa nội dung; chỉ moderator (Admin + giáo viên của lớp) đóng/ẩn/mở lại; xóa mềm bởi tác giả hoặc moderator;
 *  - người ngoài lớp và học viên với nội dung đã ẩn nhận 404 (không lộ sự tồn tại); văn bản thuần, không đính kèm tệp.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools } = require('./helpers/testApp');
const { T0, MIN, at, world } = require('./helpers/attemptKit');

test.after(closeAllPools);

// Thế giới: lớp A (teacherA, student1 ghi danh, student2 ghi danh thêm), lớp B (teacherB). Manager/admin có sẵn.
async function setup() {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  w.outsider = null;
  return w;
}
const tok = (w, who) => w.tokens[who];
const newThread = (w, who = 'student1', body = { title: 'Câu hỏi về Task 2', body: 'Em chưa hiểu cách mở bài.' }, classId = w.classA.id) => w.call('post', `/classes/${classId}/discussions`, tok(w, who), body);
const mkThread = async (w, who = 'student1', body) => (await w.ok(newThread(w, who, body), 201));
const getThread = (w, who, id, qs = '') => w.call('get', `/discussions/${id}${qs}`, tok(w, who));
const patchThread = (w, who, id, body) => w.call('patch', `/discussions/${id}`, tok(w, who), body);
const delThread = (w, who, id) => w.call('delete', `/discussions/${id}`, tok(w, who));
const reply = (w, who, id, body = 'Cảm ơn bạn!') => w.call('post', `/discussions/${id}/replies`, tok(w, who), { body });
const mkReply = async (w, who, id, body) => (await w.ok(reply(w, who, id, body), 201));
const listThreads = (w, who, qs = '', classId = w.classA.id) => w.call('get', `/classes/${classId}/discussions${qs}`, tok(w, who));
const ids = (res) => res.body.data.map((x) => x.id);

// ============================================================================================
test('Vòng đời cơ bản: học viên đặt câu hỏi, giáo viên và học viên trả lời; chi tiết, danh sách, thứ tự và cờ quyền đúng', async () => {
  const w = await setup();
  const t = await mkThread(w);
  assert.deepEqual([t.status, t.replyCount, t.author.role, t.author.id, t.classId], ['open', 0, 'student', w.users.student1.userId, w.classA.id]);
  assert.deepEqual(t.permissions, { canReply: true, canEdit: true, canDelete: true, canModerate: false });
  w.setNow(at(T0, 5 * MIN)); const r1 = await mkReply(w, 'teacherA', t.id, 'Em thử mở bài bằng câu paraphrase đề nhé.');
  w.setNow(at(T0, 9 * MIN)); await mkReply(w, 'student1', t.id, 'Dạ em cảm ơn cô.');
  assert.deepEqual([r1.author.role, r1.status, r1.canDelete], ['teacher', 'visible', true]);

  const d = await getThread(w, 'student2', t.id); // học viên khác trong lớp đọc được
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.deepEqual(d.body.data.replies.map((x) => x.body), ['Em thử mở bài bằng câu paraphrase đề nhé.', 'Dạ em cảm ơn cô.'], 'cũ nhất trước');
  assert.deepEqual([d.body.data.replyCount, d.body.data.permissions, d.body.pagination.totalItems], [2, { canReply: true, canEdit: false, canDelete: false, canModerate: false }, 2]);
  assert.deepEqual(d.body.data.replies.map((x) => x.canDelete), [false, false], 'học viên khác không xóa được trả lời của người khác');
  assert.equal(d.body.data.lastActivityAt, at(T0, 9 * MIN).toISOString());

  const l = await listThreads(w, 'student2');
  assert.equal(l.status, 200);
  assert.deepEqual([l.body.data.length, l.body.data[0].replyCount, l.body.data[0].preview, l.body.pagination.totalItems], [1, 2, 'Em chưa hiểu cách mở bài.', 1]);
  // Không lộ email/mật khẩu của tác giả ở bất kỳ payload nào.
  const text = JSON.stringify([t, d.body, l.body]);
  // (fullName của tài khoản test chứa chuỗi giống email nên kiểm tra theo TÊN KHÓA, không theo giá trị.)
  for (const k of ['"email"', 'passwordHash', 'password_hash']) assert.ok(!text.includes(k), `lộ ${k}`);
});

test('Ai đọc, ai viết: Admin/giáo viên của lớp/học viên ghi danh viết được; Manager chỉ đọc; người ngoài lớp bị chặn (bài => 404)', async () => {
  const w = await setup();
  const t = await mkThread(w, 'teacherA', { title: 'Thông báo', body: 'Tuần sau kiểm tra.' });
  for (const [who, code] of [['admin', 200], ['manager', 200], ['teacherA', 200], ['student1', 200], ['teacherB', 403]]) assert.equal((await listThreads(w, who)).status, code, `list ${who}`);
  // Học viên không ghi danh lớp A: lớp 403 (như mọi API lớp), nhưng BÀI thì 404 để không dò được bài nào tồn tại.
  await w.ok(w.call('post', `/classes/${w.classB.id}/enrollments`, tok(w, 'admin'), { studentId: w.users.student2.userId }));
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${(await w.call('get', `/classes/${w.classA.id}/enrollments`, tok(w, 'admin'))).body.data.find((e) => e.student.id === w.users.student2.userId).id}`, tok(w, 'admin'), { status: 'withdrawn' }), 200);
  assert.equal((await listThreads(w, 'student2')).status, 403);
  assert.equal((await getThread(w, 'student2', t.id)).status, 404);
  assert.equal((await getThread(w, 'teacherB', t.id)).status, 404);
  assert.equal((await reply(w, 'teacherB', t.id)).status, 404);
  assert.equal((await getThread(w, 'manager', t.id)).status, 200);
  // Viết: Manager 403 ở mọi chỗ ghi.
  assert.equal((await newThread(w, 'manager')).status, 403);
  assert.equal((await reply(w, 'manager', t.id)).status, 403);
  assert.equal((await patchThread(w, 'manager', t.id, { status: 'closed' })).status, 403);
  assert.equal((await delThread(w, 'manager', t.id)).status, 403);
  // Admin và giáo viên lớp B không viết vào lớp A: teacherB 403 (lớp), admin 201.
  assert.equal((await newThread(w, 'teacherB')).status, 403);
  assert.equal((await newThread(w, 'admin')).status, 201);
  // Chưa đăng nhập và id sai/không có.
  assert.equal((await w.call('get', `/discussions/${t.id}`)).status, 401);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/discussions`)).status, 401);
  assert.equal((await getThread(w, 'admin', 999999)).status, 404);
  assert.equal((await listThreads(w, 'admin', '', 999999)).status, 404);
  assert.equal((await getThread(w, 'admin', 'abc')).status, 422);
});

test('Sửa nội dung: CHỈ tác giả, khi bài còn open; moderator không sửa lời người khác; request lẫn quyền bị từ chối nguyên khối', async () => {
  const w = await setup();
  const t = await mkThread(w);
  w.setNow(at(T0, 3 * MIN));
  const ok = await patchThread(w, 'student1', t.id, { title: 'Tiêu đề mới', body: 'Nội dung mới' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.data.title, ok.body.data.body, ok.body.data.updatedAt], ['Tiêu đề mới', 'Nội dung mới', at(T0, 3 * MIN).toISOString()]);
  assert.equal(ok.body.data.createdAt, T0.toISOString(), 'createdAt không đổi');
  assert.equal((await patchThread(w, 'student2', t.id, { title: 'Hack' })).status, 403, 'học viên khác');
  assert.equal((await patchThread(w, 'teacherA', t.id, { title: 'Hack' })).status, 403, 'giáo viên không sửa lời học viên');
  assert.equal((await patchThread(w, 'admin', t.id, { body: 'Hack' })).status, 403, 'admin cũng không');
  // Học viên không được kiểm duyệt; request vừa sửa vừa đổi trạng thái bị từ chối hết, không ghi gì.
  const mixed = await patchThread(w, 'student1', t.id, { title: 'Sửa kèm đóng', status: 'closed' });
  assert.equal(mixed.status, 403);
  const after = (await getThread(w, 'student1', t.id)).body.data;
  assert.deepEqual([after.title, after.status], ['Tiêu đề mới', 'open']);
  // Bài đã đóng: tác giả không sửa được (409), moderator mở lại thì sửa được.
  await w.ok(patchThread(w, 'teacherA', t.id, { status: 'closed' }), 200);
  const closed = await patchThread(w, 'student1', t.id, { title: 'X' });
  assert.deepEqual([closed.status, closed.body.error.code], [409, 'THREAD_NOT_OPEN']);
  await w.ok(patchThread(w, 'teacherA', t.id, { status: 'open' }), 200);
  assert.equal((await patchThread(w, 'student1', t.id, { title: 'Lại sửa được' })).status, 200);
  // Giáo viên cũng chỉ sửa được bài của CHÍNH mình.
  const tt = await mkThread(w, 'teacherA', { title: 'Của cô', body: 'Nội dung' });
  assert.equal((await patchThread(w, 'teacherA', tt.id, { body: 'Cô sửa' })).status, 200);
});

test('Đóng / ẩn / mở lại (moderator): bài đóng vẫn đọc được nhưng không trả lời; bài ẩn biến mất với học viên và hiện lại khi khôi phục', async () => {
  const w = await setup();
  const t = await mkThread(w);
  assert.equal((await patchThread(w, 'student1', t.id, { status: 'closed' })).status, 403);
  assert.equal((await patchThread(w, 'student2', t.id, { status: 'hidden' })).status, 403);
  assert.equal((await patchThread(w, 'teacherB', t.id, { status: 'closed' })).status, 404, 'giáo viên lớp khác không thấy bài');

  const closed = await patchThread(w, 'teacherA', t.id, { status: 'closed' });
  assert.deepEqual([closed.status, closed.body.data.status, closed.body.data.permissions.canReply, closed.body.data.permissions.canModerate], [200, 'closed', false, true]);
  // Bài đóng: học viên vẫn ĐỌC được nhưng không trả lời được (409), và cờ quyền cho FE phản ánh đúng.
  const view = await getThread(w, 'student1', t.id);
  assert.deepEqual([view.status, view.body.data.status, view.body.data.permissions.canReply], [200, 'closed', false]);
  for (const who of ['student1', 'teacherA', 'admin']) { const r = await reply(w, who, t.id); assert.deepEqual([r.status, r.body.error.code], [409, 'THREAD_NOT_OPEN'], `reply ${who}`); }
  assert.equal((await listThreads(w, 'student1', '?status=closed')).body.pagination.totalItems, 1);
  // Mở lại: trả lời được.
  await w.ok(patchThread(w, 'teacherA', t.id, { status: 'open' }), 200);
  assert.equal((await reply(w, 'student1', t.id)).status, 201);

  // Ẩn: học viên không còn thấy (danh sách, chi tiết, lọc status=hidden), staff vẫn thấy kèm status.
  await w.ok(patchThread(w, 'teacherA', t.id, { status: 'hidden' }), 200);
  assert.deepEqual([(await getThread(w, 'student1', t.id)).status, (await getThread(w, 'student2', t.id)).status], [404, 404]);
  assert.deepEqual(ids(await listThreads(w, 'student1')), []);
  assert.equal((await listThreads(w, 'student1', '?status=hidden')).body.pagination.totalItems, 0);
  for (const who of ['teacherA', 'admin', 'manager']) {
    const l = await listThreads(w, who); assert.deepEqual([ids(l), l.body.data[0]?.status], [[t.id], 'hidden'], `staff ${who} thấy bài ẩn`);
    assert.equal((await getThread(w, who, t.id)).status, 200);
  }
  assert.equal((await reply(w, 'admin', t.id)).status, 409, 'bài ẩn không trả lời');
  // Khôi phục.
  await w.ok(patchThread(w, 'admin', t.id, { status: 'open' }), 200);
  assert.equal((await getThread(w, 'student1', t.id)).status, 200);
  assert.deepEqual(ids(await listThreads(w, 'student1')), [t.id]);
  // Kiểm duyệt được ghi audit (đổi trạng thái), nhưng audit không chứa nội dung bài.
  const audits = (await w.audits()).filter((a) => a.action === 'discussion.thread.set_status');
  assert.deepEqual(audits.map((a) => JSON.parse(typeof a.details === 'string' ? a.details : JSON.stringify(a.details)).to), ['closed', 'open', 'hidden', 'open']);
  assert.ok(!JSON.stringify(await w.audits()).includes('Em chưa hiểu'), 'audit không chứa nội dung bài');
});

test('Xóa mềm bài: tác giả hoặc moderator; tác giả không tự khôi phục; dữ liệu không bị xóa cứng', async () => {
  const w = await setup();
  const t = await mkThread(w);
  assert.equal((await delThread(w, 'student2', t.id)).status, 403, 'học viên khác');
  const del = await delThread(w, 'student1', t.id);
  assert.equal(del.status, 204);
  // Với tác giả: bài đã biến mất (404), không gỡ ẩn được; với staff: còn nguyên, status hidden.
  assert.deepEqual([(await getThread(w, 'student1', t.id)).status, (await delThread(w, 'student1', t.id)).status, (await patchThread(w, 'student1', t.id, { status: 'open' })).status], [404, 404, 404]);
  assert.equal((await getThread(w, 'teacherA', t.id)).body.data.status, 'hidden');
  assert.equal((await delThread(w, 'teacherA', t.id)).status, 204, 'moderator xóa lại: idempotent');
  await w.ok(patchThread(w, 'teacherA', t.id, { status: 'open' }), 200); // chỉ moderator khôi phục được
  assert.equal((await getThread(w, 'student1', t.id)).status, 200);
  // Moderator xóa bài của học viên; Manager thì không.
  assert.equal((await delThread(w, 'manager', t.id)).status, 403);
  assert.equal((await delThread(w, 'teacherA', t.id)).status, 204);
  const hides = (await w.audits()).filter((a) => a.action === 'discussion.thread.hide');
  assert.equal(hides.length, 2);
  assert.ok(JSON.stringify(hides[0].details).includes('author') && JSON.stringify(hides[1].details).includes('moderator'));
});

test('Trả lời: ẩn/hiện bởi moderator, tác giả xóa mềm; trả lời ẩn biến mất với học viên; không nhầm bài khác', async () => {
  const w = await setup();
  const t = await mkThread(w); const other = await mkThread(w, 'student2', { title: 'Bài khác', body: 'Nội dung khác' });
  const r1 = await mkReply(w, 'student2', t.id, 'Mình cũng thắc mắc.');
  const r2 = await mkReply(w, 'teacherA', t.id, 'Cô trả lời đây.');
  const url = (id, rid) => `/discussions/${id}/replies/${rid}`;
  // Học viên không kiểm duyệt trả lời; không xóa trả lời của người khác.
  assert.equal((await w.call('patch', url(t.id, r1.id), tok(w, 'student1'), { status: 'hidden' })).status, 403);
  assert.equal((await w.call('delete', url(t.id, r2.id), tok(w, 'student2'))).status, 403);
  // Trả lời thuộc bài khác: 404 dù id tồn tại.
  assert.equal((await w.call('patch', url(other.id, r1.id), tok(w, 'teacherA'), { status: 'hidden' })).status, 404);
  assert.equal((await w.call('delete', url(other.id, r1.id), tok(w, 'student2'))).status, 404);
  // Moderator ẩn trả lời của học viên.
  const hid = await w.call('patch', url(t.id, r1.id), tok(w, 'teacherA'), { status: 'hidden' });
  assert.deepEqual([hid.status, hid.body.data.status], [200, 'hidden']);
  const stu = (await getThread(w, 'student1', t.id)).body;
  assert.deepEqual([stu.data.replies.map((x) => x.id), stu.data.replyCount, stu.pagination.totalItems], [[r2.id], 1, 1], 'học viên không thấy trả lời bị ẩn');
  assert.ok(!JSON.stringify(stu).includes('Mình cũng thắc mắc'), 'không lộ nội dung trả lời bị ẩn');
  const staff = (await getThread(w, 'teacherA', t.id)).body;
  assert.deepEqual(staff.data.replies.map((x) => [x.id, x.status]), [[r1.id, 'hidden'], [r2.id, 'visible']]);
  // Với học viên, trả lời đã ẩn là 404 (kể cả tác giả của nó); moderator hiện lại được.
  assert.equal((await w.call('delete', url(t.id, r1.id), tok(w, 'student2'))).status, 404);
  await w.ok(w.call('patch', url(t.id, r1.id), tok(w, 'admin'), { status: 'visible' }), 200);
  assert.equal((await getThread(w, 'student1', t.id)).body.data.replyCount, 2);
  // Tác giả xóa mềm trả lời của mình; số trả lời giảm; lastActivity không còn tính trả lời đã ẩn.
  assert.equal((await w.call('delete', url(t.id, r1.id), tok(w, 'student2'))).status, 204);
  assert.equal((await getThread(w, 'student1', t.id)).body.data.replyCount, 1);
  assert.equal((await w.call('delete', url(t.id, r2.id), tok(w, 'manager'))).status, 403);
  assert.equal((await w.audits()).filter((a) => a.action === 'discussion.reply.hide').length, 1);
});

test('Danh sách: bài có hoạt động mới nhất lên đầu; phân trang danh sách và trả lời', async () => {
  const w = await setup();
  const a = await mkThread(w, 'student1', { title: 'A', body: 'a' });
  w.setNow(at(T0, 1 * MIN)); const b = await mkThread(w, 'student1', { title: 'B', body: 'b' });
  w.setNow(at(T0, 2 * MIN)); const c = await mkThread(w, 'student1', { title: 'C', body: 'c' });
  assert.deepEqual(ids(await listThreads(w, 'student1')), [c.id, b.id, a.id]);
  w.setNow(at(T0, 3 * MIN)); await mkReply(w, 'teacherA', a.id, 'mới');
  assert.deepEqual(ids(await listThreads(w, 'student1')), [a.id, c.id, b.id], 'trả lời mới đẩy bài A lên đầu');
  const p1 = await listThreads(w, 'student1', '?pageSize=2&page=1'); const p2 = await listThreads(w, 'student1', '?pageSize=2&page=2');
  assert.deepEqual([ids(p1), ids(p2), p1.body.pagination.totalItems, p1.body.pagination.totalPages], [[a.id, c.id], [b.id], 3, 2]);
  // Trả lời phân trang theo cuộc trò chuyện.
  for (let i = 1; i <= 4; i += 1) { w.setNow(at(T0, (10 + i) * MIN)); await mkReply(w, 'student2', b.id, `r${i}`); }
  const r1 = await getThread(w, 'student1', b.id, '?pageSize=3&page=1'); const r2 = await getThread(w, 'student1', b.id, '?pageSize=3&page=2');
  assert.deepEqual([r1.body.data.replies.map((x) => x.body), r2.body.data.replies.map((x) => x.body), r1.body.pagination.totalItems], [['r1', 'r2', 'r3'], ['r4'], 4]);
  assert.equal(r1.body.data.replyCount, 4, 'replyCount là tổng, không phải số của trang');
});

test('Lớp đã lưu trữ: chỉ đọc (409 CLASS_ARCHIVED khi viết/sửa), kiểm duyệt của Admin vẫn được; học viên/giáo viên không còn thấy', async () => {
  const w = await setup();
  const t = await mkThread(w);
  await w.ok(w.call('patch', `/classes/${w.classA.id}`, tok(w, 'admin'), { status: 'archived' }), 200);
  assert.deepEqual([(await getThread(w, 'student1', t.id)).status, (await getThread(w, 'teacherA', t.id)).status], [404, 404]);
  assert.equal((await getThread(w, 'admin', t.id)).status, 200);
  assert.equal((await getThread(w, 'manager', t.id)).status, 200);
  for (const call of [newThread(w, 'admin'), reply(w, 'admin', t.id)]) { const r = await call; assert.deepEqual([r.status, r.body.error.code], [409, 'CLASS_ARCHIVED']); }
  assert.equal((await patchThread(w, 'admin', t.id, { status: 'hidden' })).status, 200, 'kiểm duyệt vẫn được');
});

test('Kiểm tra đầu vào: văn bản thuần (không lọc HTML), giới hạn độ dài, field lạ, phân trang; ký tự ngoài BMP không bị cắt đôi', async () => {
  const w = await setup();
  const bad = async (call, field, label) => { const r = await call; assert.equal(r.status, 422, `${label}: ${JSON.stringify(r.body)}`); if (field) assert.ok(r.body.error.details.some((d) => d.field === field), `${label}: thiếu lỗi ở ${field}`); };
  await bad(newThread(w, 'student1', { title: '   ', body: 'x' }), 'title', 'tiêu đề trống');
  await bad(newThread(w, 'student1', { title: 'x', body: '   ' }), 'body', 'nội dung trống');
  await bad(newThread(w, 'student1', { title: 'x'.repeat(201), body: 'x' }), 'title', 'tiêu đề 201');
  await bad(newThread(w, 'student1', { title: 'x', body: 'x'.repeat(5001) }), 'body', 'nội dung 5001');
  await bad(newThread(w, 'student1', { title: 'x', body: 'x', status: 'hidden' }), null, 'field lạ (status)');
  await bad(newThread(w, 'student1', { title: 'x', body: 'x', fileId: 1 }), null, 'đính kèm tệp không được hỗ trợ');
  await bad(newThread(w, 'student1', { body: 'x' }), 'title', 'thiếu tiêu đề');
  assert.equal((await newThread(w, 'student1', { title: 'x'.repeat(200), body: 'x'.repeat(5000) })).status, 201, 'đúng biên');
  const t = await mkThread(w);
  await bad(reply(w, 'student1', t.id, '  '), 'body', 'trả lời trống');
  await bad(reply(w, 'student1', t.id, 'x'.repeat(3001)), 'body', 'trả lời 3001');
  assert.equal((await reply(w, 'student1', t.id, 'x'.repeat(3000))).status, 201);
  await bad(patchThread(w, 'student1', t.id, {}), null, 'PATCH rỗng');
  await bad(patchThread(w, 'teacherA', t.id, { status: 'deleted' }), 'status', 'status lạ');
  await bad(w.call('patch', `/discussions/${t.id}/replies/1`, tok(w, 'teacherA'), { status: 'open' }), 'status', 'status trả lời lạ');
  await bad(listThreads(w, 'student1', '?pageSize=101'), 'pageSize', 'pageSize 101');
  await bad(listThreads(w, 'student1', '?status=weird'), 'status', 'lọc status lạ');
  await bad(w.call('delete', '/discussions/abc/replies/1', tok(w, 'admin')), null, 'id chữ');
  // Văn bản thuần: HTML được lưu và trả NGUYÊN VĂN (FE chịu trách nhiệm escape).
  const html = '<script>alert(1)</script> & "quote"';
  const h = await mkThread(w, 'student1', { title: '<b>Đậm</b>', body: html });
  assert.deepEqual([h.title, h.body], ['<b>Đậm</b>', html]);
  // Tiếng Việt + emoji: preview cắt theo KÝ TỰ (200), không chẻ đôi cặp surrogate; cả hai tầng cho cùng kết quả.
  const long = await mkThread(w, 'student1', { title: 'Emoji', body: '😀'.repeat(250) });
  const item = (await listThreads(w, 'student1')).body.data.find((x) => x.id === long.id);
  assert.equal(Array.from(item.preview).length, 200);
  assert.ok(Array.from(item.preview).every((c) => c === '😀'));
  const vi = await mkThread(w, 'student1', { title: 'Tiếng Việt', body: 'Ngữ pháp: thì hiện tại hoàn thành ạ?' });
  assert.equal(vi.body, 'Ngữ pháp: thì hiện tại hoàn thành ạ?');
});

// ============================================================================================
test('Lọc danh sách ở BE: ?q= (tiêu đề + nội dung, ký tự % _ là chữ thường) và ?mine=true; tổng số/phân trang tính trên kết quả đã lọc', async () => {
  const w = await setup();
  const a = await mkThread(w, 'student1', { title: 'Cách mở bài Task 2', body: 'Em chưa hiểu.' });
  const b = await mkThread(w, 'student2', { title: 'Hỏi về Listening', body: 'Phần map khó quá, cách nghe ra sao?' });
  const c = await mkThread(w, 'student2', { title: 'Giảm 50% thời gian?', body: 'ok_ok' });
  const L = async (who, qs) => { const r = await listThreads(w, who, qs); assert.equal(r.status, 200, JSON.stringify(r.body)); return r; };

  // Từ khóa khớp tiêu đề; khớp nội dung; không phân biệt hoa/thường; từ khóa toàn khoảng trắng = không lọc.
  assert.deepEqual(ids(await L('student1', '?q=m%E1%BB%9F%20b%C3%A0i')), [a.id]);
  assert.deepEqual(ids(await L('student1', '?q=LISTENING')), [b.id]);
  assert.deepEqual(ids(await L('student1', '?q=map')), [b.id]);
  assert.equal((await L('student1', '?q=%20%20')).body.data.length, 3);
  // % và _ do người dùng gõ không được thành ký tự đại diện: "50%" chỉ khớp bài c, "_" khớp đúng chữ "_" ở bài c.
  assert.deepEqual(ids(await L('student1', '?q=50%25')), [c.id]);
  assert.deepEqual(ids(await L('student1', '?q=_')), [c.id]);
  assert.deepEqual(ids(await L('student1', '?q=%25')), [c.id]);

  // mine=true: chỉ bài của chính người gọi; mine=false = không lọc; kết hợp với q; total đã lọc.
  assert.deepEqual(ids(await L('student2', '?mine=true')).sort(), [b.id, c.id].sort());
  assert.deepEqual(ids(await L('student1', '?mine=true')), [a.id]);
  assert.equal((await L('student1', '?mine=false')).body.data.length, 3);
  assert.deepEqual(ids(await L('student2', '?mine=true&q=listening')), [b.id]);
  const paged = await L('student2', '?mine=true&pageSize=1');
  assert.equal(paged.body.pagination.totalItems, 2);
  assert.equal(paged.body.data.length, 1);

  // Giá trị lạ bị từ chối; bài ẩn vẫn không lọt vào kết quả của học viên dù khớp từ khóa.
  assert.equal((await listThreads(w, 'student1', '?mine=yes')).status, 422);
  assert.equal((await listThreads(w, 'student1', `?q=${'x'.repeat(101)}`)).status, 422);
  await w.ok(w.call('patch', `/discussions/${b.id}`, w.tokens.teacherA, { status: 'hidden' }), 200);
  assert.deepEqual(ids(await L('student1', '?q=listening')), []);
  assert.deepEqual(ids(await L('teacherA', '?q=listening')), [b.id]);
});
