'use strict';
// Server backend cho kiểm thử tích hợp: dùng bản repository GIẢ LẬP (mặc định) hoặc MySQL THẬT (REAL=1, cần TEST_DB=1 + DB_*, xem run.sh/README).
// Dựng sẵn 6 người dùng (mật khẩu = TEST_PASSWORD của test kit) rồi nghe cổng 4000. Chỉ dùng cho kiểm thử, không phải server thật.
const path = require('node:path');
const BE = path.resolve(__dirname, '../../backend');
const { buildTestApp, seedUser, TEST_PASSWORD } = require(`${BE}/tests/helpers/testApp.js`);
(async () => {
  const real = process.env.REAL === '1';
  const ctx = buildTestApp({ real, env: { CLIENT_ORIGIN: 'http://localhost:5173' } });
  if (real) await ctx.reset();
  for (const [email, role] of [['admin@x.co', 'admin'], ['manager@x.co', 'manager'], ['teacher@x.co', 'teacher'], ['teacher2@x.co', 'teacher'], ['student@x.co', 'student'], ['student2@x.co', 'student']]) {
    await seedUser(ctx.repos, { email, roleCode: role });
  }
  ctx.app.listen(4000, () => console.log(`BE kiểm thử (${real ? 'MySQL thật' : 'giả lập'}) sẵn sàng :4000, mật khẩu = ${TEST_PASSWORD}`));
})();
