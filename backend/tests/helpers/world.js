'use strict';
/**
 * Dựng sẵn một "thế giới" để test phân quyền học tập qua CHÍNH API (không chọc thẳng repository):
 *   Khóa học A (published) -> Lớp A, giáo viên A, học viên 1 ghi danh
 *   Khóa học B (published) -> Lớp B, giáo viên B
 * Ngoài ra: manager, học viên 2 (không ghi danh lớp nào).
 */
const { buildTestApp, seedUser, login, bearer, request } = require('./testApp');

async function buildWorld(opts = {}) {
  // TEST_DB=1 => chạy trên MySQL thật (xem scripts/run-integration-tests.js); mặc định dùng repository giả lập.
  const ctx = buildTestApp({ ...opts, real: process.env.TEST_DB === '1' });
  if (ctx.reset) await ctx.reset();
  const { app, repos } = ctx;
  const users = {};
  for (const [name, roleCode] of [['admin', 'admin'], ['manager', 'manager'], ['teacherA', 'teacher'], ['teacherB', 'teacher'], ['student1', 'student'], ['student2', 'student']]) {
    users[name] = await seedUser(repos, { email: `${name.toLowerCase()}@x.co`, roleCode });
  }
  const tokens = {};
  for (const name of Object.keys(users)) tokens[name] = (await login(app, users[name].email)).token;

  const call = (method, url, token, body) => {
    let r = request(app)[method](`/api/v1${url}`);
    if (token) r = r.set(bearer(token));
    return body === undefined ? r : r.send(body);
  };
  const ok = async (p, status = 201) => { const res = await p; if (res.status !== status) throw new Error(`setup: expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`); return res.body.data; };

  const courseA = await ok(call('post', '/courses', tokens.admin, { code: 'course-a', title: 'IELTS Course A', status: 'published' }));
  const courseB = await ok(call('post', '/courses', tokens.admin, { code: 'course-b', title: 'IELTS Course B', status: 'published' }));
  const classA = await ok(call('post', '/classes', tokens.admin, { courseId: courseA.id, code: 'class-a', name: 'Lớp A', status: 'active' }));
  const classB = await ok(call('post', '/classes', tokens.admin, { courseId: courseB.id, code: 'class-b', name: 'Lớp B', status: 'active' }));
  await ok(call('post', `/classes/${classA.id}/teachers`, tokens.admin, { teacherId: users.teacherA.userId }));
  await ok(call('post', `/classes/${classB.id}/teachers`, tokens.admin, { teacherId: users.teacherB.userId }));
  await ok(call('post', `/classes/${classA.id}/enrollments`, tokens.admin, { studentId: users.student1.userId }));

  return { ...ctx, users, tokens, call, ok, courseA, courseB, classA, classB };
}

module.exports = { buildWorld };
