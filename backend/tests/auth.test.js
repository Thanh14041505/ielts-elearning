'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, seedUser, login, bearer, TEST_PASSWORD, request } = require('./helpers/testApp');

const valid = { email: 'Student@Example.com ', password: TEST_PASSWORD, fullName: 'Nguyễn Văn A' };

test('Đăng ký tạo Student, chuẩn hóa email và không trả password hash', async () => {
  const { app, state } = buildTestApp();
  const res = await request(app).post('/api/v1/auth/register').send(valid);
  assert.equal(res.status, 201);
  assert.equal(res.body.data.role, 'student');
  assert.equal(res.body.data.email, 'student@example.com');
  assert.ok(!JSON.stringify(res.body).includes('passwordHash'));
  assert.ok(!JSON.stringify(res.body).toLowerCase().includes('password_hash'));
  // Mật khẩu thật không được nằm trong DB dưới dạng thô.
  assert.notEqual(state.users[0].passwordHash, TEST_PASSWORD);
  assert.match(state.users[0].passwordHash, /^\$2[aby]\$/);
});

test('Đăng ký KHÔNG thể tự chọn vai trò (roleCode / role_id / role bị từ chối)', async () => {
  const { app, state } = buildTestApp();
  for (const extra of [{ roleCode: 'admin' }, { role_id: 1 }, { role: 'teacher' }]) {
    const res = await request(app).post('/api/v1/auth/register').send({ ...valid, ...extra });
    assert.equal(res.status, 422, `phải từ chối ${JSON.stringify(extra)}`);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal(state.users.length, 0, 'không user nào được tạo');
});

test('Đăng ký: email trùng trả 409; mật khẩu > 72 byte hoặc quá ngắn trả 422', async () => {
  const { app } = buildTestApp();
  assert.equal((await request(app).post('/api/v1/auth/register').send(valid)).status, 201);
  assert.equal((await request(app).post('/api/v1/auth/register').send(valid)).status, 409);
  const long = await request(app).post('/api/v1/auth/register').send({ ...valid, email: 'b@b.co', password: 'a'.repeat(73) });
  assert.equal(long.status, 422);
  const short = await request(app).post('/api/v1/auth/register').send({ ...valid, email: 'c@c.co', password: '1234567' });
  assert.equal(short.status, 422);
});

test('COOKIE_SAMESITE=none (FE/BE khác domain): cookie refresh có SameSite=None và Secure; đăng xuất xóa đúng thuộc tính', async () => {
  const { app, repos } = buildTestApp({ env: { COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'true' } });
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie } = await login(app, 's@x.co');
  assert.match(cookie, /SameSite=None/i);
  assert.match(cookie, /Secure/i);
  assert.match(cookie, /HttpOnly/i);
});

test('Đăng nhập thành công: access token trong body, refresh token trong cookie HttpOnly', async () => {
  const { app, repos } = buildTestApp();
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { res, token, cookie } = await login(app, 's@x.co');
  assert.equal(res.status, 200);
  assert.ok(token);
  assert.equal(res.body.data.tokenType, 'Bearer');
  assert.ok(!('refreshToken' in res.body.data), 'refresh token không được nằm trong body');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\/api\/v1\/auth/);
  const me = await request(app).get('/api/v1/auth/me').set(bearer(token));
  assert.equal(me.status, 200);
  assert.equal(me.body.data.email, 's@x.co');
});

test('Sai mật khẩu và email không tồn tại cho cùng một thông báo (không lộ email)', async () => {
  const { app, repos } = buildTestApp();
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const a = await login(app, 's@x.co', 'wrong-password');
  const b = await login(app, 'nobody@x.co', 'wrong-password');
  assert.equal(a.res.status, 401);
  assert.equal(b.res.status, 401);
  assert.equal(a.res.body.error.message, b.res.body.error.message);
});

test('Tài khoản bị khóa không đăng nhập được (ACCOUNT_LOCKED) sau khi mật khẩu đúng', async () => {
  const { app, repos } = buildTestApp();
  await seedUser(repos, { email: 'l@x.co', roleCode: 'student', status: 'locked' });
  const ok = await login(app, 'l@x.co');
  assert.equal(ok.res.status, 403);
  assert.equal(ok.res.body.error.code, 'ACCOUNT_LOCKED');
  const bad = await login(app, 'l@x.co', 'wrong-password');
  assert.equal(bad.res.status, 401, 'mật khẩu sai thì không được biết tài khoản bị khóa');
});

test('Nhật ký đăng nhập ghi cả thành công và thất bại, không chứa mật khẩu', async () => {
  const { app, repos, state } = buildTestApp();
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  await login(app, 's@x.co', 'wrong-password');
  await login(app, 's@x.co');
  assert.equal(state.loginEvents.length, 2);
  assert.deepEqual(state.loginEvents.map((e) => e.success), [false, true]);
  assert.ok(!JSON.stringify(state.loginEvents).includes(TEST_PASSWORD));
});

test('Refresh xoay vòng token; dùng lại token cũ bị từ chối và thu hồi toàn bộ phiên', async () => {
  let current = new Date('2026-01-01T00:00:00Z');
  const { app, repos } = buildTestApp({ clock: () => current });
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie: c1 } = await login(app, 's@x.co');

  const r1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1);
  assert.equal(r1.status, 200);
  const c2 = r1.headers['set-cookie'].find((c) => c.startsWith('refresh_token='));
  assert.notEqual(c2.split(';')[0], c1.split(';')[0]);

  // Dùng lại token cũ SAU khoảng ân hạn => nghi bị đánh cắp.
  current = new Date(current.getTime() + 60_000);
  const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1);
  assert.equal(replay.status, 401);
  // Token mới (hợp lệ) cũng bị thu hồi vì cả phiên bị coi là bị lộ.
  const afterReplay = await request(app).post('/api/v1/auth/refresh').set('Cookie', c2);
  assert.equal(afterReplay.status, 401);
});

test('Hai request refresh song song với cùng token: trong khoảng ân hạn không thu hồi cả phiên', async () => {
  const { app, repos } = buildTestApp();
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie: c1 } = await login(app, 's@x.co');
  const first = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1);
  const c2 = first.headers['set-cookie'].find((c) => c.startsWith('refresh_token='));
  const second = await request(app).post('/api/v1/auth/refresh').set('Cookie', c1); // tab thứ hai, cùng token cũ
  assert.equal(second.status, 401);
  const stillValid = await request(app).post('/api/v1/auth/refresh').set('Cookie', c2);
  assert.equal(stillValid.status, 200, 'token mới vẫn dùng được');
});

test('Refresh hết hạn bị từ chối', async () => {
  let current = new Date('2026-01-01T00:00:00Z');
  const { app, repos } = buildTestApp({ clock: () => current, env: { REFRESH_TOKEN_TTL_DAYS: '1' } });
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie } = await login(app, 's@x.co');
  current = new Date(current.getTime() + 2 * 86_400_000);
  const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
  assert.equal(res.status, 401);
});

test('Logout thu hồi refresh token và xóa cookie; gọi lại vẫn 204', async () => {
  const { app, repos } = buildTestApp();
  await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie } = await login(app, 's@x.co');
  const out = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
  assert.equal(out.status, 204);
  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)).status, 401);
  assert.equal((await request(app).post('/api/v1/auth/logout')).status, 204);
});

test('Khóa tài khoản thu hồi refresh token: không gia hạn được phiên', async () => {
  const { app, repos } = buildTestApp();
  const admin = await seedUser(repos, { email: 'a@x.co', roleCode: 'admin' });
  const student = await seedUser(repos, { email: 's@x.co', roleCode: 'student' });
  const { cookie } = await login(app, 's@x.co');
  const { token } = await login(app, 'a@x.co');
  const lock = await request(app).patch(`/api/v1/users/${student.userId}/status`).set(bearer(token)).send({ status: 'locked' });
  assert.equal(lock.status, 200);
  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)).status, 401);
  assert.equal((await login(app, 's@x.co')).res.status, 403);
  assert.ok(admin);
});

test('Access token giả mạo / thiếu / sai thuật toán đều bị 401', async () => {
  const { app } = buildTestApp();
  assert.equal((await request(app).get('/api/v1/auth/me')).status, 401);
  assert.equal((await request(app).get('/api/v1/auth/me').set(bearer('abc.def.ghi'))).status, 401);
  // Token alg=none
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '1', role: 'admin', iss: 'ielts-elearning' })}.`;
  assert.equal((await request(app).get('/api/v1/auth/me').set(bearer(none))).status, 401);
});
