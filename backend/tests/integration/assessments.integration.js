'use strict';
/**
 * Test ĐỒNG THỜI cho đề thi trên MySQL THẬT: publish song song với sửa cấu trúc, và hai lần publish cùng lúc.
 * Mục tiêu: một đề đã publish KHÔNG BAO GIỜ có câu hỏi thiếu snapshot, và chỉ một lần publish thắng.
 * Chạy bằng: npm run test:integration (database test riêng).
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
const { createQuestionBankRepository } = require('../../src/repositories/questionBankRepository');
const { createAssessmentRepository } = require('../../src/repositories/assessmentRepository');

test('Đề thi: tính đồng thời trên MySQL', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const config = loadConfig();
  const pool = createPool(config.db);
  t.after(() => pool.end());
  const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
  const conn = await pool.getConnection();
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t: name } of tables) if (!['roles', 'skills', 'topics', 'system_settings'].includes(name)) await conn.query(`TRUNCATE TABLE \`${name}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1'); conn.release();

  const users = createUserRepository(pool); const courses = createCourseRepository(pool); const classes = createClassRepository(pool);
  const qb = createQuestionBankRepository(pool); const repo = createAssessmentRepository(pool);
  const admin = await users.createWithRole({ email: `cc.${crypto.randomBytes(3).toString('hex')}@it.test`, passwordHash: 'x'.repeat(60), fullName: 'Admin', roleCode: 'admin' });
  const course = await courses.create({ code: `C-${crypto.randomBytes(3).toString('hex')}`, title: 'T', status: 'published', createdBy: admin.userId });
  const cls = await classes.create({ courseId: course.courseId, code: `K-${crypto.randomBytes(3).toString('hex')}`, name: 'K', status: 'active', createdBy: admin.userId });
  const readingId = await qb.findSkillIdByCode('reading');

  const content = { prompt: 'Q?', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] };
  const key = { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' };
  const mkQuestion = async () => (await qb.createQuestion({ skillId: readingId, type: 'multiple_choice', difficulty: 'medium', content, answerKey: key, points: 1, status: 'published', createdBy: admin.userId })).questionId;
  const mkDraft = async (nQuestions) => {
    const a = await repo.create({ classId: cls.classId, title: 'Concurrent', type: 'practice', maxAttempts: 1, releasePolicy: 'after_grading', createdBy: admin.userId });
    const { result: sectionId } = await repo.createSection({ assessmentId: a.assessmentId, skillId: readingId, title: 'R' });
    const ids = [];
    for (let i = 0; i < nQuestions; i += 1) ids.push(await mkQuestion());
    await repo.addQuestions({ assessmentId: a.assessmentId, sectionId, items: ids.map((id) => ({ questionId: id, type: 'multiple_choice', points: 1 })) });
    return { a, sectionId };
  };

  await t.test('Publish song song với thêm câu: đề đã publish không bao giờ có câu thiếu snapshot', async () => {
    let addedBeforePublish = 0; let rejectedAfterPublish = 0;
    for (let round = 0; round < 30; round += 1) {
      const { a, sectionId } = await mkDraft(3);
      const extra = await mkQuestion();
      const [pub, add] = await Promise.all([
        repo.publish({ assessmentId: a.assessmentId, publishedAt: new Date() }),
        repo.addQuestions({ assessmentId: a.assessmentId, sectionId, items: [{ questionId: extra, type: 'multiple_choice', points: 1 }] }),
      ]);
      assert.equal(pub.ok, true, `round ${round}: publish phải thành công`);
      if (add.notDraft) rejectedAfterPublish += 1; else addedBeforePublish += 1;
      const items = await repo.listItems(a.assessmentId);
      const after = await repo.findById(a.assessmentId);
      assert.equal(after.status, 'published');
      for (const it of items) assert.ok(it.snapshot.content && it.snapshot.answerKey, `round ${round}: câu ${it.questionId} thiếu snapshot`);
      assert.equal(items.length, add.notDraft ? 3 : 4, `round ${round}: số câu khớp kết quả thêm câu`);
    }
    // Cả hai thứ tự thực thi đều đáng lẽ xuất hiện trong 30 vòng; nếu không thì in ra để biết test có "đụng" được cuộc đua hay không.
    console.log(`    (thêm câu thắng: ${addedBeforePublish}, bị từ chối vì đã publish: ${rejectedAfterPublish})`);
  });

  await t.test('Hai lần publish cùng lúc: đúng MỘT lần thành công', async () => {
    for (let round = 0; round < 15; round += 1) {
      const { a } = await mkDraft(2);
      const results = await Promise.all([1, 2, 3].map(() => repo.publish({ assessmentId: a.assessmentId, publishedAt: new Date() })));
      assert.equal(results.filter((r) => r.ok).length, 1, `round ${round}: ${JSON.stringify(results)}`);
      assert.ok(results.filter((r) => !r.ok).every((r) => r.reason === 'not_draft'));
    }
  });

  await t.test('Publish song song với việc SỬA câu hỏi nguồn: snapshot là một bản nhất quán (hoặc trước hoặc sau khi sửa, không bao giờ hỏng)', async () => {
    for (let round = 0; round < 15; round += 1) {
      const { a } = await mkDraft(1);
      const [item] = await repo.listItems(a.assessmentId);
      const edited = { ...content, prompt: 'EDITED?' };
      const [pub] = await Promise.all([
        repo.publish({ assessmentId: a.assessmentId, publishedAt: new Date() }),
        qb.updateQuestion(item.questionId, { content: edited, answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' } }),
      ]);
      assert.equal(pub.ok, true);
      const [snap] = await repo.listItems(a.assessmentId);
      const pair = `${snap.snapshot.content.prompt}|${snap.snapshot.answerKey.answer}`;
      assert.ok(['Q?|A', 'EDITED?|B'].includes(pair), `round ${round}: snapshot không nhất quán (${pair})`);
    }
  });
});
