'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, seedUser, login, bearer, request } = require('./helpers/testApp');

async function setup() {
  const ctx = buildTestApp();
  const users = {
    admin: await seedUser(ctx.repos, { email: 'admin@x.co', roleCode: 'admin' }),
    manager: await seedUser(ctx.repos, { email: 'manager@x.co', roleCode: 'manager' }),
    teacher: await seedUser(ctx.repos, { email: 'teacher@x.co', roleCode: 'teacher' }),
    student: await seedUser(ctx.repos, { email: 'student@x.co', roleCode: 'student' }),
    other: await seedUser(ctx.repos, { email: 'other@x.co', roleCode: 'student' }),
  };
  const tokens = {};
  for (const [name, u] of Object.entries(users)) tokens[name] = (await login(ctx.app, u.email)).token;
  return { ...ctx, users, tokens };
}

test('Chưa đăng nhập: mọi route /users trả 401', async () => {
  const { app } = await setup();
  assert.equal((await request(app).get('/api/v1/users')).status, 401);
  assert.equal((await request(app).post('/api/v1/users').send({})).status, 401);
  assert.equal((await request(app).get('/api/v1/users/1')).status, 401);
});

test('Student KHÔNG gọi được các API Admin (list/create/status)', async () => {
  const { app, tokens, users, state } = await setup();
  const t = tokens.student;
  assert.equal((await request(app).get('/api/v1/users').set(bearer(t))).status, 403);
  const create = await request(app).post('/api/v1/users').set(bearer(t))
    .send({ email: 'evil@x.co', password: 'Sup3r-secret-pass', fullName: 'Evil', roleCode: 'admin' });
  assert.equal(create.status, 403);
  assert.ok(!state.users.some((u) => u.email === 'evil@x.co'), 'không user nào được tạo');
  const lock = await request(app).patch(`/api/v1/users/${users.other.userId}/status`).set(bearer(t)).send({ status: 'locked' });
  assert.equal(lock.status, 403);
  assert.equal(state.users.find((u) => u.userId === users.other.userId).status, 'active', 'trạng thái không đổi');
});

test('Teacher và Manager cũng không dùng được API quản trị user', async () => {
  const { app, tokens } = await setup();
  for (const role of ['teacher', 'manager']) {
    assert.equal((await request(app).get('/api/v1/users').set(bearer(tokens[role]))).status, 403, role);
  }
});

test('Admin xem danh sách có phân trang và không lộ password hash', async () => {
  const { app, tokens } = await setup();
  const res = await request(app).get('/api/v1/users?pageSize=2&page=1').set(bearer(tokens.admin));
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 2);
  assert.deepEqual(res.body.pagination, { page: 1, pageSize: 2, totalItems: 5, totalPages: 3 });
  assert.ok(!JSON.stringify(res.body).toLowerCase().includes('hash'));
});

test('Danh sách: pageSize vượt giới hạn bị từ chối 422', async () => {
  const { app, tokens } = await setup();
  assert.equal((await request(app).get('/api/v1/users?pageSize=1000').set(bearer(tokens.admin))).status, 422);
});

test('Admin tạo được user với vai trò bất kỳ và có ghi audit', async () => {
  const { app, tokens, state } = await setup();
  const res = await request(app).post('/api/v1/users').set(bearer(tokens.admin))
    .send({ email: 'new.teacher@x.co', password: 'Sup3r-secret-pass', fullName: 'GV Mới', roleCode: 'teacher' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.role, 'teacher');
  assert.equal(state.audits.at(-1).action, 'user.create');
  assert.ok(!JSON.stringify(state.audits).includes('Sup3r-secret-pass'), 'audit không chứa mật khẩu');
});

test('Student chỉ xem được hồ sơ của chính mình, không xem được người khác', async () => {
  const { app, tokens, users } = await setup();
  assert.equal((await request(app).get(`/api/v1/users/${users.student.userId}`).set(bearer(tokens.student))).status, 200);
  assert.equal((await request(app).get(`/api/v1/users/${users.other.userId}`).set(bearer(tokens.student))).status, 403);
  assert.equal((await request(app).get(`/api/v1/users/${users.other.userId}`).set(bearer(tokens.admin))).status, 200);
});

test('Chống leo thang đặc quyền: Student không tự đổi role/email, chỉ sửa fullName/phone', async () => {
  const { app, tokens, users, state } = await setup();
  const id = users.student.userId;
  const url = `/api/v1/users/${id}`;
  const promote = await request(app).patch(url).set(bearer(tokens.student)).send({ roleCode: 'admin' });
  assert.equal(promote.status, 403);
  assert.equal((await request(app).patch(url).set(bearer(tokens.student)).send({ email: 'hijack@x.co' })).status, 403);
  assert.equal(state.users.find((u) => u.userId === id).roleCode, 'student');
  const ok = await request(app).patch(url).set(bearer(tokens.student)).send({ fullName: 'Tên Mới', phone: '0901234567' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.fullName, 'Tên Mới');
  // Sửa hồ sơ người khác
  assert.equal((await request(app).patch(`/api/v1/users/${users.other.userId}`).set(bearer(tokens.student)).send({ fullName: 'Hack' })).status, 403);
});

test('Admin đổi role người khác được (có audit) nhưng không tự đổi role hoặc tự khóa mình', async () => {
  const { app, tokens, users, state } = await setup();
  const change = await request(app).patch(`/api/v1/users/${users.student.userId}`).set(bearer(tokens.admin)).send({ roleCode: 'teacher' });
  assert.equal(change.status, 200);
  assert.equal(change.body.data.role, 'teacher');
  assert.equal(state.audits.at(-1).action, 'user.change_role');
  const self = users.admin.userId;
  assert.equal((await request(app).patch(`/api/v1/users/${self}`).set(bearer(tokens.admin)).send({ roleCode: 'student' })).status, 403);
  assert.equal((await request(app).patch(`/api/v1/users/${self}/status`).set(bearer(tokens.admin)).send({ status: 'locked' })).status, 403);
});

test('Validate: id không phải số, status/role sai, body rỗng đều bị 422', async () => {
  const { app, tokens, users } = await setup();
  const a = tokens.admin;
  assert.equal((await request(app).get('/api/v1/users/abc').set(bearer(a))).status, 422);
  assert.equal((await request(app).patch(`/api/v1/users/${users.student.userId}/status`).set(bearer(a)).send({ status: 'deleted' })).status, 422);
  assert.equal((await request(app).patch(`/api/v1/users/${users.student.userId}`).set(bearer(a)).send({})).status, 422);
  assert.equal((await request(app).get('/api/v1/users/9999').set(bearer(a))).status, 404);
});
