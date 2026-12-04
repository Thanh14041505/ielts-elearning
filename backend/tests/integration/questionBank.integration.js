'use strict';
/**
 * Integration test ngân hàng câu hỏi trên MySQL THẬT: import demo, idempotent, JSON round-trip,
 * transaction rollback, audio qua file service. Chạy bằng: npm run test:integration (database test riêng).
 */
require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const enabled = process.env.RUN_DB_TESTS === '1';
const { loadConfig } = require('../../src/config/env');
const { createPool } = require('../../src/config/db');
const { createLogger } = require('../../src/utils/logger');
const { createUserRepository } = require('../../src/repositories/userRepository');
const { createFileRepository } = require('../../src/repositories/fileRepository');
const { createCourseRepository } = require('../../src/repositories/courseRepository');
const { createAuditRepository } = require('../../src/repositories/auditRepository');
const { createQuestionBankRepository } = require('../../src/repositories/questionBankRepository');
const { createLocalStorage } = require('../../src/modules/files/localStorage');
const { createFileService } = require('../../src/services/fileService');
const { planDemoImport, runDemoImport } = require('../../src/modules/questionBank/demoImport');
const { toStudentQuestion, toStaffQuestion } = require('../../src/modules/questionBank/serializers');

const DEMO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'demo-data', 'question_bank_demo.json'), 'utf8'));
const quiet = { info() {} };

test('Ngân hàng câu hỏi trên MySQL', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ielts-qb-'));
  const config = loadConfig({ ...process.env, UPLOAD_DIR: uploadDir });
  const pool = createPool(config.db);
  t.after(() => pool.end());

  // Dọn sạch dữ liệu nghiệp vụ (giữ bảng tham chiếu) để test độc lập.
  const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
  const conn = await pool.getConnection();
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t: name } of tables) if (!['roles', 'skills', 'topics', 'system_settings'].includes(name)) await conn.query(`TRUNCATE TABLE \`${name}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1'); conn.release();

  const users = createUserRepository(pool);
  const admin = await users.createWithRole({ email: `qb.${crypto.randomBytes(3).toString('hex')}@it.test`, passwordHash: 'x'.repeat(60), fullName: 'Admin QB', roleCode: 'admin' });
  const qb = createQuestionBankRepository(pool);
  const count = async (sql) => Number((await pool.query(sql))[0][0].n);
  const plan = () => planDemoImport(JSON.parse(JSON.stringify(DEMO)));

  await t.test('Import lần 1 tạo 2 nhóm + 20 câu; JSON và thứ tự được lưu đúng', async () => {
    const p = plan();
    assert.deepEqual(p.errors, []);
    const s = await runDemoImport(p, { qbRepo: qb, createdBy: admin.userId, audioFor: async () => null, logger: quiet });
    assert.deepEqual([s.groups, s.questionsCreated, s.questionsUpdated], [2, 20, 0]);
    assert.equal(await count('SELECT COUNT(*) n FROM question_groups'), 2);
    assert.equal(await count('SELECT COUNT(*) n FROM questions'), 20);

    const group = await qb.findGroupByExternalId('demo-reading-northbridge-001');
    assert.match(group.passageText, /wetland/i);
    const qs = await qb.listQuestionsByGroup(group.groupId);
    assert.deepEqual(qs.map((q) => q.groupPosition), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(qs[0].externalId, 'read-q01');
    assert.deepEqual(qs[0].answerKey, { answer: 'FALSE', acceptedAnswers: ['FALSE'], gradingMethod: 'normalized_exact' });
    assert.equal(qs[0].content.options.length, 3);
    assert.equal(qs[7].content.maxWords, 1);
    assert.equal(qs.filter((q) => q.status === 'published').length, 10);
  });

  await t.test('Import lại không tạo trùng (unique external_id): 0 tạo mới, 20 cập nhật', async () => {
    const s = await runDemoImport(plan(), { qbRepo: qb, createdBy: admin.userId, audioFor: async () => null, logger: quiet });
    assert.deepEqual([s.questionsCreated, s.questionsUpdated], [0, 20]);
    assert.equal(await count('SELECT COUNT(*) n FROM questions'), 20);
    assert.equal(await count('SELECT COUNT(*) n FROM question_groups'), 2);
  });

  await t.test('Dữ liệu đọc từ DB qua serializer học viên không lộ đáp án', async () => {
    const group = await qb.findGroupByExternalId('demo-listening-campus-museum-001');
    const rows = await qb.listQuestionsByGroup(group.groupId);
    assert.equal(rows.length, 10);
    for (const row of rows) {
      const text = JSON.stringify(toStudentQuestion(row));
      assert.ok(!/answerKey|acceptedAnswers|explanation|gradingMethod/.test(text), row.externalId);
      assert.ok(toStaffQuestion(row).answerKey.answer);
    }
  });

  await t.test('Lưu một nhóm là NGUYÊN TỬ: một câu lỗi thì rollback cả nhóm', async () => {
    const before = [await count('SELECT COUNT(*) n FROM question_groups'), await count('SELECT COUNT(*) n FROM questions')];
    const good = plan().sets[0];
    await assert.rejects(() => qb.saveGroupWithQuestions({
      ...good.group, externalId: 'rollback-test', skillId: 2, status: 'published', createdBy: admin.userId,
      questions: [{ ...good.questions[0], externalId: 'rb-1' }, { ...good.questions[1], externalId: 'rb-2', type: 'not_a_real_type' }],
    }));
    assert.deepEqual([await count('SELECT COUNT(*) n FROM question_groups'), await count('SELECT COUNT(*) n FROM questions')], before);
    assert.equal(await qb.findGroupByExternalId('rollback-test'), null);
  });

  await t.test('Audio qua file service: gắn một lần, lưu đúng loại, lần chạy sau không tải lại', async () => {
    const storage = createLocalStorage({ rootDir: uploadDir });
    await storage.init();
    const fileRepo = createFileRepository(pool);
    const fileService = createFileService({ fileRepo, courseRepo: createCourseRepository(pool), userRepo: users, auditRepo: createAuditRepository(pool), access: null, storage, config, logger: createLogger({ level: 'silent' }) });
    let uploads = 0;
    const audioFor = async (asset) => {
      uploads += 1;
      const tmp = path.join(storage.tmpDir, crypto.randomUUID());
      fs.copyFileSync(path.join(__dirname, '..', 'fixtures', 'sample.mp3'), tmp); // mp3 mẫu thay cho file audio thật
      const f = await fileService.upload({ userId: admin.userId, role: 'admin' }, { tmpPath: tmp, originalName: path.basename(asset), purpose: 'listening_audio' });
      await fileRepo.setAccessLevel(f.id, 'class');
      return f.id;
    };
    const s1 = await runDemoImport(plan(), { qbRepo: qb, createdBy: admin.userId, audioFor, logger: quiet });
    assert.equal(s1.audioAttached, 1);
    const group = await qb.findGroupByExternalId('demo-listening-campus-museum-001');
    assert.ok(group.audioFileId);
    const file = await fileRepo.findById(group.audioFileId);
    assert.deepEqual([file.purpose, file.mimeType, file.originalName, file.accessLevel], ['listening_audio', 'audio/mpeg', 'listening-campus-services.mp3', 'class']);
    assert.ok(fs.existsSync(path.join(uploadDir, file.storageKey)));

    await runDemoImport(plan(), { qbRepo: qb, createdBy: admin.userId, audioFor, logger: quiet });
    assert.equal(uploads, 1, 'chạy lại không tải audio lần nữa');
    assert.equal((await qb.findGroupByExternalId('demo-listening-campus-museum-001')).audioFileId, group.audioFileId, 'import lại không làm mất audio');
    assert.equal(await count('SELECT COUNT(*) n FROM files'), 1);
    // Tệp audio đang được nhóm câu hỏi tham chiếu nên không xóa được
    assert.equal(await fileRepo.referenceCount(group.audioFileId), 1);
  });
});
