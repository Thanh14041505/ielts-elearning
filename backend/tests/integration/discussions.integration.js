'use strict';
/**
 * Test ĐỒNG THỜI cho thảo luận lớp (M11) trên MySQL THẬT. Chạy bằng: npm run test:integration (database test riêng).
 *
 * Bản giả lập xử lý tuần tự nên KHÔNG thể chứng minh các điều sau; chỉ MySQL thật mới chứng minh được:
 *  1. Trả lời vào bài đang bị đóng KHÔNG BAO GIỜ lọt vào, kể cả khi lệnh đóng chưa commit lúc trả lời đến
 *     (chứng minh việc kiểm tra "bài còn open" và việc ghi là MỘT câu nguyên tử, không có khoảng hở "đọc rồi ghi").
 *  2. Tác giả sửa nội dung đúng lúc moderator đóng bài: lần sửa không được ghi đè lên bài đã đóng.
 *  3. Đóng bài chạy song song với nhiều trả lời: số dòng trả lời trong DB luôn bằng số lần được báo thành công.
 *
 * Kỹ thuật "giữ khóa": một kết nối riêng chạy UPDATE đóng bài nhưng CHƯA commit (giữ khóa ghi dòng bài); lúc đó gọi addReply.
 * Nếu cài đặt là "SELECT kiểm tra rồi INSERT" thì lần đọc thấy bài còn open và trả lời lọt vào; với INSERT ... SELECT
 * nguyên tử, lệnh bị chặn chờ khóa rồi thấy bài đã đóng.
 */
require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const enabled = process.env.RUN_DB_TESTS === '1';
const { loadConfig } = require('../../src/config/env');
const { createPool } = require('../../src/config/db');
const { createUserRepository } = require('../../src/repositories/userRepository');
const { createCourseRepository } = require('../../src/repositories/courseRepository');
const { createClassRepository } = require('../../src/repositories/classRepository');
const { createDiscussionRepository } = require('../../src/repositories/discussionRepository');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PENDING = Symbol('pending');
// Trả PENDING nếu promise chưa xong sau `ms` (để chứng minh lệnh đang bị chặn chờ khóa).
const settledWithin = (p, ms) => Promise.race([p, sleep(ms).then(() => PENDING)]);

test('Thảo luận: trả lời/sửa nội dung nguyên tử so với đóng bài, trên MySQL', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const config = loadConfig();
  const pool = createPool(config.db);
  t.after(() => pool.end());
  const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
  const c0 = await pool.getConnection();
  await c0.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t: name } of tables) if (!['roles', 'skills', 'topics', 'system_settings'].includes(name)) await c0.query(`TRUNCATE TABLE \`${name}\``);
  await c0.query('SET FOREIGN_KEY_CHECKS = 1'); c0.release();

  const rnd = () => crypto.randomBytes(3).toString('hex');
  const users = createUserRepository(pool); const courses = createCourseRepository(pool); const classes = createClassRepository(pool);
  const repo = createDiscussionRepository(pool);
  const mkUser = (role) => users.createWithRole({ email: `ds.${rnd()}@it.test`, passwordHash: 'x'.repeat(60), fullName: 'U', roleCode: role });
  const admin = await mkUser('admin'); const student = await mkUser('student');
  const course = await courses.create({ code: `C-${rnd()}`, title: 'T', status: 'published', createdBy: admin.userId });
  const cls = await classes.create({ courseId: course.courseId, code: `K-${rnd()}`, name: 'K', status: 'active', createdBy: admin.userId });
  const T = new Date('2026-12-01T09:00:00.000Z');
  const mkThread = () => repo.createThread({ classId: cls.classId, authorId: student.userId, title: 'T', body: 'B', createdAt: T });
  const countReplies = async (threadId) => Number((await pool.query('SELECT COUNT(*) AS n FROM discussion_replies WHERE thread_id = ?', [threadId]))[0][0].n);

  await t.test('trả lời vào bài đang bị đóng (lệnh đóng chưa commit) KHÔNG lọt vào', async () => {
    const threadId = await mkThread();
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      await holder.query("UPDATE discussion_threads SET status = 'closed' WHERE thread_id = ?", [threadId]); // giữ khóa ghi, chưa commit
      const pending = repo.addReply({ threadId, authorId: student.userId, body: 'đến muộn', createdAt: T });
      assert.equal(await settledWithin(pending, 400), PENDING, 'addReply phải bị chặn chờ khóa (không được đọc ảnh chụp cũ rồi ghi)');
      await holder.query('COMMIT');
      assert.equal(await pending, null, 'sau khi bài đóng, trả lời bị từ chối');
    } finally { holder.release(); }
    assert.equal(await countReplies(threadId), 0);
    // Đối chứng: bài mở thì chèn được, và mốc thời gian lưu đúng như truyền vào.
    const open = await mkThread();
    const id = await repo.addReply({ threadId: open, authorId: student.userId, body: 'ok', createdAt: T });
    assert.ok(id > 0);
    assert.equal((await repo.findReply(id)).createdAt.toISOString(), T.toISOString());
  });

  await t.test('sửa nội dung đúng lúc bài bị đóng KHÔNG ghi đè lên bài đã đóng', async () => {
    const threadId = await mkThread();
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      // updated_at = updated_at: nếu không, ON UPDATE CURRENT_TIMESTAMP tự đổi cột này theo đồng hồ DB và làm sai phép so sánh bên dưới.
      await holder.query("UPDATE discussion_threads SET status = 'closed', updated_at = updated_at WHERE thread_id = ?", [threadId]);
      const pending = repo.updateThreadContent({ threadId, title: 'Sửa muộn', body: undefined, updatedAt: new Date(T.getTime() + 60_000) });
      assert.equal(await settledWithin(pending, 400), PENDING);
      await holder.query('COMMIT');
      assert.equal(await pending, false);
    } finally { holder.release(); }
    const t2 = await repo.findThread(threadId);
    assert.deepEqual([t2.title, t2.status, t2.updatedAt.toISOString()], ['T', 'closed', T.toISOString()], 'tiêu đề và updated_at nguyên vẹn');
  });

  await t.test('đóng bài song song với nhiều trả lời: số dòng trong DB = số lần báo thành công (không mất, không thừa)', async () => {
    for (let round = 0; round < 3; round += 1) {
      const threadId = await mkThread();
      const results = await Promise.all([
        ...Array.from({ length: 20 }, (_, i) => repo.addReply({ threadId, authorId: student.userId, body: `r${i}`, createdAt: T })),
        repo.setThreadStatus(threadId, 'closed').then(() => 'closed'),
      ]);
      const ok = results.filter((r) => typeof r === 'number').length;
      assert.equal(await countReplies(threadId), ok, `vòng ${round}`);
      // Sau khi đóng xong, mọi trả lời mới đều bị từ chối.
      assert.equal(await repo.addReply({ threadId, authorId: student.userId, body: 'x', createdAt: T }), null);
    }
  });

  await t.test('trả lời vào bài không tồn tại: null, không lỗi khóa ngoại; ẩn bài không đổi updated_at', async () => {
    assert.equal(await repo.addReply({ threadId: 99999999, authorId: student.userId, body: 'x', createdAt: T }), null);
    const threadId = await mkThread();
    await repo.setThreadStatus(threadId, 'hidden');
    const th = await repo.findThread(threadId);
    assert.deepEqual([th.status, th.updatedAt.toISOString()], ['hidden', T.toISOString()], 'kiểm duyệt không giả làm "tác giả vừa sửa"');
  });
});
