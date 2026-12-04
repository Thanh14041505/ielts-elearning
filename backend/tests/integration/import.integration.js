'use strict';
/**
 * Test ĐỒNG THỜI / NGUYÊN TỬ cho import Excel (M12) trên MySQL THẬT. Bản giả lập tuần tự nên KHÔNG chứng minh được những điều này.
 *
 *  1. "Tất cả hoặc không gì cả": một lỗi DB giữa chừng (câu thứ 3) hoàn tác cả nhóm và hai câu đã chèn trước đó.
 *  2. Quyết định dựa trên dữ liệu ĐÃ KHÓA (quy tắc REPEATABLE READ): nếu người khác đang đổi chủ sở hữu câu (chưa commit), import phải CHỜ,
 *     rồi thấy chủ mới và TỪ CHỐI cập nhật (nếu đọc ảnh chụp cũ nó sẽ ghi đè lên câu của người khác).
 *  3. Hai lần import song song cùng bộ mã MỚI: kết quả cuối vẫn mỗi mã đúng MỘT bản ghi, tổng số "tạo mới" báo cáo = số dòng thật.
 *  4. Hai lần import song song cùng thêm câu vào MỘT nhóm có sẵn: vị trí trong nhóm không trùng và liền mạch.
 *
 * Kỹ thuật "giữ khóa": một kết nối riêng chạy UPDATE nhưng chưa commit (giữ khóa dòng); xem lệnh import có thật sự bị chặn chờ không.
 */
require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const enabled = process.env.RUN_DB_TESTS === '1';
const { loadConfig } = require('../../src/config/env');
const { createPool } = require('../../src/config/db');
const { createUserRepository } = require('../../src/repositories/userRepository');
const { createQuestionBankRepository } = require('../../src/repositories/questionBankRepository');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PENDING = Symbol('pending');
const settledWithin = (p, ms) => Promise.race([p, sleep(ms).then(() => PENDING)]);

test('Import Excel: nguyên tử, khóa đúng, song song an toàn (MySQL)', { skip: !enabled && 'đặt RUN_DB_TESTS=1 để chạy' }, async (t) => {
  const config = loadConfig();
  const pool = createPool(config.db);
  t.after(() => pool.end());
  const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
  const c0 = await pool.getConnection();
  await c0.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t: name } of tables) if (!['roles', 'skills', 'topics', 'system_settings'].includes(name)) await c0.query(`TRUNCATE TABLE \`${name}\``);
  await c0.query('SET FOREIGN_KEY_CHECKS = 1'); c0.release();

  const rnd = () => crypto.randomBytes(3).toString('hex');
  const users = createUserRepository(pool); const qb = createQuestionBankRepository(pool);
  const mkUser = (role) => users.createWithRole({ email: `im.${rnd()}@it.test`, passwordHash: 'x'.repeat(60), fullName: 'U', roleCode: role });
  const teacherA = await mkUser('teacher'); const teacherB = await mkUser('teacher');
  const A = { userId: teacherA.userId, isAdmin: false };

  const group = (ext) => ({ ref: { sheet: 'Groups', row: 2 }, externalId: ext, skillCode: 'reading', title: `Group ${ext}`, instructions: null, passageText: 'p', topicId: null });
  const question = (ext, row, extra = {}) => ({
    ref: { sheet: 'Questions', row }, externalId: ext, skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', topicId: null, groupExternalId: null,
    content: { prompt: `Prompt ${ext}`, responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] },
    answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' }, explanation: null, points: 1, ...extra,
  });
  const run = (actor, groups, questions, extra = {}) => qb.importQuestionBatch({ actor, status: 'published', groups, questions, dryRun: false, ...extra });
  const count = async (sql, params) => Number((await pool.query(sql, params))[0][0].n);
  const countQ = (prefix) => count("SELECT COUNT(*) AS n FROM questions WHERE external_id LIKE ?", [`${prefix}%`]);
  const countG = (prefix) => count("SELECT COUNT(*) AS n FROM question_groups WHERE external_id LIKE ?", [`${prefix}%`]);

  await t.test('lỗi DB giữa chừng hoàn tác toàn bộ: không còn nhóm và không còn câu nào của lô', async () => {
    const p = `rb${rnd()}-`;
    const qs = [question(`${p}1`, 2, { groupExternalId: `${p}G` }), question(`${p}2`, 3, { groupExternalId: `${p}G` }),
      question(`${p}3`, 4, { groupExternalId: `${p}G`, topicId: 99999999 })]; // chủ đề không tồn tại => vi phạm khóa ngoại ở câu thứ 3
    await assert.rejects(run(A, [group(`${p}G`)], qs), (e) => { assert.equal(e.status, 422); return true; });
    assert.deepEqual([await countG(p), await countQ(p)], [0, 0], 'phải hoàn tác sạch');
    // Đối chứng: bỏ câu lỗi thì lô chạy được.
    const ok = await run(A, [group(`${p}G`)], qs.slice(0, 2));
    assert.deepEqual([ok.errors, ok.counts.questionsCreated, await countG(p), await countQ(p)], [[], 2, 1, 2]);
  });

  await t.test('quyết định trên dữ liệu ĐÃ KHÓA: người khác đang đổi chủ sở hữu (chưa commit) => import chờ rồi từ chối, không ghi đè', async () => {
    const p = `lk${rnd()}-`; const ext = `${p}Q`;
    await run(A, [], [question(ext, 2)]);
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      await holder.query('UPDATE questions SET created_by = ? WHERE external_id = ?', [teacherB.userId, ext]); // giữ khóa, chưa commit
      const pending = run(A, [], [question(ext, 2, { content: { prompt: 'OVERWRITE', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] } })]);
      assert.equal(await settledWithin(pending, 500), PENDING, 'import phải bị chặn chờ khóa');
      await holder.query('COMMIT');
      const res = await pending;
      assert.equal(res.errors.length, 1, 'sau khi chờ, thấy chủ mới và từ chối');
      assert.match(res.errors[0].message, /belongs to another user/);
    } finally { holder.release(); }
    const row = (await pool.query("SELECT JSON_UNQUOTE(JSON_EXTRACT(content_json, '$.prompt')) AS prompt, created_by FROM questions WHERE external_id = ?", [ext]))[0][0];
    assert.deepEqual([row.prompt, Number(row.created_by)], [`Prompt ${ext}`, teacherB.userId], 'nội dung của người khác không bị ghi đè');
  });

  await t.test('hai lần import SONG SONG cùng bộ mã mới: mỗi mã đúng một bản ghi; tổng "tạo mới" = số dòng thật; chỉ có thể xung đột có thông báo thử lại', async () => {
    for (let round = 0; round < 4; round += 1) {
      const p = `pp${round}${rnd()}-`; const N = 25;
      const mk = () => run(A, [group(`${p}G`)], Array.from({ length: N }, (_, i) => question(`${p}${i}`, i + 2, { groupExternalId: `${p}G` })));
      const results = await Promise.allSettled([mk(), mk()]);
      let created = 0;
      for (const r of results) {
        if (r.status === 'fulfilled') { assert.deepEqual(r.value.errors, []); created += r.value.counts.questionsCreated; } else assert.equal(r.reason.code, 'IMPORT_CONFLICT', `vòng ${round}: lỗi lạ ${r.reason?.message}`);
      }
      assert.equal(await countQ(p), N, `vòng ${round}: đúng ${N} bản ghi (không trùng, không thiếu)`);
      assert.equal(await countG(p), 1, `vòng ${round}: đúng một nhóm`);
      assert.equal(created, N, `vòng ${round}: số "tạo mới" báo cáo khớp số bản ghi thật`);
      assert.ok(results.some((r) => r.status === 'fulfilled'), 'ít nhất một lần phải thành công');
    }
  });

  await t.test('hai lần import song song thêm câu MỚI vào cùng một nhóm có sẵn: vị trí không trùng và liền mạch 1..N', async () => {
    const p = `ps${rnd()}-`;
    await run(A, [group(`${p}G`)], [question(`${p}a`, 2, { groupExternalId: `${p}G` }), question(`${p}b`, 3, { groupExternalId: `${p}G` })]);
    const batch = (tag) => run(A, [], Array.from({ length: 5 }, (_, i) => question(`${p}${tag}${i}`, i + 2, { groupExternalId: `${p}G` })));
    const results = await Promise.allSettled([batch('x'), batch('y')]);
    for (const r of results) if (r.status === 'rejected') assert.equal(r.reason.code, 'IMPORT_CONFLICT');
    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    assert.ok(okCount >= 1);
    const pos = (await pool.query('SELECT group_position AS pos FROM questions WHERE external_id LIKE ? ORDER BY group_position', [`${p}%`]))[0].map((r) => Number(r.pos));
    assert.equal(pos.length, 2 + 5 * okCount);
    assert.deepEqual(pos, Array.from({ length: pos.length }, (_, i) => i + 1), 'vị trí liền mạch, không trùng');
  });

  // Hai khóa bảo vệ hai kẻ ghi KHÁC nhau, nên mỗi khóa cần một test xác định riêng (với riêng import song song thì một khóa là đủ, che mất khóa kia):
  //  - khóa DÒNG NHÓM bảo vệ trước một lần import khác đã khóa nhóm đó nhưng chưa kịp chèn câu;
  //  - khóa khi ĐỌC VỊ TRÍ LỚN NHẤT bảo vệ trước người ghi KHÔNG qua khóa nhóm (vd tạo câu thủ công qua API) đang chèn câu vào nhóm.
  await t.test('khóa dòng nhóm: import vào nhóm đang bị một giao dịch khác khóa phải CHỜ', async () => {
    const p = `gl${rnd()}-`;
    await run(A, [group(`${p}G`)], [question(`${p}a`, 2, { groupExternalId: `${p}G` })]);
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT group_id FROM question_groups WHERE external_id = ? FOR UPDATE', [`${p}G`]); // như một import khác đã khóa nhóm
      const pending = run(A, [], [question(`${p}b`, 2, { groupExternalId: `${p}G` })]);
      assert.equal(await settledWithin(pending, 500), PENDING, 'phải chờ khóa nhóm');
      await holder.query('COMMIT');
      assert.deepEqual((await pending).errors, []);
    } finally { holder.release(); }
    assert.equal(await countQ(p), 2);
  });

  await t.test('khóa khi đọc vị trí lớn nhất: người ghi khác đang chèn câu vào nhóm (chưa commit) => import chờ rồi nối tiếp SAU vị trí đó, không trùng', async () => {
    const p = `pl${rnd()}-`;
    await run(A, [group(`${p}G`)], [question(`${p}a`, 2, { groupExternalId: `${p}G` }), question(`${p}b`, 3, { groupExternalId: `${p}G` })]);
    const gid = Number((await pool.query('SELECT group_id AS g FROM question_groups WHERE external_id = ?', [`${p}G`]))[0][0].g);
    const skill = Number((await pool.query("SELECT skill_id AS s FROM skills WHERE code = 'reading'"))[0][0].s);
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      // Chèn thẳng một câu ở vị trí 3 mà KHÔNG khóa dòng nhóm (như API tạo câu thủ công).
      await holder.query(
        `INSERT INTO questions (external_id, skill_id, group_id, group_position, question_type, difficulty, content_json, answer_key_json, points, status, created_by)
         VALUES (?, ?, ?, 3, 'multiple_choice', 'easy', ?, ?, 1, 'published', ?)`,
        [`${p}manual`, skill, gid, JSON.stringify(question('x', 2).content), JSON.stringify(question('x', 2).answerKey), teacherA.userId]);
      const pending = run(A, [], [question(`${p}c`, 2, { groupExternalId: `${p}G` }), question(`${p}d`, 3, { groupExternalId: `${p}G` })]);
      assert.equal(await settledWithin(pending, 500), PENDING, 'phải chờ người đang chèn câu vào nhóm');
      await holder.query('COMMIT');
      assert.deepEqual((await pending).errors, []);
    } finally { holder.release(); }
    const pos = (await pool.query('SELECT group_position AS pos FROM questions WHERE group_id = ? ORDER BY group_position', [gid]))[0].map((r) => Number(r.pos));
    assert.deepEqual(pos, [1, 2, 3, 4, 5], 'vị trí liền mạch, không trùng với câu vừa được chèn');
  });

  await t.test('quyết định dựa trên trạng thái nhóm ĐÃ KHÓA: nhóm đang bị lưu trữ (chưa commit) => import chờ rồi TỪ CHỐI, không chèn câu vào nhóm đã lưu trữ', async () => {
    const p = `ar${rnd()}-`;
    await run(A, [group(`${p}G`)], [question(`${p}a`, 2, { groupExternalId: `${p}G` })]);
    const holder = await pool.getConnection();
    try {
      await holder.query('BEGIN');
      await holder.query("UPDATE question_groups SET status = 'archived' WHERE external_id = ?", [`${p}G`]);
      const pending = run(A, [], [question(`${p}b`, 2, { groupExternalId: `${p}G` })]);
      assert.equal(await settledWithin(pending, 500), PENDING, 'phải chờ để thấy trạng thái mới của nhóm (đọc ảnh chụp cũ sẽ thấy nhóm còn published)');
      await holder.query('COMMIT');
      const res = await pending;
      assert.equal(res.errors.length, 1);
      assert.match(res.errors[0].message, /archived/);
    } finally { holder.release(); }
    assert.equal(await countQ(p), 1, 'không có câu nào bị chèn vào nhóm đã lưu trữ');
  });

  await t.test('dryRun không ghi và không để lại khóa: ngay sau đó import thật chạy được', async () => {
    const p = `dr${rnd()}-`;
    const r = await run(A, [group(`${p}G`)], [question(`${p}1`, 2, { groupExternalId: `${p}G` })], { dryRun: true });
    assert.deepEqual([r.errors, r.counts.questionsCreated, await countQ(p), await countG(p)], [[], 1, 0, 0]);
    const real = await run(A, [group(`${p}G`)], [question(`${p}1`, 2, { groupExternalId: `${p}G` })]);
    assert.equal(real.counts.questionsCreated, 1);
  });
});
