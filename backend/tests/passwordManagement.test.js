'use strict';
/**
 * AUTH-06: đổi mật khẩu (tự đổi) và Admin đặt lại mật khẩu.
 * Chạy được trên cả repository giả lập (mặc định) lẫn MySQL thật (TEST_DB=1, xem scripts/run-integration-tests.js).
 * Điểm cần chứng minh: (1) mật khẩu cũ hết tác dụng, (2) phiên cũ bị thu hồi, (3) không lộ hash/mật khẩu qua response, audit,
 * (4) phân quyền: chỉ Admin được đặt lại và không cho chính mình, (5) lỗi sai mật khẩu hiện tại KHÔNG phải 401.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, seedUser, login, bearer, TEST_PASSWORD, request, closeAllPools } = require('./helpers/testApp');
const { generateTemporaryPassword } = require('../src/utils/passwords');

test.after(closeAllPools);

// Dựng app + 3 người dùng; tự chọn tầng repository theo TEST_DB để cùng bộ test chạy cả hai tầng.
async function build() {
  const ctx = buildTestApp({ real: process.env.TEST_DB === '1' });
  if (ctx.reset) await ctx.reset();
  const admin = await seedUser(ctx.repos, { email: 'admin@x.co', roleCode: 'admin' });
  const teacher = await seedUser(ctx.repos, { email: 'teacher@x.co', roleCode: 'teacher' });
  const student = await seedUser(ctx.repos, { email: 'student@x.co', roleCode: 'student' });
  return { ...ctx, admin, teacher, student };
}
const NEW_PASSWORD = 'Another-Strong-Pass-9';
const change = (app, token, body) => request(app).post('/api/v1/auth/change-password').set(bearer(token)).send(body);
const reset = (app, token, id, body) => {
  const r = request(app).post(`/api/v1/users/${id}/reset-password`).set(bearer(token));
  return body === undefined ? r : r.send(body);
};
const refreshCookie = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('refresh_token='));

// ----------------------------- Đổi mật khẩu của chính mình -----------------------------

test('Đổi mật khẩu thành công: mật khẩu cũ hết tác dụng, mật khẩu mới đăng nhập được, trả phiên mới', async () => {
  const { app } = await build();
  const { token } = await login(app, 'student@x.co');
  const res = await change(app, token, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.tokenType, 'Bearer');
  assert.ok(res.body.data.accessToken);
  assert.match(refreshCookie(res), /HttpOnly/i, 'cookie refresh mới phải HttpOnly');
  assert.ok(!('refreshToken' in res.body.data), 'refresh token không nằm trong body');
  // Token trong response dùng được ngay.
  assert.equal((await request(app).get('/api/v1/auth/me').set(bearer(res.body.data.accessToken))).status, 200);

  assert.equal((await login(app, 'student@x.co', TEST_PASSWORD)).res.status, 401, 'mật khẩu cũ không còn đăng nhập được');
  assert.equal((await login(app, 'student@x.co', NEW_PASSWORD)).res.status, 200, 'mật khẩu mới đăng nhập được');
});

test('Đổi mật khẩu thu hồi MỌI phiên cũ nhưng giữ thiết bị đang đổi (cookie mới refresh được)', async () => {
  const { app } = await build();
  const deviceA = await login(app, 'student@x.co'); // thiết bị đang đổi mật khẩu
  const deviceB = await login(app, 'student@x.co'); // thiết bị khác (vd máy bị mượn)
  const res = await change(app, deviceA.token, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 200);

  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', deviceB.cookie)).status, 401, 'phiên thiết bị khác bị thu hồi');
  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', deviceA.cookie)).status, 401, 'cookie cũ của chính thiết bị này cũng bị thu hồi');
  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(res))).status, 200, 'cookie mới do change-password cấp dùng được');
});

test('Sai mật khẩu hiện tại trả 422 ở field currentPassword (KHÔNG phải 401) và không đổi gì', async () => {
  const { app } = await build();
  const { token } = await login(app, 'student@x.co');
  const res = await change(app, token, { currentPassword: 'not-my-password', newPassword: NEW_PASSWORD });
  assert.equal(res.status, 422, '401 sẽ làm FE tưởng phiên hết hạn và tự đăng xuất');
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.deepEqual(res.body.error.details.map((d) => d.field), ['currentPassword']);
  assert.equal((await login(app, 'student@x.co', TEST_PASSWORD)).res.status, 200, 'mật khẩu cũ vẫn dùng được');
  assert.equal((await login(app, 'student@x.co', NEW_PASSWORD)).res.status, 401, 'mật khẩu mới chưa có hiệu lực');
});

test('Mật khẩu mới trùng mật khẩu hiện tại bị từ chối ở field newPassword', async () => {
  const { app } = await build();
  const { token } = await login(app, 'student@x.co');
  const res = await change(app, token, { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD });
  assert.equal(res.status, 422);
  assert.deepEqual(res.body.error.details.map((d) => d.field), ['newPassword']);
});

test('Validate đầu vào: mật khẩu mới quá ngắn / quá 72 byte / thiếu field / field lạ đều 422; chưa đăng nhập 401', async () => {
  const { app } = await build();
  const { token } = await login(app, 'student@x.co');
  const bad = [
    { currentPassword: TEST_PASSWORD, newPassword: '1234567' },
    { currentPassword: TEST_PASSWORD, newPassword: 'a'.repeat(73) },
    { currentPassword: TEST_PASSWORD },
    { newPassword: NEW_PASSWORD },
    { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD, roleCode: 'admin' },
  ];
  for (const body of bad) {
    const res = await change(app, token, body);
    assert.equal(res.status, 422, `phải từ chối ${JSON.stringify(body).slice(0, 60)}`);
  }
  assert.equal((await login(app, 'student@x.co', TEST_PASSWORD)).res.status, 200, 'mật khẩu không đổi sau các lần bị từ chối');
  const anon = await request(app).post('/api/v1/auth/change-password').send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(anon.status, 401);
});

test('Tài khoản đã bị khóa không đổi được mật khẩu bằng access token còn hạn', async () => {
  const { app, repos, student } = await build();
  const { token } = await login(app, 'student@x.co');
  await repos.userRepo.update(student.userId, { status: 'locked' }); // khóa ngay, token stateless vẫn còn hạn
  const res = await change(app, token, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 401);
});

test('Đổi mật khẩu có audit và không để lộ mật khẩu hay hash ở bất kỳ đâu', async () => {
  const { app, repos, audits, student } = await build();
  const { token } = await login(app, 'student@x.co');
  const res = await change(app, token, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  const body = JSON.stringify(res.body).toLowerCase();
  assert.ok(!body.includes('passwordhash') && !body.includes('password_hash') && !body.includes(NEW_PASSWORD.toLowerCase()));
  const log = (await audits()).filter((a) => a.action === 'user.change_password');
  assert.equal(log.length, 1);
  assert.equal(log[0].entityId, student.userId);
  assert.ok(!JSON.stringify(await audits()).includes(NEW_PASSWORD) && !JSON.stringify(await audits()).includes(TEST_PASSWORD));
  const stored = await repos.userRepo.findByEmail('student@x.co');
  assert.match(stored.passwordHash, /^\$2[aby]\$/, 'DB chỉ giữ hash bcrypt');
  assert.notEqual(stored.passwordHash, NEW_PASSWORD);
});

// ----------------------------- Admin đặt lại mật khẩu -----------------------------

test('Admin đặt lại mật khẩu: trả mật khẩu tạm một lần, đăng nhập được, mật khẩu cũ và phiên cũ bị vô hiệu', async () => {
  const { app, student } = await build();
  const admin = await login(app, 'admin@x.co');
  const old = await login(app, 'student@x.co'); // học viên đang có phiên
  const res = await reset(app, admin.token, student.userId);
  assert.equal(res.status, 200);
  assert.match(res.headers['cache-control'] || '', /no-store/);
  const { temporaryPassword, user } = res.body.data;
  assert.equal(user.id, student.userId);
  assert.match(temporaryPassword, /^[A-Za-z0-9]{14}$/);
  assert.ok(!JSON.stringify(res.body).toLowerCase().includes('hash'));

  assert.equal((await login(app, 'student@x.co', temporaryPassword)).res.status, 200, 'mật khẩu tạm đăng nhập được');
  assert.equal((await login(app, 'student@x.co', TEST_PASSWORD)).res.status, 401, 'mật khẩu cũ bị vô hiệu');
  assert.equal((await request(app).post('/api/v1/auth/refresh').set('Cookie', old.cookie)).status, 401, 'phiên cũ bị thu hồi');
});

test('Mỗi lần đặt lại cho ra mật khẩu khác nhau, và người dùng đổi tiếp bằng mật khẩu tạm được', async () => {
  const { app, student } = await build();
  const admin = await login(app, 'admin@x.co');
  const a = (await reset(app, admin.token, student.userId)).body.data.temporaryPassword;
  const b = (await reset(app, admin.token, student.userId)).body.data.temporaryPassword;
  assert.notEqual(a, b);
  assert.equal((await login(app, 'student@x.co', a)).res.status, 401, 'mật khẩu tạm lần trước đã bị thay');
  const s = await login(app, 'student@x.co', b);
  const done = await change(app, s.token, { currentPassword: b, newPassword: NEW_PASSWORD });
  assert.equal(done.status, 200);
  assert.equal((await login(app, 'student@x.co', NEW_PASSWORD)).res.status, 200);
});

test('Đặt lại mật khẩu: audit không chứa mật khẩu; tài khoản đang khóa vẫn đặt lại được nhưng không đăng nhập được', async () => {
  const { app, repos, audits, student } = await build();
  const admin = await login(app, 'admin@x.co');
  await repos.userRepo.update(student.userId, { status: 'locked' });
  const res = await reset(app, admin.token, student.userId);
  assert.equal(res.status, 200);
  const log = (await audits()).filter((a) => a.action === 'user.reset_password');
  assert.equal(log.length, 1);
  assert.equal(log[0].entityId, student.userId);
  assert.ok(!JSON.stringify(await audits()).includes(res.body.data.temporaryPassword));
  const attempt = await login(app, 'student@x.co', res.body.data.temporaryPassword);
  assert.equal(attempt.res.status, 403);
  assert.equal(attempt.res.body.error.code, 'ACCOUNT_LOCKED', 'mở khóa là việc riêng của Admin');
});

test('Phân quyền đặt lại mật khẩu: chỉ Admin; không cho chính mình; 404/422/401 đúng chỗ', async () => {
  const { app, admin, teacher, student } = await build();
  const a = await login(app, 'admin@x.co');
  const t = await login(app, 'teacher@x.co');
  const s = await login(app, 'student@x.co');
  assert.equal((await reset(app, t.token, student.userId)).status, 403, 'giáo viên không được');
  assert.equal((await reset(app, s.token, teacher.userId)).status, 403, 'học viên không được');
  assert.equal((await reset(app, s.token, student.userId)).status, 403, 'học viên cũng không tự đặt lại bằng đường này');
  assert.equal((await request(app).post(`/api/v1/users/${student.userId}/reset-password`)).status, 401);
  assert.equal((await reset(app, a.token, admin.userId)).status, 403, 'Admin không dùng cho chính mình');
  assert.equal((await reset(app, a.token, 999999)).status, 404);
  assert.equal((await reset(app, a.token, 'abc')).status, 422);
  assert.equal((await reset(app, a.token, student.userId, { password: 'ChoseByClient1' })).status, 422, 'client không được tự chọn mật khẩu');
  // Các lần bị từ chối không làm đổi mật khẩu của học viên.
  assert.equal((await login(app, 'student@x.co', TEST_PASSWORD)).res.status, 200);
});

// ----------------------------- Hàm sinh mật khẩu tạm -----------------------------

test('generateTemporaryPassword: đủ chữ hoa/thường/số, 14 ký tự, không ký tự dễ nhầm, không trùng', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i += 1) {
    const p = generateTemporaryPassword();
    assert.equal(p.length, 14);
    assert.match(p, /[A-Z]/); assert.match(p, /[a-z]/); assert.match(p, /[0-9]/);
    assert.doesNotMatch(p, /[0OIl1]/, 'không dùng ký tự dễ nhầm');
    assert.ok(Buffer.byteLength(p) <= 72);
    seen.add(p);
  }
  assert.equal(seen.size, 300, 'không có hai mật khẩu trùng trong 300 lần sinh');
});
