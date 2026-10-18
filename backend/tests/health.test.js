'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, request } = require('./helpers/testApp');

test('GET /health trả 200 khi DB và thư mục upload đều ổn', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'ok');
  assert.deepEqual(res.body.data.checks, { database: 'ok', uploadDir: 'ok' });
});

test('GET /health trả 503 khi DB lỗi và KHÔNG lộ chi tiết lỗi', async () => {
  const { app } = buildTestApp({ dbOk: false });
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 503);
  assert.equal(res.body.data.checks.database, 'fail');
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('ECONNREFUSED'), 'không được lộ thông báo lỗi kết nối');
  assert.ok(!text.includes('10.0.0.5'), 'không được lộ địa chỉ hạ tầng');
});

test('Response luôn có X-Request-Id; id hợp lệ do client gửi được giữ nguyên', async () => {
  const { app } = buildTestApp();
  const a = await request(app).get('/api/v1/health');
  assert.ok(a.headers['x-request-id']);
  const b = await request(app).get('/api/v1/health').set('X-Request-Id', 'my-trace-id-12345');
  assert.equal(b.headers['x-request-id'], 'my-trace-id-12345');
  // Giá trị có khoảng trắng và ký tự lạ không khớp mẫu an toàn => server tự sinh id mới.
  const c = await request(app).get('/api/v1/health').set('X-Request-Id', 'bad id <script>');
  assert.notEqual(c.headers['x-request-id'], 'bad id <script>');
  assert.match(c.headers['x-request-id'], /^[A-Za-z0-9._-]{8,64}$/);
});
