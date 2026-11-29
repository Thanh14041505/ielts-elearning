'use strict';
/**
 * Test ĐỒNG THỜI cho lượt làm bài trên MySQL THẬT (M7). Chạy bằng: npm run test:integration (database test riêng).
 * Chứng minh: bắt đầu song song chỉ tạo MỘT lượt; nộp/chốt song song chỉ có MỘT bên thắng; autosave song song với nộp
 * không bao giờ để lọt câu trả lời vào lượt đã chốt; ràng buộc UNIQUE ở tầng DB chặn lượt dở thứ hai.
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
const { createAttemptRepository } = require('../../src/repositories/attemptRepository');
const { createGradingRepository } = require('../../src/repositories/gradingRepository');
const { createFileRepository } = require('../../src/repositories/fileRepository');
const { gradeAttempt } = require('../../src/modules/grading/autoGrade');
const { defaultRubricFor } = require('../../src/modules/grading/rubrics');

test('Làm bài: tính đồng thời và ràng buộc DB trên MySQL', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const config = loadConfig();
  const pool = createPool(config.db);
  t.after(() => pool.end());
  const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
  const conn = await pool.getConnection();
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t: name } of tables) if (!['roles', 'skills', 'topics', 'system_settings'].includes(name)) await conn.query(`TRUNCATE TABLE \`${name}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1'); conn.release();

  const rnd = () => crypto.randomBytes(3).toString('hex');
  const users = createUserRepository(pool); const courses = createCourseRepository(pool); const classes = createClassRepository(pool);
  const qb = createQuestionBankRepository(pool); const assessments = createAssessmentRepository(pool); const attempts = createAttemptRepository(pool);
  const mkUser = (role) => users.createWithRole({ email: `at.${rnd()}@it.test`, passwordHash: 'x'.repeat(60), fullName: 'U', roleCode: role });
  const admin = await mkUser('admin');
  const course = await courses.create({ code: `C-${rnd()}`, title: 'T', status: 'published', createdBy: admin.userId });
  const cls = await classes.create({ courseId: course.courseId, code: `K-${rnd()}`, name: 'K', status: 'active', createdBy: admin.userId });
  const readingId = await qb.findSkillIdByCode('reading');
  const content = { prompt: 'Q?', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] };
  const key = { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' };

  // Một đề đã publish với 2 câu, đủ để autosave có đích (FK tới assessment_questions).
  async function publishedAssessment(maxAttempts = 3) {
    const a = await assessments.create({ classId: cls.classId, title: 'A', type: 'mock_test', maxAttempts, releasePolicy: 'after_grading', createdBy: admin.userId });
    const sec = await assessments.createSection({ assessmentId: a.assessmentId, skillId: readingId, title: 'R' });
    const qids = [];
    for (let i = 0; i < 2; i += 1) qids.push((await qb.createQuestion({ skillId: readingId, type: 'multiple_choice', difficulty: 'medium', content, answerKey: key, points: 1, status: 'published', createdBy: admin.userId })).questionId);
    await assessments.addQuestions({ assessmentId: a.assessmentId, sectionId: sec.result, items: qids.map((q) => ({ questionId: q, type: 'multiple_choice', points: 1 })) });
    assert.equal((await assessments.publish({ assessmentId: a.assessmentId, publishedAt: new Date() })).ok, true);
    const items = await assessments.listPublishedItems(a.assessmentId);
    return { assessmentId: a.assessmentId, aq: items.map((i) => i.assessmentQuestionId), maxAttempts };
  }
  const startArgs = (a, studentId, over = {}) => ({ assessmentId: a.assessmentId, studentId, startedAt: new Date('2026-12-01T09:00:00Z'), deadlineAt: new Date('2026-12-01T09:30:00Z'), shuffleSeed: 123456, maxAttempts: a.maxAttempts, ...over });
  const count = async (sql, p) => Number((await pool.query(sql, p))[0][0].n);

  await t.test('8 request bắt đầu song song của cùng một học viên: đúng MỘT lượt, mọi bên nhận cùng attemptId', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const results = await Promise.all(Array.from({ length: 8 }, () => attempts.start(startArgs(a, s.userId))));
    assert.equal(new Set(results.map((r) => r.attempt.attemptId)).size, 1);
    assert.equal(results.filter((r) => r.created).length, 1, 'chỉ một request tạo mới');
    assert.equal(await count('SELECT COUNT(*) AS n FROM assessment_attempts WHERE assessment_id = ? AND student_id = ?', [a.assessmentId, s.userId]), 1);
    assert.equal(results[0].attempt.attemptNo, 1); assert.equal(results[0].attempt.shuffleSeed, 123456);
    assert.equal(new Date(results[0].attempt.deadlineAt).toISOString(), '2026-12-01T09:30:00.000Z', 'DATETIME UTC đi về đúng');
  });

  await t.test('Giới hạn số lượt chịu được song song: maxAttempts=1, sau khi chốt, nhiều request bắt đầu đều bị từ chối', async () => {
    const a = await publishedAssessment(1); const s = await mkUser('student');
    const first = await attempts.start(startArgs(a, s.userId));
    await attempts.finalize(first.attempt.attemptId, () => ({ status: 'submitted', submittedAt: new Date('2026-12-01T09:10:00Z') }));
    const results = await Promise.all(Array.from({ length: 6 }, () => attempts.start(startArgs(a, s.userId))));
    assert.ok(results.every((r) => r.limitReached === true));
    assert.equal(await count('SELECT COUNT(*) AS n FROM assessment_attempts WHERE assessment_id = ? AND student_id = ?', [a.assessmentId, s.userId]), 1);
  });

  await t.test('Chốt chặn DB: không thể có hai lượt in_progress cho cùng học viên + đề, nhưng chốt xong thì tạo được lượt kế', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const first = await attempts.start(startArgs(a, s.userId));
    const raw = (no) => pool.execute("INSERT INTO assessment_attempts (assessment_id, student_id, attempt_no, status, started_at, shuffle_seed) VALUES (?, ?, ?, 'in_progress', NOW(), 1)", [a.assessmentId, s.userId, no]);
    await assert.rejects(raw(2), (e) => e.code === 'ER_DUP_ENTRY' && /uq_attempt_one_open/.test(e.message), 'uq_attempt_one_open');
    await assert.rejects(pool.execute("INSERT INTO assessment_attempts (assessment_id, student_id, attempt_no, status, started_at, shuffle_seed) VALUES (?, ?, 1, 'submitted', NOW(), 1)", [a.assessmentId, s.userId]), (e) => e.code === 'ER_DUP_ENTRY', 'uq_attempt_no');
    await attempts.finalize(first.attempt.attemptId, () => ({ status: 'submitted', submittedAt: new Date('2026-12-01T09:10:00Z') }));
    await raw(2); // sau khi chốt, lượt in_progress mới hợp lệ
  });

  await t.test('Nộp song song với quét định kỳ: đúng một bên chốt (changed=true), trạng thái cuối nhất quán', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const { attempt } = await attempts.start(startArgs(a, s.userId));
    const decide = (status) => () => ({ status, submittedAt: new Date('2026-12-01T09:30:00Z') });
    const runs = await Promise.all([attempts.finalize(attempt.attemptId, decide('submitted')), attempts.finalize(attempt.attemptId, decide('auto_submitted')), attempts.finalize(attempt.attemptId, decide('submitted'))]);
    assert.equal(runs.filter((r) => r.changed).length, 1);
    const final = await attempts.findById(attempt.attemptId);
    assert.equal(final.status, runs.find((r) => r.changed).attempt.status);
    assert.equal(final.timeSpentSeconds, 1800);
    assert.ok(runs.every((r) => r.attempt.status === final.status || r.changed === false));
  });

  await t.test('Autosave song song với nộp (20 vòng): câu trả lời chỉ lưu được khi autosave thắng; không bao giờ lọt vào lượt đã chốt', async () => {
    const a = await publishedAssessment(30); const s = await mkUser('student');
    let savedBeforeClose = 0; let rejected = 0;
    for (let round = 0; round < 20; round += 1) {
      const { attempt } = await attempts.start(startArgs(a, s.userId));
      const guard = (locked) => (locked.status !== 'in_progress' ? 'closed' : null);
      const saves = Array.from({ length: 4 }, (_, i) => attempts.saveAnswer({ attemptId: attempt.attemptId, assessmentQuestionId: a.aq[i % 2], answer: `v${round}-${i}`, savedAt: new Date(), guard }));
      const [fin, ...saved] = await Promise.all([attempts.finalize(attempt.attemptId, () => ({ status: 'submitted', submittedAt: new Date('2026-12-01T09:20:00Z') })), ...saves]);
      assert.equal(fin.changed, true);
      const okCount = saved.filter((r) => r.ok).length;
      savedBeforeClose += okCount; rejected += saved.length - okCount;
      saved.filter((r) => !r.ok).forEach((r) => assert.equal(r.reason, 'closed'));
      // Câu trả lời trong DB phải khớp với việc có autosave nào thành công hay không
      const rows = await attempts.listAnswers(attempt.attemptId);
      if (okCount === 0) assert.equal(rows.length, 0, 'autosave bị từ chối thì không được để lại dòng nào');
      else assert.ok(rows.length >= 1 && rows.length <= 2);
      // Sau khi chốt, mọi autosave tiếp theo đều bị từ chối và không đổi dữ liệu
      const before = JSON.stringify(rows);
      const late = await attempts.saveAnswer({ attemptId: attempt.attemptId, assessmentQuestionId: a.aq[0], answer: 'LATE', savedAt: new Date(), guard });
      assert.equal(late.ok, false);
      assert.equal(JSON.stringify(await attempts.listAnswers(attempt.attemptId)), before);
    }
    assert.ok(savedBeforeClose + rejected === 80);
  });

  await t.test('Nộp chen vào GIỮA lúc autosave đang ghi (cố ý làm chậm câu INSERT): autosave đã được nhận thì lượt phải còn mở lúc ghi', async () => {
    // Bọc pool để câu INSERT câu trả lời bị trễ 40ms, tạo cửa sổ đua rộng. Ngay trước khi ghi, đọc trạng thái lượt bằng một kết nối KHÁC:
    // nếu lượt đã bị chốt mà autosave vẫn ghi thì khóa dòng đã bị hỏng (câu trả lời lọt vào lượt đã nộp).
    const violations = [];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const slowPool = {
      execute: (...a) => pool.execute(...a), query: (...a) => pool.query(...a),
      async getConnection() {
        const c = await pool.getConnection();
        return new Proxy(c, {
          get(target, key) {
            if (key === 'execute') {
              return async (sql, params) => {
                if (/INSERT INTO attempt_answers/.test(sql)) {
                  await sleep(40);
                  const [rows] = await pool.query('SELECT status FROM assessment_attempts WHERE attempt_id = ?', [params[0]]);
                  if (rows[0].status !== 'in_progress') violations.push({ attemptId: params[0], status: rows[0].status });
                }
                return target.execute(sql, params);
              };
            }
            const v = target[key];
            return typeof v === 'function' ? v.bind(target) : v;
          },
        });
      },
    };
    const slowAttempts = createAttemptRepository(slowPool);
    const a = await publishedAssessment(30); const s = await mkUser('student');
    for (let round = 0; round < 8; round += 1) {
      const { attempt } = await attempts.start(startArgs(a, s.userId));
      const save = slowAttempts.saveAnswer({ attemptId: attempt.attemptId, assessmentQuestionId: a.aq[0], answer: 'slow', savedAt: new Date(), guard: (l) => (l.status !== 'in_progress' ? 'closed' : null) });
      await sleep(10); // để autosave kịp đọc/khóa lượt, rồi mới nộp
      const fin = attempts.finalize(attempt.attemptId, () => ({ status: 'submitted', submittedAt: new Date('2026-12-01T09:20:00Z') }));
      const [sv, fn] = await Promise.all([save, fin]);
      assert.equal(sv.ok, true, 'autosave vào trước nên được nhận'); assert.equal(fn.changed, true);
      assert.equal((await attempts.findById(attempt.attemptId)).status, 'submitted');
      assert.equal((await attempts.listAnswers(attempt.attemptId)).length, 1);
    }
    assert.deepEqual(violations, [], 'không được ghi câu trả lời vào lượt đã chốt');
  });

  await t.test('Autosave song song trên cùng một câu: luôn đúng một dòng (upsert), giá trị là một trong các giá trị đã gửi', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const { attempt } = await attempts.start(startArgs(a, s.userId));
    const values = Array.from({ length: 10 }, (_, i) => `x${i}`);
    const out = await Promise.all(values.map((v) => attempts.saveAnswer({ attemptId: attempt.attemptId, assessmentQuestionId: a.aq[0], answer: v, savedAt: new Date(), guard: () => null })));
    assert.ok(out.every((r) => r.ok));
    const rows = await attempts.listAnswers(attempt.attemptId);
    assert.equal(rows.length, 1); assert.ok(values.includes(rows[0].answer));
    assert.equal(await count('SELECT COUNT(*) AS n FROM attempt_answers WHERE attempt_id = ?', [attempt.attemptId]), 1);
  });

  const submit = (status = 'submitted') => () => ({ status, submittedAt: new Date('2026-12-01T09:20:00Z') });
  const answer = (attemptId, aq, value, savedAt = new Date('2026-12-01T09:05:00Z')) => attempts.saveAnswer({ attemptId, assessmentQuestionId: aq, answer: value, savedAt, guard: () => null });

  await t.test('Chấm trong transaction chốt (M8): điểm từng câu + điểm lượt được ghi đúng; câu bỏ trống tính 0; mốc lưu câu trả lời không bị đổi', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const { attempt } = await attempts.start(startArgs(a, s.userId));
    await answer(attempt.attemptId, a.aq[0], 'A'); // đáp án đúng là A
    await answer(attempt.attemptId, a.aq[1], 'B'); // sai
    const [[beforeRow]] = await pool.query('SELECT saved_at FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [attempt.attemptId, a.aq[0]]);
    const r = await attempts.finalize(attempt.attemptId, submit(), gradeAttempt);
    assert.equal(r.changed, true);
    assert.deepEqual([r.attempt.objectiveScore, r.attempt.totalScore, r.attempt.maxScore, r.attempt.gradingStatus], [1, 1, 2, 'not_required'], 'DECIMAL đọc về là số');
    const graded = await attempts.listGradedAnswers(attempt.attemptId);
    const byAq = Object.fromEntries(graded.map((g) => [g.assessmentQuestionId, g]));
    assert.deepEqual([byAq[a.aq[0]].isCorrect, byAq[a.aq[0]].finalScore, byAq[a.aq[1]].isCorrect, byAq[a.aq[1]].finalScore], [true, 1, false, 0]);
    const [[afterRow]] = await pool.query('SELECT saved_at FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [attempt.attemptId, a.aq[0]]);
    assert.equal(new Date(afterRow.saved_at).getTime(), new Date(beforeRow.saved_at).getTime(), 'chấm điểm không được đổi saved_at (ON UPDATE)');
    // Lượt không trả lời câu nào: 0 điểm, không có dòng câu trả lời
    const s2 = await mkUser('student');
    const empty = await attempts.start(startArgs(a, s2.userId));
    const e = await attempts.finalize(empty.attempt.attemptId, submit(), gradeAttempt);
    assert.deepEqual([e.attempt.totalScore, e.attempt.maxScore], [0, 2]);
    assert.equal((await attempts.listGradedAnswers(empty.attempt.attemptId)).length, 0);
  });

  await t.test('Chốt + chấm song song (3 bên): chỉ một bên chốt và chấm, điểm nhất quán', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const { attempt } = await attempts.start(startArgs(a, s.userId));
    await answer(attempt.attemptId, a.aq[0], 'A'); await answer(attempt.attemptId, a.aq[1], 'A');
    let graderCalls = 0;
    const counting = (input) => { graderCalls += 1; return gradeAttempt(input); };
    const runs = await Promise.all([1, 2, 3].map(() => attempts.finalize(attempt.attemptId, submit(), counting)));
    assert.equal(runs.filter((x) => x.changed).length, 1);
    assert.equal(graderCalls, 1, 'chấm đúng một lần');
    const fin = await attempts.findById(attempt.attemptId);
    assert.deepEqual([fin.totalScore, fin.maxScore, fin.status], [2, 2, 'submitted']);
  });

  await t.test('Chấm lỗi giữa chừng thì TOÀN BỘ việc chốt bị hủy (không có lượt đã nộp mà thiếu điểm)', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student');
    const { attempt } = await attempts.start(startArgs(a, s.userId));
    await answer(attempt.attemptId, a.aq[0], 'A');
    await assert.rejects(attempts.finalize(attempt.attemptId, submit(), () => { throw new Error('boom'); }), /boom/);
    const still = await attempts.findById(attempt.attemptId);
    assert.deepEqual([still.status, still.submittedAt, still.totalScore], ['in_progress', null, null]);
    const [row] = (await attempts.listGradedAnswers(attempt.attemptId));
    assert.deepEqual([row.isCorrect, row.finalScore], [null, null], 'không để lại điểm một nửa');
    // Làm lại bình thường sau lỗi
    assert.equal((await attempts.finalize(attempt.attemptId, submit(), gradeAttempt)).changed, true);
  });

  await t.test('Lịch sử theo học viên (M8): mới nhất trước, phân trang, lọc theo đề, kèm thông tin đề để quyết định công bố', async () => {
    const a = await publishedAssessment(5); const b = await publishedAssessment(); const s = await mkUser('student'); const other = await mkUser('student');
    const made = [];
    for (let i = 0; i < 3; i += 1) { const st = await attempts.start(startArgs(a, s.userId)); made.push(st.attempt.attemptId); await attempts.finalize(st.attempt.attemptId, submit(), gradeAttempt); }
    const bb = await attempts.start(startArgs(b, s.userId)); made.push(bb.attempt.attemptId);
    await attempts.start(startArgs(a, other.userId));
    const all = await attempts.listByStudent({ studentId: s.userId, page: 1, pageSize: 10 });
    assert.equal(all.total, 4); assert.deepEqual(all.rows.map((r) => r.attempt.attemptId), [...made].reverse());
    assert.deepEqual([all.rows[1].assessment.releasePolicy, all.rows[1].assessment.resultsReleased, all.rows[1].attempt.totalScore], ['after_grading', false, 0]);
    const p2 = await attempts.listByStudent({ studentId: s.userId, page: 2, pageSize: 3 });
    assert.deepEqual(p2.rows.map((r) => r.attempt.attemptId), [made[0]]);
    const f = await attempts.listByStudent({ studentId: s.userId, assessmentId: b.assessmentId, page: 1, pageSize: 10 });
    assert.deepEqual(f.rows.map((r) => r.attempt.attemptId), [bb.attempt.attemptId]);
  });

  // =========================================================================================
  // M9b: chấm tay trên MySQL thật (SQL của hàng đợi, transaction chấm + tính lại điểm lượt, đồng thời)
  // =========================================================================================
  const grading = createGradingRepository(pool);
  const writingId = await qb.findSkillIdByCode('writing');
  const essayContent = { prompt: 'Write about the chart.', responseType: 'long_text', minWords: 150 };

  // Đề đã publish: 1 câu trắc nghiệm Reading (đáp án A, 1 điểm) + 2 essay Writing (9 và 18 điểm). aq = [mc, essay1, essay2].
  async function writingAssessment({ classId = cls.classId } = {}) {
    const a = await assessments.create({ classId, title: 'W', type: 'mock_test', maxAttempts: 30, releasePolicy: 'after_grading', createdBy: admin.userId });
    const rSec = await assessments.createSection({ assessmentId: a.assessmentId, skillId: readingId, title: 'R' });
    const wSec = await assessments.createSection({ assessmentId: a.assessmentId, skillId: writingId, title: 'W' });
    const mcQ = await qb.createQuestion({ skillId: readingId, type: 'multiple_choice', difficulty: 'medium', content, answerKey: key, points: 1, status: 'published', createdBy: admin.userId });
    const essay = (points) => qb.createQuestion({ skillId: writingId, type: 'essay', difficulty: 'medium', content: essayContent, answerKey: null, rubric: defaultRubricFor('essay'), points, status: 'published', createdBy: admin.userId });
    const [e1, e2] = [await essay(9), await essay(18)];
    await assessments.addQuestions({ assessmentId: a.assessmentId, sectionId: rSec.result, items: [{ questionId: mcQ.questionId, type: 'multiple_choice', points: 1 }] });
    await assessments.addQuestions({ assessmentId: a.assessmentId, sectionId: wSec.result, items: [{ questionId: e1.questionId, type: 'essay', points: 9 }, { questionId: e2.questionId, type: 'essay', points: 18 }] });
    assert.equal((await assessments.publish({ assessmentId: a.assessmentId, publishedAt: new Date() })).ok, true);
    const items = await assessments.listPublishedItems(a.assessmentId);
    return { assessmentId: a.assessmentId, aq: items.sort((x, y) => x.assessmentQuestionId - y.assessmentQuestionId).map((i) => i.assessmentQuestionId), questionIds: [mcQ.questionId, e1.questionId, e2.questionId] };
  }
  // Một học viên làm xong và nộp (mc đúng, hai essay có bài), trả về attempt đã chốt + answerId của hai essay.
  async function submittedWriting(w, { submittedAt = new Date('2026-12-01T09:20:00Z') } = {}) {
    const s = await mkUser('student');
    const { attempt } = await attempts.start({ ...startArgs({ assessmentId: w.assessmentId, maxAttempts: 30 }, s.userId) });
    await answer(attempt.attemptId, w.aq[0], 'A'); await answer(attempt.attemptId, w.aq[1], 'essay one text'); await answer(attempt.attemptId, w.aq[2], 'essay two text');
    const fin = await attempts.finalize(attempt.attemptId, () => ({ status: 'submitted', submittedAt }), gradeAttempt);
    const graded = await attempts.listGradedAnswers(attempt.attemptId);
    const idOf = async (aq) => Number((await pool.query('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [attempt.attemptId, aq]))[0][0].answer_id);
    return { studentId: s.userId, attemptId: attempt.attemptId, fin: fin.attempt, graded, id1: await idOf(w.aq[1]), id2: await idOf(w.aq[2]) };
  }
  const gradeArgs = (answerId, score, extra = {}) => ({ answerId, graderId: admin.userId, gradedAt: new Date('2026-12-02T10:00:00Z'), grade: { manualScore: score, rubricScores: { task_response: 7, coherence_cohesion: 7, lexical_resource: 7, grammatical_range_accuracy: 7 }, feedback: 'ok' }, guard: () => null, ...extra });

  await t.test('Câu essay lưu answer_key là SQL NULL (không phải JSON null), rubric được lưu và được sao vào snapshot khi publish', async () => {
    const w = await writingAssessment();
    const [[q]] = await pool.query('SELECT answer_key_json IS NULL AS no_key, rubric_json FROM questions WHERE question_id = ?', [w.questionIds[1]]);
    assert.equal(Number(q.no_key), 1, 'answer_key_json phải là SQL NULL');
    const rubric = typeof q.rubric_json === 'string' ? JSON.parse(q.rubric_json) : q.rubric_json;
    assert.equal(rubric.criteria.length, 4);
    const [[snap]] = await pool.query('SELECT answer_key_snapshot_json IS NULL AS no_key, rubric_snapshot_json FROM assessment_questions WHERE assessment_question_id = ?', [w.aq[1]]);
    assert.equal(Number(snap.no_key), 1);
    const sr = typeof snap.rubric_snapshot_json === 'string' ? JSON.parse(snap.rubric_snapshot_json) : snap.rubric_snapshot_json;
    assert.deepEqual(sr, rubric, 'snapshot rubric = rubric của câu lúc publish');
    const items = await assessments.listPublishedItems(w.assessmentId);
    assert.equal(items.find((i) => i.assessmentQuestionId === w.aq[1]).snapshot.rubric.criteria.length, 4);
  });

  await t.test('Chốt lượt có essay: essay có bài => pending, essay trống => 0 điểm không chờ ai; lượt pending với điểm tạm thời chỉ gồm phần tự chấm', async () => {
    const w = await writingAssessment();
    const sub = await submittedWriting(w);
    assert.deepEqual([sub.fin.gradingStatus, sub.fin.objectiveScore, sub.fin.totalScore, sub.fin.maxScore, sub.fin.teacherScore], ['pending', 1, 1, 28, null]);
    const byAq = Object.fromEntries(sub.graded.map((g) => [g.assessmentQuestionId, g]));
    assert.deepEqual([byAq[w.aq[1]].gradingStatus, byAq[w.aq[1]].finalScore, byAq[w.aq[0]].gradingStatus], ['pending', null, 'not_required']);
    // Học viên chỉ viết một essay, essay còn lại để trống (có dòng nhưng rỗng)
    const s2 = await mkUser('student');
    const st = await attempts.start(startArgs({ assessmentId: w.assessmentId, maxAttempts: 30 }, s2.userId));
    await answer(st.attempt.attemptId, w.aq[1], 'only essay one'); await answer(st.attempt.attemptId, w.aq[2], null);
    const fin = await attempts.finalize(st.attempt.attemptId, submit(), gradeAttempt);
    const rows = Object.fromEntries((await attempts.listGradedAnswers(st.attempt.attemptId)).map((g) => [g.assessmentQuestionId, g]));
    assert.deepEqual([rows[w.aq[1]].gradingStatus, rows[w.aq[2]].gradingStatus, rows[w.aq[2]].finalScore], ['pending', 'not_required', 0]);
    assert.equal(fin.attempt.gradingStatus, 'pending');
  });

  await t.test('saveGrade: lượt đi pending -> partial -> completed (status graded); DECIMAL đúng; chấm lại KHÔNG cộng dồn', async () => {
    const w = await writingAssessment(); const sub = await submittedWriting(w);
    const r1 = await grading.saveGrade(gradeArgs(sub.id1, 6.75));
    assert.equal(r1.ok, true); assert.deepEqual(r1.previous, { finalScore: null, gradingStatus: 'pending' });
    let a = await attempts.findById(sub.attemptId);
    assert.deepEqual([a.gradingStatus, a.status, a.teacherScore, a.totalScore, a.gradedBy], ['partial', 'submitted', 6.75, 7.75, null]);
    const r2 = await grading.saveGrade(gradeArgs(sub.id2, 13.5));
    assert.equal(r2.ok, true);
    a = await attempts.findById(sub.attemptId);
    assert.deepEqual([a.gradingStatus, a.status, a.teacherScore, a.totalScore, a.maxScore, a.gradedBy], ['completed', 'graded', 20.25, 21.25, 28, admin.userId]);
    assert.equal(new Date(a.gradedAt).toISOString(), '2026-12-02T10:00:00.000Z');
    const ctx = await grading.findAnswerContext(sub.id1);
    assert.deepEqual([ctx.answer.gradingStatus, ctx.answer.manualScore, ctx.answer.finalScore, ctx.answer.feedback, ctx.answer.gradedBy], ['graded', 6.75, 6.75, 'ok', admin.userId]);
    assert.deepEqual(ctx.answer.rubricScores, { task_response: 7, coherence_cohesion: 7, lexical_resource: 7, grammatical_range_accuracy: 7 });
    assert.equal(ctx.item.rubric.criteria.length, 4); assert.equal(ctx.item.points, 9); assert.equal(ctx.assessment.classId, cls.classId);
    // Chấm lại Task 1 thành 8: 8 + 13.5 + 1 = 22.5 (không phải 29.25)
    const r3 = await grading.saveGrade(gradeArgs(sub.id1, 8));
    assert.deepEqual(r3.previous, { finalScore: 6.75, gradingStatus: 'graded' });
    a = await attempts.findById(sub.attemptId);
    assert.deepEqual([a.teacherScore, a.totalScore, a.gradingStatus, a.status], [21.5, 22.5, 'completed', 'graded']);
    // Điểm của câu tự chấm (trắc nghiệm) không bị đụng
    const mcRow = (await attempts.listGradedAnswers(sub.attemptId)).find((g) => g.assessmentQuestionId === w.aq[0]);
    assert.deepEqual([mcRow.isCorrect, mcRow.finalScore, mcRow.gradingStatus], [true, 1, 'not_required']);
  });

  await t.test('Hai người chấm HAI câu của cùng một lượt song song (15 vòng): điểm tổng luôn đủ cả hai, lượt luôn kết thúc completed/graded', async () => {
    const w = await writingAssessment();
    for (let round = 0; round < 15; round += 1) {
      const sub = await submittedWriting(w);
      const [a, b] = await Promise.all([grading.saveGrade(gradeArgs(sub.id1, 5)), grading.saveGrade(gradeArgs(sub.id2, 10, { graderId: admin.userId }))]);
      assert.deepEqual([a.ok, b.ok], [true, true]);
      const att = await attempts.findById(sub.attemptId);
      assert.deepEqual([att.teacherScore, att.totalScore, att.gradingStatus, att.status], [15, 16, 'completed', 'graded'], `vòng ${round}: không được mất điểm của câu nào`);
    }
  });

  await t.test('Chấm lại song song cùng một câu: kết quả cuối khớp đúng một trong các lần chấm, tổng lượt nhất quán với câu đó', async () => {
    const w = await writingAssessment(); const sub = await submittedWriting(w);
    await grading.saveGrade(gradeArgs(sub.id2, 9));
    const scores = [2, 4, 6, 8];
    const out = await Promise.all(scores.map((sc) => grading.saveGrade(gradeArgs(sub.id1, sc))));
    assert.ok(out.every((o) => o.ok));
    const ctx = await grading.findAnswerContext(sub.id1);
    assert.ok(scores.includes(ctx.answer.finalScore));
    const att = await attempts.findById(sub.attemptId);
    assert.equal(att.totalScore, 1 + 9 + ctx.answer.finalScore, 'tổng lượt khớp điểm cuối của câu');
    // `previous` (ghi vào audit) phải phản ánh ĐÚNG lần chấm ngay trước đó: chỉ lần chấm đầu tiên thấy 'pending',
    // các lần sau phải thấy 'graded' kèm điểm của một lần chấm khác (nếu đọc không khóa sẽ thấy ảnh cũ 'pending' sai).
    assert.equal(out.filter((o) => o.previous.gradingStatus === 'pending').length, 1, 'đúng một lần chấm là lần đầu');
    for (const o of out.filter((x) => x.previous.gradingStatus === 'graded')) assert.ok(scores.includes(o.previous.finalScore), 'điểm trước đó là điểm của một lần chấm trước');
  });

  await t.test('saveGrade bị từ chối bởi guard: hoàn tác hoàn toàn (không ghi điểm, không đổi lượt); không tồn tại trả not_found', async () => {
    const w = await writingAssessment(); const sub = await submittedWriting(w);
    const rej = await grading.saveGrade(gradeArgs(sub.id1, 5, { guard: () => 'attempt_not_submitted' }));
    assert.deepEqual(rej, { ok: false, reason: 'attempt_not_submitted' });
    const ctx = await grading.findAnswerContext(sub.id1);
    assert.deepEqual([ctx.answer.gradingStatus, ctx.answer.finalScore, ctx.answer.gradedBy], ['pending', null, null]);
    const a = await attempts.findById(sub.attemptId);
    assert.deepEqual([a.gradingStatus, a.totalScore, a.status], ['pending', 1, 'submitted']);
    assert.deepEqual(await grading.saveGrade(gradeArgs(99999999, 5)), { ok: false, reason: 'not_found' });
  });

  await t.test('Hàng đợi SQL: giáo viên chỉ thấy lớp mình, đề công khai chỉ Admin thấy, thứ tự theo giờ nộp, phân trang, lọc, câu trống/lượt dở không vào', async () => {
    const teacher = await mkUser('teacher'); const other = await mkUser('teacher');
    // Hai lớp RIÊNG cho test này: các test trước dùng chung `cls` và để lại bài chờ chấm, nên không dùng `cls` ở đây để kết quả chính xác.
    const cls1 = await classes.create({ courseId: course.courseId, code: `K1-${rnd()}`, name: 'K1', status: 'active', createdBy: admin.userId });
    const cls2 = await classes.create({ courseId: course.courseId, code: `K2-${rnd()}`, name: 'K2', status: 'active', createdBy: admin.userId });
    await classes.addTeacher(cls1.classId, teacher.userId, admin.userId); await classes.addTeacher(cls2.classId, other.userId, admin.userId);
    const wMine = await writingAssessment({ classId: cls1.classId }); const wOther = await writingAssessment({ classId: cls2.classId });
    const early = await submittedWriting(wMine, { submittedAt: new Date('2026-12-01T09:10:00Z') });
    const lateMine = await submittedWriting(wMine, { submittedAt: new Date('2026-12-01T09:40:00Z') });
    const theirs = await submittedWriting(wOther, { submittedAt: new Date('2026-12-01T09:20:00Z') });
    // Lượt đang làm dở có essay: chưa chốt nên không vào hàng đợi
    const s = await mkUser('student'); const doing = await attempts.start(startArgs({ assessmentId: wMine.assessmentId, maxAttempts: 30 }, s.userId));
    await answer(doing.attempt.attemptId, wMine.aq[1], 'half written');

    const mine = await grading.listQueue({ scope: { role: 'teacher', userId: teacher.userId }, status: 'pending', page: 1, pageSize: 50 });
    const ids = mine.rows.map((r) => r.answerId);
    assert.deepEqual(ids, [early.id1, early.id2, lateMine.id1, lateMine.id2], 'chỉ lớp của mình, cũ nhất trước (theo giờ nộp), mỗi essay một dòng');
    assert.ok(!ids.includes(theirs.id1) && !ids.includes(doing.attempt.attemptId));
    assert.equal(mine.total, 4);
    const r0 = mine.rows[0];
    assert.deepEqual([r0.assessment.assessmentId, r0.cls.classId, r0.item.type, r0.item.points, r0.gradingStatus, r0.finalScore, r0.answer], [wMine.assessmentId, cls1.classId, 'essay', 9, 'pending', null, 'essay one text']);
    assert.equal(r0.student.userId, early.studentId); assert.ok(r0.student.fullName.length > 0);
    const adminView = await grading.listQueue({ scope: { role: 'admin', userId: admin.userId }, status: 'pending', page: 1, pageSize: 1000 });
    for (const id of [early.id1, theirs.id1]) assert.ok(adminView.rows.some((r) => r.answerId === id), 'admin thấy tất cả');
    const p2 = await grading.listQueue({ scope: { role: 'teacher', userId: teacher.userId }, status: 'pending', page: 2, pageSize: 3 });
    assert.deepEqual(p2.rows.map((r) => r.answerId), [lateMine.id2]);
    const byAssessment = await grading.listQueue({ scope: { role: 'admin', userId: admin.userId }, status: 'pending', assessmentId: wOther.assessmentId, page: 1, pageSize: 50 });
    assert.deepEqual(byAssessment.rows.map((r) => r.answerId), [theirs.id1, theirs.id2]);
    const byClass = await grading.listQueue({ scope: { role: 'admin', userId: admin.userId }, status: 'pending', classId: cls2.classId, page: 1, pageSize: 50 });
    assert.ok(byClass.rows.every((r) => r.assessment.classId === cls2.classId) && byClass.total >= 2);
    // Chấm xong một câu: sang danh sách graded, rời pending
    await grading.saveGrade(gradeArgs(early.id1, 6));
    assert.deepEqual((await grading.listQueue({ scope: { role: 'teacher', userId: teacher.userId }, status: 'graded', page: 1, pageSize: 50 })).rows.map((r) => r.answerId), [early.id1]);
    assert.equal((await grading.listQueue({ scope: { role: 'teacher', userId: teacher.userId }, status: 'pending', page: 1, pageSize: 50 })).total, 3);
    // Đề công khai (class_id NULL): giáo viên không thấy, Admin thấy
    const pub = await assessments.create({ classId: null, isPublicPractice: true, title: 'Pub', type: 'practice', maxAttempts: 5, releasePolicy: 'after_submit', createdBy: admin.userId });
    const wSec = await assessments.createSection({ assessmentId: pub.assessmentId, skillId: writingId, title: 'W' });
    const e = await qb.createQuestion({ skillId: writingId, type: 'essay', difficulty: 'medium', content: essayContent, answerKey: null, rubric: defaultRubricFor('essay'), points: 9, status: 'published', createdBy: admin.userId });
    await assessments.addQuestions({ assessmentId: pub.assessmentId, sectionId: wSec.result, items: [{ questionId: e.questionId, type: 'essay', points: 9 }] });
    await assessments.publish({ assessmentId: pub.assessmentId, publishedAt: new Date() });
    const pItems = await assessments.listPublishedItems(pub.assessmentId);
    const ps = await mkUser('student'); const pst = await attempts.start({ assessmentId: pub.assessmentId, studentId: ps.userId, startedAt: new Date('2026-12-01T09:00:00Z'), deadlineAt: null, shuffleSeed: 1, maxAttempts: 5 });
    await answer(pst.attempt.attemptId, pItems[0].assessmentQuestionId, 'public essay');
    await attempts.finalize(pst.attempt.attemptId, submit(), gradeAttempt);
    assert.ok(!(await grading.listQueue({ scope: { role: 'teacher', userId: teacher.userId }, status: 'pending', page: 1, pageSize: 100 })).rows.some((r) => r.cls === null));
    const adm = await grading.listQueue({ scope: { role: 'admin', userId: admin.userId }, status: 'pending', assessmentId: pub.assessmentId, page: 1, pageSize: 10 });
    assert.equal(adm.rows.length, 1); assert.equal(adm.rows[0].cls, null);
  });

  // =========================================================================================
  // M9c: tệp bài nộp Speaking và tệp nhận xét (đồng thời + ràng buộc DB trên MySQL thật)
  // =========================================================================================
  const filesRepo = createFileRepository(pool);
  const speakingId = await qb.findSkillIdByCode('speaking');
  const open = (l) => (l.status !== 'in_progress' ? 'closed' : null);

  // Đề đã publish: 1 section Speaking với 2 câu file_submission (Part 1 và Part 2). aq = [part1, part2].
  async function speakingAssessment() {
    const a = await assessments.create({ classId: cls.classId, title: 'S', type: 'mock_test', maxAttempts: 30, releasePolicy: 'after_grading', createdBy: admin.userId });
    const sec = await assessments.createSection({ assessmentId: a.assessmentId, skillId: speakingId, title: 'Speaking' });
    const qs = [];
    for (let i = 0; i < 2; i += 1) qs.push(await qb.createQuestion({ skillId: speakingId, type: 'file_submission', difficulty: 'medium', content: { prompt: `Part ${i + 1}`, responseType: 'file', maxFiles: 2, allowedExtensions: ['mp3', 'wav'] }, answerKey: null, rubric: defaultRubricFor('file_submission'), points: 9, status: 'published', createdBy: admin.userId }));
    await assessments.addQuestions({ assessmentId: a.assessmentId, sectionId: sec.result, items: qs.map((q) => ({ questionId: q.questionId, type: 'file_submission', points: 9 })) });
    assert.equal((await assessments.publish({ assessmentId: a.assessmentId, publishedAt: new Date() })).ok, true);
    const items = await assessments.listPublishedItems(a.assessmentId);
    return { assessmentId: a.assessmentId, aq: items.sort((x, y) => x.assessmentQuestionId - y.assessmentQuestionId).map((i) => i.assessmentQuestionId) };
  }
  const mkFile = (uploadedBy, purpose = 'submission') => filesRepo.create({ uploadedBy, storageKey: `k-${rnd()}${rnd()}`, originalName: 'rec.mp3', mimeType: 'audio/mpeg', extension: 'mp3', sizeBytes: 1000, sha256: crypto.randomBytes(32).toString('hex'), purpose, accessLevel: 'private' });
  const startFor = async (sp, studentId) => (await attempts.start(startArgs({ assessmentId: sp.assessmentId, maxAttempts: 30 }, studentId))).attempt;
  const fileCount = async (attemptId, aq, kind = 'submission') => Number((await pool.query(
    `SELECT COUNT(*) AS n FROM attempt_files af JOIN attempt_answers aa ON aa.answer_id = af.answer_id WHERE aa.attempt_id = ? AND aa.assessment_question_id = ? AND af.kind = ?`, [attemptId, aq, kind]))[0][0].n);

  await t.test('Gắn tệp song song (12 request, tối đa 2 tệp/câu): đúng 2 thành công, còn lại limit; DB đúng 2 dòng', async () => {
    const sp = await speakingAssessment(); const s = await mkUser('student'); const att = await startFor(sp, s.userId);
    const files = await Promise.all(Array.from({ length: 12 }, () => mkFile(s.userId)));
    const out = await Promise.all(files.map((f) => attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: f.fileId, maxFiles: 2, savedAt: new Date(), guard: open })));
    assert.equal(out.filter((o) => o.ok).length, 2, 'đúng 2 tệp được gắn');
    assert.ok(out.filter((o) => !o.ok).every((o) => o.reason === 'limit'));
    assert.equal(await fileCount(att.attemptId, sp.aq[0]), 2);
    const [[ans]] = await pool.query('SELECT COUNT(*) AS n FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [att.attemptId, sp.aq[0]]);
    assert.equal(Number(ans.n), 1, 'chỉ một dòng câu trả lời dù nhiều request tạo song song');
    // Gắn lại đúng tệp đã gắn là idempotent kể cả khi đã đủ số lượng
    const attached = out.find((o) => o.ok).files[0].fileId;
    assert.equal((await attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: attached, maxFiles: 2, savedAt: new Date(), guard: open })).ok, true);
    assert.equal(await fileCount(att.attemptId, sp.aq[0]), 2);
  });

  await t.test('Một tệp gắn vào HAI câu song song: đúng một nơi thành công; DB chặn dùng lại tệp bài nộp nhưng cho dùng chung tệp nhận xét', async () => {
    const sp = await speakingAssessment(); const s = await mkUser('student'); const att = await startFor(sp, s.userId); const f = await mkFile(s.userId);
    const [a, b] = await Promise.all([0, 1].map((i) => attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[i], fileId: f.fileId, maxFiles: 2, savedAt: new Date(), guard: open })));
    assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
    assert.equal([a, b].find((x) => !x.ok).reason, 'file_in_use');
    // Ràng buộc DB (chốt chặn cuối): chèn thẳng cùng một tệp bài nộp vào câu thứ hai
    const [[row2]] = await pool.query('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [att.attemptId, sp.aq[[a, b].indexOf([a, b].find((x) => !x.ok))]]);
    await assert.rejects(pool.execute("INSERT INTO attempt_files (answer_id, file_id, kind) VALUES (?, ?, 'submission')", [row2.answer_id, f.fileId]), (e) => e.code === 'ER_DUP_ENTRY' && /uq_attempt_file_submission_once/.test(e.message));
    // Tệp NHẬN XÉT có thể gắn cho nhiều câu trả lời
    const fb = await mkFile(admin.userId, 'feedback');
    const [[r1]] = await pool.query('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? ORDER BY answer_id LIMIT 1', [att.attemptId]);
    await pool.execute("INSERT INTO attempt_files (answer_id, file_id, kind) VALUES (?, ?, 'feedback')", [r1.answer_id, fb.fileId]);
    await pool.execute("INSERT INTO attempt_files (answer_id, file_id, kind) VALUES (?, ?, 'feedback')", [row2.answer_id, fb.fileId]);
  });

  await t.test('Gắn tệp song song với chốt lượt (12 vòng, chèn chậm câu INSERT): câu trả lời được chấm ĐÚNG theo việc có tệp hay không, không bao giờ lọt tệp sau khi chốt', async () => {
    // Bọc pool để câu INSERT attempt_files bị trễ 40ms, tạo cửa sổ đua rộng; nếu gắn tệp không khóa lượt, chốt sẽ chen vào và chấm "bỏ trống" trong khi tệp vẫn được lưu.
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const slowPool = {
      execute: (...a) => pool.execute(...a), query: (...a) => pool.query(...a),
      async getConnection() {
        const c = await pool.getConnection();
        return new Proxy(c, { get(target, key) {
          if (key === 'execute') return async (sql, params) => { if (/INSERT INTO attempt_files/.test(sql)) await sleep(40); return target.execute(sql, params); };
          const v = target[key]; return typeof v === 'function' ? v.bind(target) : v;
        } });
      },
    };
    const slowAttempts = createAttemptRepository(slowPool);
    const sp = await speakingAssessment();
    let attachedBeforeClose = 0; let rejected = 0;
    for (let round = 0; round < 12; round += 1) {
      const s = await mkUser('student'); const att = await startFor(sp, s.userId); const f = await mkFile(s.userId);
      const attach = slowAttempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: f.fileId, maxFiles: 2, savedAt: new Date(), guard: open });
      await sleep(10); // để gắn tệp kịp khóa lượt rồi mới chốt
      const fin = attempts.finalize(att.attemptId, submit(), gradeAttempt);
      const [res, fn] = await Promise.all([attach, fin]);
      assert.equal(fn.changed, true);
      const n = await fileCount(att.attemptId, sp.aq[0]);
      const graded = (await attempts.listGradedAnswers(att.attemptId)).find((g) => g.assessmentQuestionId === sp.aq[0]);
      if (res.ok) { attachedBeforeClose += 1; assert.equal(n, 1); assert.equal(graded.gradingStatus, 'pending', `vòng ${round}: có tệp thì phải chờ giáo viên chấm`); }
      else { rejected += 1; assert.equal(n, 0, 'bị từ chối thì không để lại tệp'); }
      // Sau khi chốt: gắn thêm bị từ chối và không đổi gì
      const late = await attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: (await mkFile(s.userId)).fileId, maxFiles: 2, savedAt: new Date(), guard: open });
      assert.deepEqual([late.ok, late.reason], [false, 'closed']);
      assert.equal(await fileCount(att.attemptId, sp.aq[0]), n);
    }
    assert.equal(attachedBeforeClose + rejected, 12);
  });

  await t.test('Chốt lượt: câu file_submission có tệp => pending (chờ giáo viên), không có tệp (kể cả đã gắn rồi gỡ) => 0 điểm không chờ ai', async () => {
    const sp = await speakingAssessment(); const s = await mkUser('student'); const att = await startFor(sp, s.userId);
    const f1 = await mkFile(s.userId); const f2 = await mkFile(s.userId);
    await attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: f1.fileId, maxFiles: 2, savedAt: new Date(), guard: open });
    await attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[1], fileId: f2.fileId, maxFiles: 2, savedAt: new Date(), guard: open });
    const det = await attempts.detachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[1], fileId: f2.fileId, savedAt: new Date(), guard: open });
    assert.deepEqual(det.files, []);
    const list = await attempts.listAnswerFiles(att.attemptId);
    assert.deepEqual(list.map((x) => [x.assessmentQuestionId, x.kind, x.file.fileId]), [[sp.aq[0], 'submission', f1.fileId]]);
    const fin = await attempts.finalize(att.attemptId, submit(), gradeAttempt);
    assert.deepEqual([fin.attempt.gradingStatus, fin.attempt.totalScore, fin.attempt.maxScore], ['pending', 0, 18]);
    const rows = Object.fromEntries((await attempts.listGradedAnswers(att.attemptId)).map((g) => [g.assessmentQuestionId, g]));
    assert.deepEqual([rows[sp.aq[0]].gradingStatus, rows[sp.aq[1]].gradingStatus, rows[sp.aq[1]].finalScore], ['pending', 'not_required', 0]);
    // Đang bị tham chiếu thì fileRepo.referenceCount > 0 (không cho xóa tệp bằng chứng)
    assert.equal(await filesRepo.referenceCount(f1.fileId), 1);
    assert.equal(await filesRepo.referenceCount(f2.fileId), 0, 'tệp đã gỡ thì xóa được');
  });

  await t.test('Tệp nhận xét song song (8 request, tối đa 3): đúng 3 thành công; chỉ gắn được vào lượt đã nộp; quyền xem tệp theo lớp trên SQL', async () => {
    const sp = await speakingAssessment(); const s = await mkUser('student'); const att = await startFor(sp, s.userId);
    const sub = await mkFile(s.userId);
    await attempts.attachFile({ attemptId: att.attemptId, assessmentQuestionId: sp.aq[0], fileId: sub.fileId, maxFiles: 2, savedAt: new Date(), guard: open });
    const answerId = Number((await pool.query('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ?', [att.attemptId, sp.aq[0]]))[0][0].answer_id);
    const feedbackGuard = ({ attempt }) => (['submitted', 'auto_submitted', 'graded'].includes(attempt.status) ? null : 'attempt_not_submitted');
    const before = await grading.attachFeedbackFile({ answerId, fileId: (await mkFile(admin.userId, 'feedback')).fileId, maxFiles: 3, guard: feedbackGuard });
    assert.deepEqual(before, { ok: false, reason: 'attempt_not_submitted' }, 'lượt đang làm dở: không gắn tệp nhận xét');
    await attempts.finalize(att.attemptId, submit(), gradeAttempt);
    const fbs = await Promise.all(Array.from({ length: 8 }, () => mkFile(admin.userId, 'feedback')));
    const out = await Promise.all(fbs.map((f) => grading.attachFeedbackFile({ answerId, fileId: f.fileId, maxFiles: 3, guard: feedbackGuard })));
    assert.equal(out.filter((o) => o.ok).length, 3); assert.ok(out.filter((o) => !o.ok).every((o) => o.reason === 'limit'));
    assert.equal(await fileCount(att.attemptId, sp.aq[0], 'feedback'), 3);
    const ctx = await grading.findAnswerContext(answerId);
    assert.deepEqual([ctx.files.map((f) => f.fileId), ctx.feedbackFiles.length], [[sub.fileId], 3]);
    // Quyền xem tệp theo lớp (SQL): chỉ giáo viên được phân công lớp của đề
    const teacher = await mkUser('teacher'); const other = await mkUser('teacher');
    await classes.addTeacher(cls.classId, teacher.userId, admin.userId);
    assert.equal(await grading.teacherCanViewAttemptFile(teacher.userId, sub.fileId), true);
    assert.equal(await grading.teacherCanViewAttemptFile(other.userId, sub.fileId), false);
    assert.equal(await grading.teacherCanViewAttemptFile(teacher.userId, (await mkFile(s.userId)).fileId), false, 'tệp chưa gắn vào bài nộp nào');
    // Ngữ cảnh tệp nhận xét của học viên: chỉ chính học viên đó
    const fbId = out.find((o) => o.ok) && (await pool.query("SELECT file_id FROM attempt_files WHERE answer_id = ? AND kind = 'feedback' LIMIT 1", [answerId]))[0][0].file_id;
    assert.equal((await attempts.feedbackFileContexts(s.userId, Number(fbId))).length, 1);
    assert.equal((await attempts.feedbackFileContexts(teacher.userId, Number(fbId))).length, 0);
    await grading.detachFeedbackFile({ answerId, fileId: Number(fbId) });
    assert.equal(await fileCount(att.attemptId, sp.aq[0], 'feedback'), 2);
  });

  await t.test('Quét: listExpiredIds chỉ trả lượt in_progress có deadline < mốc cắt; lượt không deadline bị bỏ qua', async () => {
    const a = await publishedAssessment(); const s1 = await mkUser('student'); const s2 = await mkUser('student'); const s3 = await mkUser('student');
    const e = await attempts.start(startArgs(a, s1.userId, { deadlineAt: new Date('2026-12-01T09:30:00Z') }));
    const future = await attempts.start(startArgs(a, s2.userId, { deadlineAt: new Date('2026-12-01T12:00:00Z') }));
    const untimed = await attempts.start(startArgs(a, s3.userId, { deadlineAt: null }));
    // Các test trước có để lại lượt dở quá hạn khác, nên kiểm tra theo "có/không có" thay vì so khớp nguyên danh sách.
    const ids = await attempts.listExpiredIds(new Date('2026-12-01T10:00:00Z'), 1000);
    assert.ok(ids.includes(e.attempt.attemptId), 'lượt quá hạn phải có');
    assert.ok(!ids.includes(future.attempt.attemptId), 'lượt còn hạn không được có');
    assert.ok(!ids.includes(untimed.attempt.attemptId), 'lượt không deadline không được có');
    // Đã chốt thì không còn được liệt kê
    await attempts.finalize(e.attempt.attemptId, () => ({ status: 'auto_submitted', submittedAt: new Date('2026-12-01T09:30:00Z') }));
    assert.ok(!(await attempts.listExpiredIds(new Date('2026-12-01T10:00:00Z'), 1000)).includes(e.attempt.attemptId));
    // limit được tôn trọng
    assert.ok((await attempts.listExpiredIds(new Date('2026-12-01T10:00:00Z'), 1)).length <= 1);
  });

  await t.test('Quyền nghe audio: tìm theo audioFileId trong SNAPSHOT của đề mà học viên có lượt', async () => {
    const a = await publishedAssessment(); const s = await mkUser('student'); const other = await mkUser('student');
    await pool.execute("UPDATE assessment_questions SET group_snapshot_json = JSON_OBJECT('groupId', 1, 'audioFileId', 4242) WHERE assessment_question_id = ?", [a.aq[0]]);
    assert.equal(await attempts.studentHasAttemptWithAudio(s.userId, 4242), false, 'chưa có lượt');
    await attempts.start(startArgs(a, s.userId));
    assert.equal(await attempts.studentHasAttemptWithAudio(s.userId, 4242), true);
    assert.equal(await attempts.studentHasAttemptWithAudio(s.userId, 4243), false);
    assert.equal(await attempts.studentHasAttemptWithAudio(other.userId, 4242), false);
  });
});
