'use strict';
/**
 * Integration test chạy trên MySQL THẬT (không chạy trong `npm test`).
 * Kiểm tra những gì repository giả lập không chứng minh được: unique key, subquery role,
 * transaction xoay vòng token, và round-trip thời gian UTC (nền tảng cho deadline bài thi).
 *
 * Chạy:  RUN_DB_TESTS=1 npm run test:integration   (dùng DB_* trong .env; nên trỏ tới database test riêng)
 */
require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const enabled = process.env.RUN_DB_TESTS === '1';
const { loadConfig } = require('../../src/config/env');
const { createPool } = require('../../src/config/db');
const { createUserRepository } = require('../../src/repositories/userRepository');
const { createRefreshTokenRepository } = require('../../src/repositories/refreshTokenRepository');
const { createCourseRepository } = require('../../src/repositories/courseRepository');
const { createClassRepository } = require('../../src/repositories/classRepository');
const { createEnrollmentRepository } = require('../../src/repositories/enrollmentRepository');
const { createLessonRepository } = require('../../src/repositories/lessonRepository');
const { createProgressRepository } = require('../../src/repositories/progressRepository');

test('Repository MySQL', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const config = loadConfig();
  const pool = createPool(config.db);
  t.after(() => pool.end());
  const users = createUserRepository(pool);
  const tokens = createRefreshTokenRepository(pool);
  const tag = crypto.randomBytes(4).toString('hex');
  const mk = (name, roleCode = 'student') =>
    users.createWithRole({ email: `${name}.${tag}@it.test`, passwordHash: 'x'.repeat(60), fullName: name, roleCode });

  await t.test('createWithRole gán đúng vai trò theo mã; email trùng => CONFLICT', async () => {
    const u = await mk('a', 'teacher');
    assert.equal(u.roleCode, 'teacher');
    await assert.rejects(() => mk('a', 'teacher'), (e) => e.code === 'CONFLICT' && e.status === 409);
  });

  await t.test('createWithRole với mã vai trò không tồn tại => lỗi, không tạo user', async () => {
    await assert.rejects(() => mk('ghost', 'superuser'), /not found/);
    assert.equal(await users.findByEmail(`ghost.${tag}@it.test`), null);
  });

  await t.test('update đổi role qua subquery và chặn email trùng', async () => {
    const u = await mk('b');
    const other = await mk('c');
    assert.equal((await users.update(u.userId, { roleCode: 'manager' })).roleCode, 'manager');
    await assert.rejects(() => users.update(u.userId, { email: other.email }), (e) => e.code === 'CONFLICT');
  });

  await t.test('list: ký tự % trong từ khóa không bị coi là wildcard', async () => {
    await mk('d');
    const { total } = await users.list({ page: 1, pageSize: 10, q: '%' });
    assert.equal(total, 0);
    const found = await users.list({ page: 1, pageSize: 10, q: `d.${tag}` });
    assert.equal(found.total, 1);
  });

  await t.test('rotate: chỉ MỘT trong hai request dùng cùng token cũ thắng (transaction)', async () => {
    const u = await mk('e');
    const exp = new Date(Date.now() + 86_400_000);
    const oldId = await tokens.create({ userId: u.userId, tokenHash: crypto.randomBytes(32).toString('hex'), expiresAt: exp });
    const attempt = () => tokens.rotate({
      oldTokenId: oldId, revokedAt: new Date(),
      next: { userId: u.userId, tokenHash: crypto.randomBytes(32).toString('hex'), expiresAt: exp },
    });
    const results = await Promise.all([attempt(), attempt()]);
    assert.equal(results.filter((r) => r !== null).length, 1);
  });

  await t.test('Thời gian round-trip đúng UTC (không lệch theo múi giờ máy chủ)', async () => {
    const u = await mk('f');
    const exp = new Date('2030-05-06T07:08:09.000Z');
    const hash = crypto.randomBytes(32).toString('hex');
    await tokens.create({ userId: u.userId, tokenHash: hash, expiresAt: exp });
    const stored = await tokens.findByHash(hash);
    assert.equal(new Date(stored.expiresAt).toISOString(), exp.toISOString());
    const [[row]] = await pool.query("SELECT DATE_FORMAT(expires_at, '%Y-%m-%d %H:%i:%s') AS s, @@session.time_zone AS tz FROM refresh_tokens WHERE token_hash = ?", [hash]);
    assert.equal(row.s, '2030-05-06 07:08:09');
    assert.equal(row.tz, '+00:00');
  });

  // ----------------------------- M3: học tập -----------------------------
  const courses = createCourseRepository(pool);
  const classes = createClassRepository(pool);
  const enrollments = createEnrollmentRepository(pool);
  const lessons = createLessonRepository(pool);
  const progress = createProgressRepository(pool);

  async function makeClass(capacity, extra = {}) {
    const admin = await mk(`admin${crypto.randomBytes(2).toString('hex')}`, 'admin');
    const course = await courses.create({ code: `C-${crypto.randomBytes(3).toString('hex')}`, title: 'T', status: 'published', createdBy: admin.userId });
    const cls = await classes.create({ courseId: course.courseId, code: `K-${crypto.randomBytes(3).toString('hex')}`, name: 'K', capacity, status: 'active', createdBy: admin.userId, ...extra });
    return { admin, course, cls };
  }

  await t.test('Ghi danh ĐỒNG THỜI không vượt sĩ số (transaction khóa dòng lớp)', async () => {
    const { admin, cls } = await makeClass(2);
    const students = await Promise.all(Array.from({ length: 6 }, (_, i) => mk(`par${i}`)));
    const results = await Promise.all(students.map((st) =>
      enrollments.enroll({ classId: cls.classId, studentId: st.userId, enrolledBy: admin.userId, now: new Date() })));
    assert.equal(results.filter((r) => r === 'created').length, 2, JSON.stringify(results));
    assert.equal(results.filter((r) => r === 'full').length, 4);
    assert.equal((await classes.findById(cls.classId)).activeStudentCount, 2);
  });

  await t.test('Cột DATE trả chuỗi YYYY-MM-DD (không bị lệch ngày theo múi giờ)', async () => {
    const { cls } = await makeClass(null, { startDate: '2026-03-01', endDate: '2026-06-30' });
    const found = await classes.findById(cls.classId);
    assert.equal(found.startDate, '2026-03-01');
    assert.equal(found.endDate, '2026-06-30');
  });

  await t.test('CHECK constraint ngày kết thúc < ngày bắt đầu => lỗi validation (không phải 500)', async () => {
    const { cls } = await makeClass(null, { startDate: '2026-03-01', endDate: '2026-06-30' });
    await assert.rejects(() => classes.update(cls.classId, { endDate: '2026-01-01' }), (e) => e.code === 'VALIDATION_ERROR');
  });

  await t.test('Upsert tiến độ: completed dính, mốc thời gian chỉ ghi lần đầu, vị trí null giữ nguyên', async () => {
    const { admin, course, cls } = await makeClass(null);
    const st = await mk('prog');
    await enrollments.enroll({ classId: cls.classId, studentId: st.userId, enrolledBy: admin.userId, now: new Date() });
    const enr = await enrollments.findByClassAndStudent(cls.classId, st.userId);
    const lesson = await lessons.create({ courseId: course.courseId, title: 'L', position: 1, status: 'published', createdBy: admin.userId });
    const t1 = new Date('2030-01-01T10:00:00Z'); const t2 = new Date('2030-01-02T10:00:00Z');
    const key = { enrollmentId: enr.enrollmentId, lessonId: lesson.lessonId };

    const a = await progress.upsert({ ...key, status: 'in_progress', lastPositionSeconds: 30, now: t1 });
    assert.equal(a.status, 'in_progress'); assert.equal(a.lastPositionSeconds, 30);
    const b = await progress.upsert({ ...key, status: 'completed', lastPositionSeconds: null, now: t2 });
    assert.equal(b.status, 'completed'); assert.equal(b.lastPositionSeconds, 30, 'null => giữ nguyên');
    assert.equal(new Date(b.startedAt).toISOString(), t1.toISOString(), 'started_at giữ mốc đầu');
    assert.equal(new Date(b.completedAt).toISOString(), t2.toISOString());
    const c = await progress.upsert({ ...key, status: 'in_progress', lastPositionSeconds: 99, now: new Date('2030-02-01T00:00:00Z') });
    assert.equal(c.status, 'completed', 'không bị hạ xuống');
    assert.equal(c.lastPositionSeconds, 99);
    assert.equal(new Date(c.completedAt).toISOString(), t2.toISOString(), 'completed_at không đổi');

    // Hai upsert song song cũng không làm hỏng dòng (UNIQUE enrollment+lesson)
    await Promise.all([1, 2, 3, 4].map((i) => progress.upsert({ ...key, status: 'in_progress', lastPositionSeconds: i, now: new Date() })));
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM lesson_progress WHERE enrollment_id = ?', [enr.enrollmentId]);
    assert.equal(Number(n), 1);
  });

  await t.test('Phạm vi danh sách: teacher chỉ thấy khóa/lớp được phân công; student chỉ thấy khóa đã publish + đang ghi danh', async () => {
    const { admin, course, cls } = await makeClass(null);
    const other = await makeClass(null);
    const teacher = await mk('tch', 'teacher');
    const st = await mk('stu');
    await classes.addTeacher(cls.classId, teacher.userId, admin.userId);
    await enrollments.enroll({ classId: cls.classId, studentId: st.userId, enrolledBy: admin.userId, now: new Date() });
    const page = { page: 1, pageSize: 50 };

    const tc = await courses.list({ ...page, scope: { type: 'teacher', userId: teacher.userId } });
    assert.deepEqual(tc.rows.map((c) => c.courseId), [course.courseId]);
    const tl = await classes.list({ ...page, scope: { type: 'teacher', userId: teacher.userId } });
    assert.deepEqual(tl.rows.map((c) => c.classId), [cls.classId]);
    assert.ok(!tl.rows.some((c) => c.classId === other.cls.classId));

    assert.equal((await courses.list({ ...page, scope: { type: 'student', userId: st.userId } })).total, 1);
    await courses.update(course.courseId, { status: 'draft' });
    assert.equal((await courses.list({ ...page, scope: { type: 'student', userId: st.userId } })).total, 0, 'khóa nháp bị ẩn');
    await courses.update(course.courseId, { status: 'published' });
    const e = await enrollments.findByClassAndStudent(cls.classId, st.userId);
    await enrollments.updateStatus(e.enrollmentId, 'withdrawn', null);
    assert.equal((await classes.list({ ...page, scope: { type: 'student', userId: st.userId } })).total, 0, 'đã rút thì không thấy');
  });
});
