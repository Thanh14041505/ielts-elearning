'use strict';
const { rethrowDbError } = require('../utils/dbErrors');
const { errors } = require('../utils/errors');
const { decideImport } = require('../modules/importExport/importPlan');

const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

const mapQuestion = (r) => r && ({
  questionId: Number(r.question_id), externalId: r.external_id, groupId: numOrNull(r.group_id),
  groupPosition: r.group_position, skillId: Number(r.skill_id), skillCode: r.skill_code, topicId: numOrNull(r.topic_id),
  type: r.question_type, difficulty: r.difficulty,
  // Cột JSON: mysql2 tự parse thành object; phòng trường hợp driver trả chuỗi.
  content: parseJson(r.content_json), answerKey: parseJson(r.answer_key_json), rubric: parseJson(r.rubric_json),
  explanation: r.explanation, points: Number(r.points), status: r.status,
  createdBy: numOrNull(r.created_by), createdAt: r.created_at, updatedAt: r.updated_at,
});
const mapGroup = (r) => r && ({
  groupId: Number(r.group_id), externalId: r.external_id, skillId: Number(r.skill_id), skillCode: r.skill_code, topicId: numOrNull(r.topic_id),
  title: r.title, instructions: r.instructions, passageText: r.passage_text, audioFileId: numOrNull(r.audio_file_id), status: r.status,
  questionCount: r.question_count === undefined ? undefined : Number(r.question_count),
  createdBy: numOrNull(r.created_by), createdAt: r.created_at, updatedAt: r.updated_at,
});

const Q_SELECT = 'SELECT q.*, s.code AS skill_code FROM questions q JOIN skills s ON s.skill_id = q.skill_id';
const G_SELECT = `SELECT g.*, s.code AS skill_code,
    (SELECT COUNT(*) FROM questions q WHERE q.group_id = g.group_id AND q.status <> 'archived') AS question_count
  FROM question_groups g JOIN skills s ON s.skill_id = g.skill_id`;

/**
 * Phạm vi nhìn thấy (row-level) của ngân hàng chung:
 *  - { type: 'all' }               : Admin/Manager thấy mọi thứ.
 *  - { type: 'shared', userId }    : Giáo viên thấy mục ĐÃ PUBLISH của mọi người + mục của CHÍNH MÌNH (kể cả nháp/lưu trữ).
 */
function scopeClause(alias, scope) {
  if (scope.type === 'shared') return { sql: `(${alias}.status = 'published' OR ${alias}.created_by = ?)`, params: [scope.userId] };
  return { sql: '', params: [] };
}
const escapeLike = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`; // thoát \ % _ để người dùng gõ ký tự này không thành ký tự đại diện của LIKE

function createQuestionBankRepository(pool) {
  // INSERT dùng chung cho thao tác đơn lẻ (pool) và thao tác trong transaction (connection): chỉ có MỘT bản câu SQL để không lệch nhau.
  async function insertGroup(executor, g) {
    const [r] = await executor.execute(
      `INSERT INTO question_groups (skill_id, topic_id, title, instructions, passage_text, audio_file_id, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [g.skillId, g.topicId ?? null, g.title, g.instructions ?? null, g.passageText ?? null, g.audioFileId ?? null, g.status, g.createdBy]);
    return Number(r.insertId);
  }
  async function insertQuestion(executor, q) {
    const [r] = await executor.execute(
      `INSERT INTO questions (skill_id, topic_id, group_id, group_position, question_type, difficulty, content_json, answer_key_json, rubric_json, explanation, points, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      // Câu chấm tay (essay) không có đáp án chuẩn: ghi SQL NULL (không phải JSON null) đúng như ghi chú trong schema.
      [q.skillId, q.topicId ?? null, q.groupId ?? null, q.groupPosition ?? null, q.type, q.difficulty, JSON.stringify(q.content),
        q.answerKey == null ? null : JSON.stringify(q.answerKey), q.rubric == null ? null : JSON.stringify(q.rubric),
        q.explanation ?? null, q.points, q.status, q.createdBy]);
    return Number(r.insertId);
  }

  return {
    async findSkillIdByCode(code) {
      const [rows] = await pool.execute('SELECT skill_id FROM skills WHERE code = ?', [code]);
      return rows[0] ? Number(rows[0].skill_id) : null;
    },
    async findGroupByExternalId(externalId) {
      const [rows] = await pool.execute('SELECT * FROM question_groups WHERE external_id = ?', [externalId]);
      return mapGroup(rows[0]) ?? null;
    },
    async findGroupById(groupId) {
      const [rows] = await pool.execute('SELECT * FROM question_groups WHERE group_id = ?', [groupId]);
      return mapGroup(rows[0]) ?? null;
    },
    async listQuestionsByGroup(groupId) {
      const [rows] = await pool.execute('SELECT * FROM questions WHERE group_id = ? ORDER BY group_position, question_id', [groupId]);
      return rows.map(mapQuestion);
    },

    // ----------------------------- Tham chiếu: kỹ năng, chủ đề -----------------------------
    async listSkills() {
      const [rows] = await pool.execute('SELECT skill_id, code, name, description FROM skills ORDER BY sort_order, skill_id');
      return rows.map((r) => ({ skillId: Number(r.skill_id), code: r.code, name: r.name, description: r.description }));
    },
    async listTopics() {
      const [rows] = await pool.execute("SELECT topic_id, slug, name, description FROM topics WHERE status = 'active' ORDER BY name");
      return rows.map((r) => ({ topicId: Number(r.topic_id), slug: r.slug, name: r.name, description: r.description }));
    },
    async findTopicById(topicId) {
      const [rows] = await pool.execute("SELECT topic_id, slug, name, description FROM topics WHERE topic_id = ? AND status = 'active'", [topicId]);
      return rows[0] ? { topicId: Number(rows[0].topic_id), slug: rows[0].slug, name: rows[0].name, description: rows[0].description } : null;
    },
    async createTopic({ slug, name, description }) {
      try {
        const [r] = await pool.execute('INSERT INTO topics (slug, name, description) VALUES (?, ?, ?)', [slug, name, description ?? null]);
        return { topicId: Number(r.insertId), slug, name, description: description ?? null };
      } catch (err) { return rethrowDbError(err, { duplicateMessage: 'A topic with this name or slug already exists.' }); }
    },

    // ----------------------------- Nhóm câu hỏi -----------------------------
    async createGroup(g) {
      return this.findGroupDetail(await insertGroup(pool, g));
    },
    /**
     * Tạo nhóm KÈM các câu con trong MỘT transaction (soạn một bài ghép nối/đoạn đọc trọn gói): lỗi ở câu nào thì không có gì được ghi.
     * `questions` đã được service kiểm tra và gán sẵn groupPosition.
     */
    async createGroupWithQuestions(g, questions) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const groupId = await insertGroup(conn, g);
        for (const q of questions) await insertQuestion(conn, { ...q, groupId });
        await conn.commit();
        return await this.findGroupDetail(groupId);
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
    /**
     * Thay cả bộ câu con của nhóm trong một transaction (xem questionBankService.replaceGroupQuestions).
     *  - Khóa các câu hiện có bằng FOR UPDATE rồi so với `expectedIds` (tập service đã dùng để kiểm tra): lệch = có người đổi giữa chừng => 'stale'.
     *  - Kiểm tra đề đang dùng bằng LOCK IN SHARE MODE (chạy được ở cả MySQL 8 và MariaDB): nếu một lượt xuất bản đề đang chạy song song thì
     *    ta chờ nó xong và thấy trạng thái đề MỚI, nên không lọt cửa sổ "vừa kiểm tra xong thì đề được xuất bản".
     *  - Giữ/sửa câu theo id, thêm câu mới, câu không còn trong danh sách thì lưu trữ (không xóa cứng: bảng khác có thể còn tham chiếu).
     */
    async replaceGroupQuestions({ groupId, expectedIds, items }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [cur] = await conn.execute("SELECT question_id FROM questions WHERE group_id = ? AND status <> 'archived' FOR UPDATE", [groupId]);
        const curIds = cur.map((r) => Number(r.question_id));
        if (curIds.length !== expectedIds.length || !curIds.every((id) => expectedIds.includes(id))) { await conn.rollback(); return { blocked: 'stale' }; }
        const keepIds = items.filter((i) => i.questionId).map((i) => i.questionId);
        const removedIds = curIds.filter((id) => !keepIds.includes(id));
        if (curIds.length) {
          const [uses] = await conn.execute(
            `SELECT aq.question_id, a.assessment_id, a.status FROM assessment_questions aq JOIN assessments a ON a.assessment_id = aq.assessment_id
              WHERE aq.question_id IN (${curIds.map(() => '?').join(',')}) LOCK IN SHARE MODE`, curIds);
          const nonDraft = uses.filter((u) => u.status !== 'draft');
          if (nonDraft.length) { await conn.rollback(); return { blocked: 'published', assessmentIds: [...new Set(nonDraft.map((u) => Number(u.assessment_id)))] }; }
          const draftHit = uses.filter((u) => removedIds.includes(Number(u.question_id)));
          if (draftHit.length) { await conn.rollback(); return { blocked: 'draft', assessmentIds: [...new Set(draftHit.map((u) => Number(u.assessment_id)))] }; }
        }
        for (const q of items) {
          if (q.questionId) {
            await conn.execute(
              `UPDATE questions SET topic_id = ?, group_position = ?, difficulty = ?, content_json = ?, answer_key_json = ?, rubric_json = ?, explanation = ?, points = ?, status = ?
                WHERE question_id = ? AND group_id = ?`,
              [q.topicId ?? null, q.groupPosition, q.difficulty, JSON.stringify(q.content), q.answerKey == null ? null : JSON.stringify(q.answerKey),
                q.rubric == null ? null : JSON.stringify(q.rubric), q.explanation ?? null, q.points, q.status, q.questionId, groupId]);
          } else {
            await insertQuestion(conn, { ...q, groupId });
          }
        }
        for (const id of removedIds) await conn.execute("UPDATE questions SET status = 'archived' WHERE question_id = ? AND group_id = ?", [id, groupId]);
        await conn.commit();
        return { ok: true, archivedIds: removedIds };
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
    async findGroupDetail(groupId) {
      const [rows] = await pool.execute(`${G_SELECT} WHERE g.group_id = ?`, [groupId]);
      return mapGroup(rows[0]) ?? null;
    },
    async listGroups({ scope, skillCode, topicId, status, q, page, pageSize }) {
      const where = []; const params = [];
      const sc = scopeClause('g', scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (skillCode) { where.push('s.code = ?'); params.push(skillCode); }
      if (topicId) { where.push('g.topic_id = ?'); params.push(topicId); }
      // Mặc định ẩn nhóm đã lưu trữ khỏi danh sách; muốn xem thì lọc status=archived rõ ràng.
      if (status) { where.push('g.status = ?'); params.push(status); } else where.push("g.status <> 'archived'");
      if (q) { where.push('(g.title LIKE ? OR g.external_id LIKE ?)'); params.push(escapeLike(q), escapeLike(q)); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM question_groups g JOIN skills s ON s.skill_id = g.skill_id ${clause}`, params);
      const [rows] = await pool.query(`${G_SELECT} ${clause} ORDER BY g.group_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapGroup), total: Number(total) };
    },
    // Danh sách trắng cột được cập nhật; skill_id cố ý không có (đổi kỹ năng làm sai các câu hỏi bên trong).
    async updateGroup(groupId, fields) {
      const COLUMNS = { title: 'title', instructions: 'instructions', passageText: 'passage_text', topicId: 'topic_id', audioFileId: 'audio_file_id', status: 'status' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
      if (sets.length) await pool.execute(`UPDATE question_groups SET ${sets.join(', ')} WHERE group_id = ?`, [...params, groupId]);
      return this.findGroupDetail(groupId);
    },

    // ----------------------------- Câu hỏi -----------------------------
    async createQuestion(q) {
      return this.findQuestionDetail(await insertQuestion(pool, q));
    },
    async findQuestionDetail(questionId) {
      const [rows] = await pool.execute(`${Q_SELECT} WHERE q.question_id = ?`, [questionId]);
      return mapQuestion(rows[0]) ?? null;
    },
    async listQuestions({ scope, skillCode, type, difficulty, topicId, groupId, status, q, mineUserId, page, pageSize }) {
      const where = []; const params = [];
      const sc = scopeClause('q', scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (skillCode) { where.push('s.code = ?'); params.push(skillCode); }
      if (type) { where.push('q.question_type = ?'); params.push(type); }
      if (difficulty) { where.push('q.difficulty = ?'); params.push(difficulty); }
      if (topicId) { where.push('q.topic_id = ?'); params.push(topicId); }
      if (groupId) { where.push('q.group_id = ?'); params.push(groupId); }
      if (mineUserId) { where.push('q.created_by = ?'); params.push(mineUserId); }
      if (status) { where.push('q.status = ?'); params.push(status); } else where.push("q.status <> 'archived'");
      // Tìm trong đề bài. JSON_UNQUOTE trả chuỗi so sánh phân biệt hoa/thường, nên ép collation không phân biệt hoa/thường và dấu.
      if (q) { where.push("CONVERT(JSON_UNQUOTE(JSON_EXTRACT(q.content_json, '$.prompt')) USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ?"); params.push(escapeLike(q)); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const from = 'FROM questions q JOIN skills s ON s.skill_id = q.skill_id';
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from} ${clause}`, params);
      const [rows] = await pool.query(`${Q_SELECT} ${clause} ORDER BY q.question_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapQuestion), total: Number(total) };
    },
    // Tất cả câu (trừ đã lưu trữ) của một nhóm theo thứ tự, để hiển thị chi tiết nhóm.
    async listGroupQuestions(groupId) {
      const [rows] = await pool.execute(`${Q_SELECT} WHERE q.group_id = ? AND q.status <> 'archived' ORDER BY q.group_position, q.question_id`, [groupId]);
      return rows.map(mapQuestion);
    },
    // skill_id và question_type cố ý không có trong danh sách: không đổi được sau khi tạo.
    async updateQuestion(questionId, fields) {
      const COLUMNS = { topicId: 'topic_id', groupId: 'group_id', groupPosition: 'group_position', difficulty: 'difficulty', explanation: 'explanation', points: 'points', status: 'status' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) {
        if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
        else if (k === 'content') { sets.push('content_json = ?'); params.push(JSON.stringify(v)); }
        else if (k === 'answerKey') { sets.push('answer_key_json = ?'); params.push(v == null ? null : JSON.stringify(v)); }
      }
      if (sets.length) await pool.execute(`UPDATE questions SET ${sets.join(', ')} WHERE question_id = ?`, [...params, questionId]);
      return this.findQuestionDetail(questionId);
    },
    async nextGroupPosition(groupId) {
      const [[row]] = await pool.execute("SELECT COALESCE(MAX(group_position), 0) + 1 AS next FROM questions WHERE group_id = ? AND status <> 'archived'", [groupId]);
      return Number(row.next);
    },
    // Vị trí này đã có câu khác (chưa lưu trữ) trong nhóm chưa? excludeQuestionId dùng khi sửa chính câu đó.
    async positionTaken(groupId, position, excludeQuestionId = 0) {
      const [rows] = await pool.execute(
        "SELECT 1 FROM questions WHERE group_id = ? AND group_position = ? AND status <> 'archived' AND question_id <> ? LIMIT 1", [groupId, position, excludeQuestionId]);
      return rows.length > 0;
    },

    // ----------------------------- Dùng cho đề thi -----------------------------
    // Nhiều câu theo id (kèm mã kỹ năng). Câu không tồn tại đơn giản không có trong kết quả.
    async findQuestionsByIds(ids) {
      if (!ids.length) return [];
      const [rows] = await pool.query(`${Q_SELECT} WHERE q.question_id IN (?)`, [ids]);
      return rows.map(mapQuestion);
    },
    // Ứng viên khi TẠO ĐỀ TỰ ĐỘNG theo câu: chỉ câu ĐÃ PUBLISH, bỏ các câu đã có trong đề.
    async listCandidateQuestions({ skillCode, topicId, difficulty, type, groupId, excludeIds }) {
      const where = ["q.status = 'published'", 's.code = ?']; const params = [skillCode];
      if (topicId) { where.push('q.topic_id = ?'); params.push(topicId); }
      if (difficulty) { where.push('q.difficulty = ?'); params.push(difficulty); }
      if (type) { where.push('q.question_type = ?'); params.push(type); }
      if (groupId) { where.push('q.group_id = ?'); params.push(groupId); }
      if (excludeIds.length) { where.push('q.question_id NOT IN (?)'); params.push(excludeIds); }
      const [rows] = await pool.query(
        `SELECT q.question_id, q.group_id, q.group_position FROM questions q JOIN skills s ON s.skill_id = q.skill_id WHERE ${where.join(' AND ')} ORDER BY q.question_id`, params);
      return rows.map((r) => ({ questionId: Number(r.question_id), groupId: numOrNull(r.group_id), groupPosition: r.group_position }));
    },
    // Ứng viên khi tạo đề theo NHÓM (đoạn đọc/bài nghe): nhóm đã publish có ít nhất một câu đã publish chưa nằm trong đề.
    async listCandidateGroups({ skillCode, topicId, excludeIds }) {
      const where = ["g.status = 'published'", "q.status = 'published'", 's.code = ?']; const params = [skillCode];
      if (topicId) { where.push('g.topic_id = ?'); params.push(topicId); }
      if (excludeIds.length) { where.push('q.question_id NOT IN (?)'); params.push(excludeIds); }
      const [rows] = await pool.query(
        `SELECT q.group_id, q.question_id FROM questions q JOIN question_groups g ON g.group_id = q.group_id JOIN skills s ON s.skill_id = g.skill_id
          WHERE ${where.join(' AND ')} ORDER BY q.group_id, q.group_position, q.question_id`, params);
      const byGroup = new Map();
      for (const r of rows) { const k = Number(r.group_id); if (!byGroup.has(k)) byGroup.set(k, []); byGroup.get(k).push(Number(r.question_id)); }
      return [...byGroup.entries()].map(([groupId, questionIds]) => ({ groupId, questionIds }));
    },

    /**
     * Lưu một nhóm cùng toàn bộ câu hỏi trong MỘT transaction, upsert theo external_id:
     * chạy lại không tạo trùng, lỗi giữa chừng thì rollback hết (không để lại nhóm thiếu câu).
     * audioFileId=null nghĩa là "không đổi" khi nhóm đã tồn tại (không xóa audio đã gắn).
     */
    /**
     * Import theo lô từ Excel (M12): TOÀN BỘ tệp trong MỘT transaction ("hoặc tất cả hoặc không gì cả").
     *
     * Trình tự (quan trọng cho đồng thời):
     *  1. Khóa (FOR UPDATE) mọi nhóm và câu có mã liên quan, theo thứ tự mã đã SẮP XẾP, để hai lần import chồng chéo không khóa chéo nhau (deadlock).
     *     Khóa cả khoảng trống của mã chưa tồn tại: hai lần import cùng mã mới sẽ nối đuôi nhau, lần sau thấy bản của lần trước và chuyển sang CẬP NHẬT.
     *  2. Quy tắc quyết định (decideImport, hàm thuần) chạy trên hiện trạng ĐÃ KHÓA. Có lỗi hoặc dryRun => ROLLBACK, không ghi gì.
     *  3. Ghi nhóm rồi câu, COMMIT.
     * Lưu ý REPEATABLE READ: câu lệnh đầu tiên của transaction là đọc có khóa, và mọi lần đọc sau đều là đọc có khóa hoặc dữ liệu tham chiếu (kỹ năng).
     * Trả { errors, counts } (errors rỗng nghĩa là hợp lệ; dryRun thì counts là số sẽ tạo/cập nhật).
     */
    async importQuestionBatch({ actor, status, groups, questions, dryRun }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const gKeys = [...new Set([...groups.map((g) => g.externalId), ...questions.map((q) => q.groupExternalId).filter(Boolean)])].sort();
        const qKeys = [...new Set(questions.map((q) => q.externalId))].sort();

        const existingGroups = new Map();
        if (gKeys.length) {
          const [rows] = await conn.query(
            // Mã kỹ năng lấy bằng truy vấn con (không JOIN) để `FOR UPDATE` chỉ khóa các dòng nhóm; `FOR UPDATE OF g` là cú pháp riêng của MySQL 8, MariaDB báo lỗi.
            `SELECT g.group_id, g.external_id, g.created_by, g.status, (SELECT s.code FROM skills s WHERE s.skill_id = g.skill_id) AS skill_code FROM question_groups g
              WHERE g.external_id IN (?) ORDER BY g.external_id FOR UPDATE`, [gKeys]);
          for (const r of rows) existingGroups.set(r.external_id, { groupId: Number(r.group_id), createdBy: Number(r.created_by), status: r.status, skillCode: r.skill_code });
        }
        const existingQuestions = new Map();
        if (qKeys.length) {
          const [rows] = await conn.query(
            `SELECT q.question_id, q.external_id, q.created_by, q.group_id, q.group_position, q.question_type, (SELECT s.code FROM skills s WHERE s.skill_id = q.skill_id) AS skill_code FROM questions q
              WHERE q.external_id IN (?) ORDER BY q.external_id FOR UPDATE`, [qKeys]);
          for (const r of rows) existingQuestions.set(r.external_id, { questionId: Number(r.question_id), createdBy: Number(r.created_by), groupId: r.group_id === null ? null : Number(r.group_id), groupPosition: r.group_position, skillCode: r.skill_code, type: r.question_type });
        }
        const maxPositions = new Map();
        const groupIds = [...existingGroups.values()].map((g) => g.groupId);
        if (groupIds.length) {
          // Vị trí lớn nhất của câu chưa lưu trữ trong từng nhóm (khớp nextGroupPosition). Khóa các dòng đọc để không ai chen câu vào giữa chừng.
          const [rows] = await conn.query("SELECT group_id, MAX(group_position) AS m FROM questions WHERE group_id IN (?) AND status <> 'archived' GROUP BY group_id FOR UPDATE", [groupIds]);
          for (const r of rows) maxPositions.set(Number(r.group_id), Number(r.m));
        }

        const plan = decideImport({ actor, status, groups, questions, existingGroups, existingQuestions, maxPositions });
        if (plan.errors.length || dryRun) { await conn.rollback(); return { errors: plan.errors, counts: plan.counts }; }

        const [skills] = await conn.query('SELECT skill_id, code FROM skills');
        const skillId = new Map(skills.map((s) => [s.code, Number(s.skill_id)]));
        const groupId = new Map([...existingGroups].map(([k, v]) => [k, v.groupId]));
        for (const op of plan.groupOps) {
          if (op.kind === 'insert') {
            const [r] = await conn.execute(
              'INSERT INTO question_groups (external_id, skill_id, topic_id, title, passage_text, instructions, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
              [op.externalId, skillId.get(op.skillCode), op.topicId, op.title, op.passageText, op.instructions, op.status, actor.userId]);
            groupId.set(op.externalId, Number(r.insertId));
          } else {
            await conn.execute('UPDATE question_groups SET topic_id = ?, title = ?, passage_text = ?, instructions = ? WHERE group_id = ?', [op.topicId, op.title, op.passageText, op.instructions, op.groupId]);
          }
        }
        for (const op of plan.questionOps) {
          const gid = op.groupKey ? groupId.get(op.groupKey) : null;
          const json = [JSON.stringify(op.content), JSON.stringify(op.answerKey)];
          if (op.kind === 'insert') {
            await conn.execute(
              `INSERT INTO questions (external_id, skill_id, topic_id, group_id, group_position, question_type, difficulty, content_json, answer_key_json, explanation, points, status, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [op.externalId, skillId.get(op.skillCode), op.topicId, gid, op.groupPosition, op.type, op.difficulty, ...json, op.explanation, op.points, op.status, actor.userId]);
          } else {
            await conn.execute(
              'UPDATE questions SET topic_id = ?, group_id = ?, group_position = ?, difficulty = ?, content_json = ?, answer_key_json = ?, explanation = ?, points = ? WHERE question_id = ?',
              [op.topicId, gid, op.groupPosition, op.difficulty, ...json, op.explanation, op.points, op.questionId]);
          }
        }
        await conn.commit();
        return { errors: [], counts: plan.counts };
      } catch (err) {
        await conn.rollback().catch(() => {});
        // Hai lần import chồng chéo cùng mã mới: một bên có thể bị deadlock/trùng khóa. Không phải lỗi của người dùng: báo thử lại.
        if (err?.errno === 1213 || err?.code === 'ER_LOCK_DEADLOCK' || err?.code === 'ER_DUP_ENTRY') {
          throw errors.conflict('Another import is changing the same items right now. Please retry.', 'IMPORT_CONFLICT');
        }
        return rethrowDbError(err);
      } finally { conn.release(); }
    },

    /**
     * Danh sách câu để XUẤT Excel: kèm mã chủ đề và thông tin nhóm. Nhóm gần nhau, theo thứ tự trong nhóm. Lấy tối đa `limit` + 1 dòng
     * (dòng thừa cho biết còn nữa) để người gọi từ chối khi quá lớn. Cùng phạm vi nhìn thấy như listQuestions.
     */
    async exportQuestions({ scope, skillCode, type, difficulty, topicId, groupId, status, mineUserId, limit }) {
      const where = []; const params = [];
      const sc = scopeClause('q', scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (skillCode) { where.push('s.code = ?'); params.push(skillCode); }
      if (type) { where.push('q.question_type = ?'); params.push(type); }
      if (difficulty) { where.push('q.difficulty = ?'); params.push(difficulty); }
      if (topicId) { where.push('q.topic_id = ?'); params.push(topicId); }
      if (groupId) { where.push('q.group_id = ?'); params.push(groupId); }
      if (mineUserId) { where.push('q.created_by = ?'); params.push(mineUserId); }
      if (status) { where.push('q.status = ?'); params.push(status); } else where.push("q.status <> 'archived'");
      const [rows] = await pool.query(
        `SELECT q.*, s.code AS skill_code, t.slug AS topic_slug, g.external_id AS g_external_id, g.title AS g_title, g.instructions AS g_instructions,
                g.passage_text AS g_passage, gt.slug AS g_topic_slug
           FROM questions q JOIN skills s ON s.skill_id = q.skill_id
           LEFT JOIN topics t ON t.topic_id = q.topic_id
           LEFT JOIN question_groups g ON g.group_id = q.group_id
           LEFT JOIN topics gt ON gt.topic_id = g.topic_id
          WHERE ${where.join(' AND ')}
          ORDER BY (q.group_id IS NULL), q.group_id, q.group_position, q.question_id LIMIT ?`, [...params, limit + 1]);
      return rows.map((r) => ({
        ...mapQuestion(r), topicSlug: r.topic_slug,
        group: r.group_id === null ? null : { externalId: r.g_external_id, title: r.g_title, instructions: r.g_instructions, passageText: r.g_passage, topicSlug: r.g_topic_slug, skillCode: r.skill_code },
      }));
    },

    async saveGroupWithQuestions(g) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [existing] = await conn.execute('SELECT group_id, audio_file_id FROM question_groups WHERE external_id = ? FOR UPDATE', [g.externalId]);
        let groupId;
        if (existing[0]) {
          groupId = Number(existing[0].group_id);
          await conn.execute(
            `UPDATE question_groups SET skill_id = ?, title = ?, instructions = ?, passage_text = ?, audio_file_id = COALESCE(?, audio_file_id), status = ? WHERE group_id = ?`,
            [g.skillId, g.title, g.instructions, g.passageText, g.audioFileId ?? null, g.status, groupId]);
        } else {
          const [r] = await conn.execute(
            `INSERT INTO question_groups (external_id, skill_id, title, instructions, passage_text, audio_file_id, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [g.externalId, g.skillId, g.title, g.instructions, g.passageText, g.audioFileId ?? null, g.status, g.createdBy]);
          groupId = Number(r.insertId);
        }
        let created = 0; let updated = 0;
        for (const q of g.questions) {
          const [found] = await conn.execute('SELECT question_id FROM questions WHERE external_id = ? FOR UPDATE', [q.externalId]);
          const params = [g.skillId, groupId, q.groupPosition, q.type, q.difficulty, JSON.stringify(q.content), JSON.stringify(q.answerKey), q.explanation, g.status];
          if (found[0]) {
            await conn.execute(
              `UPDATE questions SET skill_id = ?, group_id = ?, group_position = ?, question_type = ?, difficulty = ?, content_json = ?, answer_key_json = ?, explanation = ?, status = ? WHERE question_id = ?`,
              [...params, found[0].question_id]);
            updated += 1;
          } else {
            await conn.execute(
              `INSERT INTO questions (skill_id, group_id, group_position, question_type, difficulty, content_json, answer_key_json, explanation, status, external_id, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [...params, q.externalId, g.createdBy]);
            created += 1;
          }
        }
        await conn.commit();
        return { groupId, questionsCreated: created, questionsUpdated: updated };
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
  };
}

module.exports = { createQuestionBankRepository };
