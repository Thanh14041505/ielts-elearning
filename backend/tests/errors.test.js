'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, request } = require('./helpers/testApp');
const { loadConfig } = require('../src/config/env');
const { redact } = require('../src/utils/logger');

test('Route không tồn tại trả 404 theo envelope chuẩn', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get('/api/v1/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.ok(res.body.requestId);
});

test('JSON sai cú pháp trả 400, không lộ stack trace', async () => {
  const { app } = buildTestApp();
  const res = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.ok(!JSON.stringify(res.body).includes('at '), 'không có stack');
});

test('Lỗi bất ngờ trả 500 INTERNAL_ERROR và không lộ nội dung lỗi', async () => {
  const { app, repos } = buildTestApp();
  repos.userRepo.findByEmail = async () => { throw new Error("ER_BAD_FIELD_ERROR: Unknown column 'secret_col'"); };
  const res = await request(app).post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x' });
  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.ok(!JSON.stringify(res.body).includes('secret_col'));
});

test('Rate limit trên endpoint auth trả 429 RATE_LIMITED', async () => {
  const { app } = buildTestApp({ env: { AUTH_RATE_LIMIT_MAX: '3' } });
  let last;
  for (let i = 0; i < 4; i += 1) last = await request(app).post('/api/v1/auth/login').send({ email: 'x@y.co', password: 'pw' });
  assert.equal(last.status, 429);
  assert.equal(last.body.error.code, 'RATE_LIMITED');
});

test('loadConfig: thiếu/ngắn JWT secret làm khởi động thất bại', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'development' }), /JWT_ACCESS_SECRET/);
  assert.throws(() => loadConfig({ JWT_ACCESS_SECRET: 'short' }), /32/);
});

test('loadConfig: COOKIE_SAMESITE mặc định lax; none bắt buộc COOKIE_SECURE=true; giá trị lạ bị từ chối', () => {
  const base = { JWT_ACCESS_SECRET: 'x'.repeat(40) };
  assert.equal(loadConfig(base).auth.cookieSameSite, 'lax');
  assert.equal(loadConfig({ ...base, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'true' }).auth.cookieSameSite, 'none');
  assert.throws(() => loadConfig({ ...base, COOKIE_SAMESITE: 'none' }), /COOKIE_SECURE/);
  assert.throws(() => loadConfig({ ...base, COOKIE_SAMESITE: 'whatever' }), /COOKIE_SAMESITE/);
});

test('loadConfig: production bắt buộc COOKIE_SECURE=true và secret không phải placeholder', () => {
  const base = { NODE_ENV: 'production', JWT_ACCESS_SECRET: 'x'.repeat(40) };
  assert.throws(() => loadConfig(base), /COOKIE_SECURE/);
  assert.throws(() => loadConfig({ ...base, COOKIE_SECURE: 'true', JWT_ACCESS_SECRET: 'replace_with_a_long_random_secret_at_least_32_chars' }), /placeholder/);
  assert.doesNotThrow(() => loadConfig({ ...base, COOKIE_SECURE: 'true' }));
});

test('logger che trường nhạy cảm (mật khẩu, token, đáp án...)', () => {
  const out = redact({ ok: 1, password: 'p', nested: { refreshToken: 't', answer_key_json: {}, authorization: 'Bearer x' } });
  assert.equal(out.ok, 1);
  assert.equal(out.password, '[REDACTED]');
  assert.equal(out.nested.refreshToken, '[REDACTED]');
  assert.equal(out.nested.answer_key_json, '[REDACTED]');
  assert.equal(out.nested.authorization, '[REDACTED]');
});
