'use strict';
const test = require('node:test');
const { closeAllPools } = require('./helpers/testApp');
test.after(closeAllPools);
const assert = require('node:assert/strict');
const { buildWorld } = require('./helpers/world');

// ============================================================================================
// A. PHÂN QUYỀN THEO TÀI NGUYÊN (yêu cầu bắt buộc trong prompt)
// ============================================================================================
test('Teacher lớp A KHÔNG truy cập được lớp B (xem, roster, tiến độ), nhưng truy cập được lớp A', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, t)).status, 200);
  assert.equal((await w.call('get', `/classes/${w.classB.id}`, t)).status, 403);
  assert.equal((await w.call('get', `/classes/${w.classB.id}/enrollments`, t)).status, 403);
  assert.equal((await w.call('get', `/classes/${w.classB.id}/progress`, t)).status, 403);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/enrollments`, t)).status, 200);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/progress`, t)).status, 200);
});

test('Danh sách lớp/khóa học của Teacher chỉ gồm phần được phân công', async () => {
  const w = await buildWorld();
  const classes = await w.call('get', '/classes', w.tokens.teacherA);
  assert.deepEqual(classes.body.data.map((c) => c.id), [w.classA.id]);
  assert.equal(classes.body.pagination.totalItems, 1);
  const courses = await w.call('get', '/courses', w.tokens.teacherA);
  assert.deepEqual(courses.body.data.map((c) => c.id), [w.courseA.id]);
  assert.equal((await w.call('get', `/courses/${w.courseB.id}`, w.tokens.teacherA)).status, 403);
});

test('Teacher chỉ tạo/sửa bài học trong khóa học mình dạy; khóa học của giáo viên khác bị 403', async () => {
  const w = await buildWorld();
  const mine = await w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Bài 1' });
  assert.equal(mine.status, 201);
  const theirs = await w.call('post', `/courses/${w.courseB.id}/lessons`, w.tokens.teacherA, { title: 'Hack' });
  assert.equal(theirs.status, 403);
  // Bài học thuộc khóa B do teacher B tạo: teacher A không sửa/thêm tài nguyên được
  const lessonB = await w.ok(w.call('post', `/courses/${w.courseB.id}/lessons`, w.tokens.teacherB, { title: 'Bài B' }));
  assert.equal((await w.call('patch', `/lessons/${lessonB.id}`, w.tokens.teacherA, { title: 'Đã bị sửa' })).status, 403);
  assert.equal((await w.call('post', `/lessons/${lessonB.id}/resources`, w.tokens.teacherA, { type: 'link', title: 'x', externalUrl: 'https://a.co' })).status, 403);
  assert.equal((await w.call('get', `/lessons/${lessonB.id}`, w.tokens.teacherA)).status, 403);
});

test('Teacher mất quyền ngay khi bị gỡ khỏi lớp', async () => {
  const w = await buildWorld();
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, w.tokens.teacherA)).status, 200);
  assert.equal((await w.call('delete', `/classes/${w.classA.id}/teachers/${w.users.teacherA.userId}`, w.tokens.admin)).status, 204);
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, w.tokens.teacherA)).status, 403);
  assert.equal((await w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'x' })).status, 403);
});

test('Student chỉ thấy lớp/khóa học mình ghi danh và không thấy sĩ số', async () => {
  const w = await buildWorld();
  const s = w.tokens.student1;
  const classes = await w.call('get', '/classes', s);
  assert.deepEqual(classes.body.data.map((c) => c.id), [w.classA.id]);
  assert.ok(!('activeStudentCount' in classes.body.data[0]), 'học viên không được thấy sĩ số');
  assert.equal((await w.call('get', `/classes/${w.classB.id}`, s)).status, 403);
  assert.equal((await w.call('get', `/courses/${w.courseB.id}`, s)).status, 403);
  // Học viên chưa ghi danh lớp nào thì danh sách rỗng
  assert.equal((await w.call('get', '/classes', w.tokens.student2)).body.data.length, 0);
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, w.tokens.student2)).status, 403);
});

test('Student không xem được danh sách học viên / tiến độ cả lớp (dữ liệu cá nhân)', async () => {
  const w = await buildWorld();
  assert.equal((await w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.student1)).status, 403);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/progress`, w.tokens.student1)).status, 403);
});

test('Student và Manager không dùng được thao tác quản trị khóa học/lớp/ghi danh/phân công', async () => {
  const w = await buildWorld();
  for (const role of ['student1', 'manager', 'teacherA']) {
    const t = w.tokens[role];
    assert.equal((await w.call('post', '/courses', t, { code: 'zz', title: 'x' })).status, 403, `${role} tạo course`);
    assert.equal((await w.call('patch', `/courses/${w.courseA.id}`, t, { title: 'x' })).status, 403, `${role} sửa course`);
    assert.equal((await w.call('post', '/classes', t, { courseId: w.courseA.id, code: 'zz', name: 'x' })).status, 403, `${role} tạo class`);
    assert.equal((await w.call('patch', `/classes/${w.classA.id}`, t, { name: 'x' })).status, 403, `${role} sửa class`);
    assert.equal((await w.call('post', `/classes/${w.classA.id}/teachers`, t, { teacherId: w.users.teacherB.userId })).status, 403, `${role} phân công`);
    assert.equal((await w.call('post', `/classes/${w.classA.id}/enrollments`, t, { studentId: w.users.student2.userId })).status, 403, `${role} ghi danh`);
  }
});

test('Manager xem được mọi lớp/khóa/roster/tiến độ nhưng KHÔNG tạo bài học', async () => {
  const w = await buildWorld();
  const m = w.tokens.manager;
  assert.equal((await w.call('get', '/classes', m)).body.pagination.totalItems, 2);
  assert.equal((await w.call('get', `/classes/${w.classB.id}`, m)).status, 200);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/enrollments`, m)).status, 200);
  assert.equal((await w.call('get', `/classes/${w.classA.id}/progress`, m)).status, 200);
  assert.equal((await w.call('post', `/courses/${w.courseA.id}/lessons`, m, { title: 'x' })).status, 403);
});

test('Chưa đăng nhập: mọi route học tập trả 401', async () => {
  const w = await buildWorld();
  for (const [m, u] of [['get', '/courses'], ['get', '/classes'], ['get', `/classes/${w.classA.id}`], ['get', '/lessons/1'], ['get', '/me/progress'], ['put', '/lessons/1/progress']]) {
    assert.equal((await w.call(m, u, null, m === 'put' ? {} : undefined)).status, 401, `${m} ${u}`);
  }
});

test('Học viên rút khỏi lớp (withdrawn) mất quyền truy cập lớp/khóa học', async () => {
  const w = await buildWorld();
  const enr = (await w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.admin)).body.data[0];
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enr.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, w.tokens.student1)).status, 403);
  assert.equal((await w.call('get', '/courses', w.tokens.student1)).body.data.length, 0);
});

test('Khóa học nháp bị ẩn với học viên dù đã ghi danh', async () => {
  const w = await buildWorld();
  await w.ok(w.call('patch', `/courses/${w.courseA.id}`, w.tokens.admin, { status: 'draft' }), 200);
  assert.equal((await w.call('get', `/courses/${w.courseA.id}`, w.tokens.student1)).status, 403);
  assert.equal((await w.call('get', '/courses', w.tokens.student1)).body.data.length, 0);
  assert.equal((await w.call('get', `/classes/${w.classA.id}`, w.tokens.student1)).status, 403);
});

// ============================================================================================
// B. GHI DANH, PHÂN CÔNG, SĨ SỐ
// ============================================================================================
test('Ghi danh: trùng => 409 ALREADY_ENROLLED; hết chỗ => 409 CLASS_FULL; rút rồi ghi danh lại được', async () => {
  const w = await buildWorld();
  const small = await w.ok(w.call('post', '/classes', w.tokens.admin, { courseId: w.courseA.id, code: 'small', name: 'Lớp nhỏ', capacity: 1, status: 'active' }));
  const url = `/classes/${small.id}/enrollments`;
  const first = await w.call('post', url, w.tokens.admin, { studentId: w.users.student1.userId });
  assert.equal(first.status, 201);
  const dup = await w.call('post', url, w.tokens.admin, { studentId: w.users.student1.userId });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'ALREADY_ENROLLED');
  const full = await w.call('post', url, w.tokens.admin, { studentId: w.users.student2.userId });
  assert.equal(full.status, 409);
  assert.equal(full.body.error.code, 'CLASS_FULL');
  // student1 rút => nhường chỗ => student2 vào được => student1 không vào lại được vì đầy
  await w.ok(w.call('patch', `${url}/${first.body.data.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await w.call('post', url, w.tokens.admin, { studentId: w.users.student2.userId })).status, 201);
  assert.equal((await w.call('post', url, w.tokens.admin, { studentId: w.users.student1.userId })).body.error.code, 'CLASS_FULL');
});

test('Ghi danh học viên cũ đã rút: kích hoạt lại, không tạo dòng mới', async () => {
  const w = await buildWorld();
  const url = `/classes/${w.classA.id}/enrollments`;
  const enr = (await w.call('get', url, w.tokens.admin)).body.data[0];
  await w.ok(w.call('patch', `${url}/${enr.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  const again = await w.call('post', url, w.tokens.admin, { studentId: w.users.student1.userId });
  assert.equal(again.status, 201);
  assert.equal(again.body.data.id, enr.id, 'cùng enrollment được kích hoạt lại');
  assert.equal(again.body.data.status, 'active');
  assert.equal((await w.call('get', url, w.tokens.admin)).body.pagination.totalItems, 1);
});

test('Chỉ tài khoản Student đang hoạt động mới ghi danh được; lớp đã hoàn thành/lưu trữ không nhận thêm', async () => {
  const w = await buildWorld();
  const url = `/classes/${w.classA.id}/enrollments`;
  assert.equal((await w.call('post', url, w.tokens.admin, { studentId: w.users.teacherB.userId })).status, 422);
  assert.equal((await w.call('post', url, w.tokens.admin, { studentId: 99999 })).status, 422);
  await w.ok(w.call('patch', `/classes/${w.classA.id}`, w.tokens.admin, { status: 'completed' }), 200);
  assert.equal((await w.call('post', url, w.tokens.admin, { studentId: w.users.student2.userId })).status, 409);
});

test('Phân công: chỉ Teacher đang hoạt động; trùng => 409; có audit', async () => {
  const w = await buildWorld();
  const url = `/classes/${w.classA.id}/teachers`;
  assert.equal((await w.call('post', url, w.tokens.admin, { teacherId: w.users.student1.userId })).status, 422, 'không phân công student');
  assert.equal((await w.call('post', url, w.tokens.admin, { teacherId: w.users.manager.userId })).status, 422, 'không phân công manager');
  assert.equal((await w.call('post', url, w.tokens.admin, { teacherId: w.users.teacherA.userId })).status, 409);
  const added = await w.call('post', url, w.tokens.admin, { teacherId: w.users.teacherB.userId });
  assert.equal(added.status, 201);
  assert.equal(added.body.data.teachers.length, 2);
  assert.ok((await w.audits()).some((a) => a.action === 'class.assign_teacher'));
  assert.equal((await w.call('delete', `${url}/${w.users.student1.userId}`, w.tokens.admin)).status, 404);
});

test('Cập nhật lớp: kiểm tra ngày sau khi gộp dữ liệu cũ; không hạ sĩ số dưới số học viên đang học', async () => {
  const w = await buildWorld();
  await w.ok(w.call('patch', `/classes/${w.classA.id}`, w.tokens.admin, { startDate: '2026-03-10' }), 200);
  const bad = await w.call('patch', `/classes/${w.classA.id}`, w.tokens.admin, { endDate: '2026-03-01' });
  assert.equal(bad.status, 422);
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const low = await w.call('patch', `/classes/${w.classA.id}`, w.tokens.admin, { capacity: 1 });
  assert.equal(low.status, 409);
  assert.equal(low.body.error.code, 'CLASS_CAPACITY_TOO_LOW');
});

// ============================================================================================
// C. VALIDATE ĐẦU VÀO
// ============================================================================================
test('Validate khóa học/lớp: mã chuẩn hóa IN HOA, trùng mã 409, ngày sai/field lạ 422', async () => {
  const w = await buildWorld();
  const c = await w.call('post', '/courses', w.tokens.admin, { code: ' ielts-x1 ', title: 'X' });
  assert.equal(c.status, 201);
  assert.equal(c.body.data.code, 'IELTS-X1');
  assert.equal(c.body.data.status, 'draft', 'mặc định là nháp');
  assert.equal((await w.call('post', '/courses', w.tokens.admin, { code: 'IELTS-X1', title: 'Y' })).status, 409);
  assert.equal((await w.call('post', '/courses', w.tokens.admin, { code: 'a b', title: 'Y' })).status, 422);
  assert.equal((await w.call('post', '/courses', w.tokens.admin, { code: 'ok1', title: 'Y', createdBy: 1 })).status, 422, 'field lạ bị từ chối');
  const base = { courseId: w.courseA.id, code: 'k1', name: 'K1' };
  assert.equal((await w.call('post', '/classes', w.tokens.admin, { ...base, startDate: '2026-02-31' })).status, 422, 'ngày không tồn tại');
  assert.equal((await w.call('post', '/classes', w.tokens.admin, { ...base, startDate: '2026-05-01', endDate: '2026-04-01' })).status, 422);
  assert.equal((await w.call('post', '/classes', w.tokens.admin, { ...base, capacity: 0 })).status, 422);
  assert.equal((await w.call('post', '/classes', w.tokens.admin, { ...base, courseId: 9999 })).status, 422, 'khóa học không tồn tại');
  assert.equal((await w.call('get', '/classes/abc', w.tokens.admin)).status, 422);
  assert.equal((await w.call('get', '/classes/9999', w.tokens.admin)).status, 404);
});

test('Tài nguyên bài học chỉ nhận URL http/https (chặn javascript:, data:, file:)', async () => {
  const w = await buildWorld();
  const lesson = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Bài 1' }));
  const url = `/lessons/${lesson.id}/resources`;
  for (const bad of ['javascript:alert(1)', 'data:text/html;base64,AAAA', 'file:///etc/passwd', 'not a url', 'ftp://x.co/a']) {
    assert.equal((await w.call('post', url, w.tokens.teacherA, { type: 'link', title: 'x', externalUrl: bad })).status, 422, bad);
  }
  const good = await w.call('post', url, w.tokens.teacherA, { type: 'video', title: 'Video', externalUrl: 'https://youtu.be/abc' });
  assert.equal(good.status, 201);
  assert.equal((await w.call('get', `/lessons/${lesson.id}`, w.tokens.teacherA)).body.data.resources.length, 1);
  assert.equal((await w.call('delete', `${url}/${good.body.data.id}`, w.tokens.teacherA)).status, 204);
  assert.equal((await w.call('delete', `${url}/${good.body.data.id}`, w.tokens.teacherA)).status, 404);
});

// ============================================================================================
// D. BÀI HỌC & TIẾN ĐỘ
// ============================================================================================
async function lessonsFor(w, n = 2) {
  const ids = [];
  for (let i = 1; i <= n; i += 1) {
    ids.push((await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: `Bài ${i}`, status: 'published', content: `Nội dung ${i}` }))).id);
  }
  return ids;
}

test('Bài nháp chỉ staff thấy; học viên không thấy trong danh sách và nhận 404 khi truy cập trực tiếp', async () => {
  const w = await buildWorld();
  const [pub] = await lessonsFor(w, 1);
  const draft = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Nháp' }));
  assert.equal(draft.status, 'draft');
  assert.equal((await w.call('get', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA)).body.data.length, 2);
  const forStudent = await w.call('get', `/courses/${w.courseA.id}/lessons`, w.tokens.student1);
  assert.deepEqual(forStudent.body.data.map((l) => l.id), [pub]);
  assert.ok(!('content' in forStudent.body.data[0]), 'danh sách không kèm nội dung đầy đủ');
  assert.equal((await w.call('get', `/lessons/${draft.id}`, w.tokens.student1)).status, 404);
  assert.equal((await w.call('get', `/lessons/${pub}`, w.tokens.student1)).body.data.content, 'Nội dung 1');
  assert.equal((await w.call('get', `/lessons/${pub}`, w.tokens.student2)).status, 403, 'chưa ghi danh');
  // Vị trí tự động tăng dần
  assert.deepEqual((await w.call('get', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA)).body.data.map((l) => l.position), [1, 2]);
});

test('Tiến độ: in_progress -> completed; completed là trạng thái dính; /me/progress tính phần trăm', async () => {
  const w = await buildWorld();
  const [l1, l2] = await lessonsFor(w, 2);
  const s = w.tokens.student1;
  const a = await w.call('put', `/lessons/${l1}/progress`, s, { status: 'in_progress', lastPositionSeconds: 30 });
  assert.equal(a.status, 200);
  assert.equal(a.body.data.status, 'in_progress');
  assert.equal(a.body.data.lastPositionSeconds, 30);
  const b = await w.call('put', `/lessons/${l1}/progress`, s, { status: 'completed' });
  assert.equal(b.body.data.status, 'completed');
  assert.equal(b.body.data.lastPositionSeconds, 30, 'không gửi vị trí thì giữ nguyên');
  assert.ok(b.body.data.completedAt);
  // Request cũ từ tab khác gửi in_progress không được hạ bài đã hoàn thành
  const stale = await w.call('put', `/lessons/${l1}/progress`, s, { status: 'in_progress', lastPositionSeconds: 45 });
  assert.equal(stale.body.data.status, 'completed');
  assert.equal(stale.body.data.lastPositionSeconds, 45);

  const me = (await w.call('get', '/me/progress', s)).body.data;
  assert.equal(me.length, 1);
  assert.deepEqual([me[0].totalLessons, me[0].completedLessons, me[0].percent], [2, 1, 50]);
  const detail = (await w.call('get', `/me/classes/${w.classA.id}/progress`, s)).body.data;
  assert.deepEqual(detail.lessons.map((l) => l.status), ['completed', 'not_started']);
  assert.ok(l2);
  // Giáo viên thấy tiến độ cả lớp
  const cls = (await w.call('get', `/classes/${w.classA.id}/progress`, w.tokens.teacherA)).body.data;
  assert.equal(cls.studentCount, 1);
  assert.equal(cls.averagePercent, 50);
  assert.equal(cls.students[0].student.fullName, w.users.student1.fullName);
});

test('Tiến độ: chỉ Student đã ghi danh; bài nháp 404; Teacher/Manager không ghi tiến độ; học viên chưa ghi danh 403', async () => {
  const w = await buildWorld();
  const [l1] = await lessonsFor(w, 1);
  const draft = await w.ok(w.call('post', `/courses/${w.courseA.id}/lessons`, w.tokens.teacherA, { title: 'Nháp' }));
  const body = { status: 'completed' };
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.student2, body)).status, 403);
  assert.equal((await w.call('put', `/lessons/${draft.id}/progress`, w.tokens.student1, body)).status, 404);
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.teacherA, body)).status, 403);
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.manager, body)).status, 403);
  assert.equal((await w.call('get', '/me/progress', w.tokens.teacherA)).status, 403);
  // Validate: 'not_started' và field lạ (ví dụ cố tự đặt completedAt/userId) bị từ chối
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.student1, { status: 'not_started' })).status, 422);
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.student1, { status: 'completed', completedAt: '2020-01-01', userId: 5 })).status, 422);
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, w.tokens.student1, { status: 'in_progress', lastPositionSeconds: -5 })).status, 422);
});

test('Học viên ghi danh 2 lớp cùng khóa học: bắt buộc gửi classId và tiến độ tách theo lớp', async () => {
  const w = await buildWorld();
  const [l1] = await lessonsFor(w, 1);
  const class2 = await w.ok(w.call('post', '/classes', w.tokens.admin, { courseId: w.courseA.id, code: 'class-a2', name: 'Lớp A2', status: 'active' }));
  await w.ok(w.call('post', `/classes/${class2.id}/enrollments`, w.tokens.admin, { studentId: w.users.student1.userId }));
  const s = w.tokens.student1;
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, s, { status: 'completed' })).status, 422);
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, s, { status: 'completed', classId: w.classB.id })).status, 403, 'không ghi danh lớp B');
  assert.equal((await w.call('put', `/lessons/${l1}/progress`, s, { status: 'completed', classId: class2.id })).status, 200);
  const me = (await w.call('get', '/me/progress', s)).body.data;
  const byClass = Object.fromEntries(me.map((x) => [x.classId, x.completedLessons]));
  assert.deepEqual(byClass, { [w.classA.id]: 0, [class2.id]: 1 });
});

test('Audit ghi lại thao tác quản trị học tập và không chứa dữ liệu nhạy cảm', async () => {
  const w = await buildWorld();
  const audits = await w.audits();
  const actions = audits.map((a) => a.action);
  for (const a of ['course.create', 'class.create', 'class.assign_teacher', 'enrollment.create']) assert.ok(actions.includes(a), a);
  assert.ok(audits.every((a) => a.actorId === w.users.admin.userId));
  assert.ok(!JSON.stringify(audits).toLowerCase().includes('password'));
});
