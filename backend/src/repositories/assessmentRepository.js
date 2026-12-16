'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

const mapAssessment = (r) => r && ({
  assessmentId: Number(r.assessment_id), classId: numOrNull(r.class_id), className: r.class_name ?? null,
  title: r.title, description: r.description, type: r.assessment_type, instructions: r.instructions,
  timeLimitMinutes: r.time_limit_minutes, opensAt: r.opens_at, closesAt: r.closes_at, maxAttempts: r.max_attempts,
  releasePolicy: r.release_policy, resultsReleased: !!r.results_released, randomizeQuestions: !!r.randomize_questions,
  shuffleOptions: !!r.shuffle_options, selectionCriteria: parseJson(r.selection_criteria_json), isPublicPractice: !!r.is_public_practice,
  status: r.status, publishedAt: r.published_at, createdBy: numOrNull(r.created_by), createdAt: r.created_at, updatedAt: r.updated_at,
});
const mapSection = (r) => r && ({
  sectionId: Number(r.section_id), assessmentId: Number(r.assessment_id), skillId: Number(r.skill_id), skillCode: r.skill_code,
  title: r.title, instructions: r.instructions, position: r.position, timeLimitMinutes: r.time_limit_minutes,
});
// Mỗi dòng đề trả về CẢ bản snapshot lẫn bản "sống" của câu hỏi; service chọn: đề đã publish dùng snapshot, đề nháp dùng bản sống.
const mapItem = (r) => ({
  assessmentQuestionId: Number(r.assessment_question_id), assessmentId: Number(r.assessment_id), sectionId: Number(r.section_id),
  questionId: numOrNull(r.question_id), position: r.position, type: r.question_type, points: Number(r.points),
  snapshot: {
    content: parseJson(r.content_snapshot_json), answerKey: parseJson(r.answer_key_snapshot_json), rubric: parseJson(r.rubric_snapshot_json), explanation: r.explanation_snapshot,
    group: parseJson(r.group_snapshot_json),
  },
  live: r.live_status === null || r.live_status === undefined ? null : {
    status: r.live_status, points: r.live_points === null || r.live_points === undefined ? null : Number(r.live_points), content: parseJson(r.live_content), answerKey: parseJson(r.live_answer), explanation: r.live_explanation,
    group: r.live_group_id === null ? null : {
      groupId: Number(r.live_group_id), title: r.g_title, instructions: r.g_instructions, passageText: r.g_passage,
      audioFileId: numOrNull(r.g_audio), groupPosition: r.live_group_position,
    },
  },
});

const A_SELECT = 'SELECT a.*, cl.name AS class_name FROM assessments a LEFT JOIN classes cl ON cl.class_id = a.class_id';

/**
 * Phạm vi nhìn thấy đề (row-level):
 *  - all: Admin/Manager. teacher: đề của lớp mình dạy + đề luyện tập công khai đã publish.
 *  - student: CHỈ đề đã publish thuộc lớp mình đang ghi danh (lớp chưa lưu trữ) hoặc đề luyện tập công khai.
 */
function scopeClause(scope) {
  if (scope.type === 'teacher') {
    return { sql: `(EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = a.class_id AND ct.user_id = ?) OR (a.is_public_practice = 1 AND a.status = 'published'))`, params: [scope.userId] };
  }
  if (scope.type === 'student') {
    return {
      sql: `a.status = 'published' AND (a.is_public_practice = 1 OR (cl.status <> 'archived' AND EXISTS (
              SELECT 1 FROM class_enrollments e WHERE e.class_id = a.class_id AND e.student_id = ? AND e.status IN ('active','completed'))))`,
      params: [scope.userId],
    };
  }
  return { sql: '', params: [] };
}

function createAssessmentRepository(pool) {
  /**
   * Chạy một thay đổi CẤU TRÚC đề (thêm/xóa section, câu hỏi) trong transaction, giữ khóa chia sẻ trên dòng assessment.
   * Publish giữ khóa độc quyền cùng dòng đó, nên một thao tác sửa không thể chen vào giữa lúc publish đang tạo snapshot.
   * Trả { notDraft: true } nếu đề không còn ở trạng thái nháp.
   */
  // Vùng vị trí tạm khi hoán đổi thứ tự câu (cột position là INT UNSIGNED, vị trí thật chỉ cỡ vài chục).
  const REORDER_OFFSET = 1000000;
  // `current` (tập id hiện có) và `wanted` (danh sách FE gửi) có cùng phần tử, không trùng không? (đúng một hoán vị)
  const samePermutation = (current, wanted) => current.length === wanted.length && new Set(wanted).size === wanted.length && current.every((id) => wanted.includes(id));

  async function inDraftTx(assessmentId, fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      // `LOCK IN SHARE MODE` (không phải `FOR SHARE`): chạy được trên cả MySQL 8 lẫn MariaDB; `FOR SHARE` làm MariaDB báo lỗi cú pháp.
      const [rows] = await conn.execute('SELECT status FROM assessments WHERE assessment_id = ? LOCK IN SHARE MODE', [assessmentId]);
      if (!rows[0] || rows[0].status !== 'draft') { await conn.rollback(); return { notDraft: true }; }
      const result = await fn(conn);
      await conn.commit();
      return { result };
    } catch (err) {
      await conn.rollback();
      return rethrowDbError(err);
    } finally { conn.release(); }
  }

  // Chèn dòng đề nháp bằng `executor` (pool hoặc một connection đang trong transaction).
  async function insertAssessment(executor, a) {
    const [r] = await executor.execute(
      `INSERT INTO assessments (class_id, title, description, assessment_type, instructions, time_limit_minutes, opens_at, closes_at, max_attempts,
         release_policy, randomize_questions, shuffle_options, is_public_practice, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      [a.classId ?? null, a.title, a.description ?? null, a.type, a.instructions ?? null, a.timeLimitMinutes ?? null, a.opensAt ?? null, a.closesAt ?? null,
        a.maxAttempts, a.releasePolicy, a.randomizeQuestions ? 1 : 0, a.shuffleOptions ? 1 : 0, a.isPublicPractice ? 1 : 0, a.createdBy]);
    return Number(r.insertId);
  }

  /**
   * Chèn cả cây phần/câu hỏi (dùng chung cho "tạo đề trọn gói" và "thay cấu trúc đề nháp").
   * sections: [{ skillId, title, instructions, timeLimitMinutes, items: [{ questionId, type, points }] }]; vị trí đánh số từ 1 theo thứ tự mảng.
   */
  async function insertStructure(conn, assessmentId, sections) {
    let sectionPos = 1;
    for (const s of sections) {
      const [r] = await conn.execute(
        'INSERT INTO assessment_sections (assessment_id, skill_id, title, instructions, position, time_limit_minutes) VALUES (?, ?, ?, ?, ?, ?)',
        [assessmentId, s.skillId, s.title, s.instructions ?? null, sectionPos, s.timeLimitMinutes ?? null]);
      sectionPos += 1;
      let pos = 1;
      for (const it of s.items) {
        await conn.execute(
          'INSERT INTO assessment_questions (assessment_id, section_id, question_id, position, question_type, points) VALUES (?, ?, ?, ?, ?, ?)',
          [assessmentId, Number(r.insertId), it.questionId, pos, it.type, it.points]);
        pos += 1;
      }
    }
  }

  return {
    // ----------------------------- Đề -----------------------------
    async create(a) {
      try { return this.findById(await insertAssessment(pool, a)); } catch (err) { return rethrowDbError(err); }
    },

    /** Tạo đề NHÁP cùng toàn bộ phần/câu hỏi trong MỘT transaction: lỗi giữa chừng thì không để lại đề dở. */
    async createWithStructure(a, sections) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const id = await insertAssessment(conn, a);
        await insertStructure(conn, id, sections);
        await conn.commit();
        return await this.findById(id);
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },

    /** Thay TOÀN BỘ cấu trúc của đề nháp (xóa phần/câu cũ rồi chèn cây mới) trong một transaction. Trả { notDraft } nếu đã publish. */
    async replaceStructure(assessmentId, sections) {
      return inDraftTx(assessmentId, async (conn) => {
        await conn.execute('DELETE FROM assessment_sections WHERE assessment_id = ?', [assessmentId]);
        await insertStructure(conn, assessmentId, sections);
        return true;
      });
    },

    /**
     * Số phần / số câu / tổng điểm của nhiều đề bằng 2 truy vấn (cho danh sách đề, tránh N+1 ở client).
     * Điểm: đề nháp lấy điểm hiện tại của câu hỏi (đúng như sẽ được snapshot khi publish), đề đã publish lấy điểm đã đóng băng.
     */
    async summaries(ids) {
      const out = new Map(ids.map((id) => [id, { sectionCount: 0, questionCount: 0, totalPoints: 0 }]));
      if (!ids.length) return out;
      const [secs] = await pool.query('SELECT assessment_id, COUNT(*) AS n FROM assessment_sections WHERE assessment_id IN (?) GROUP BY assessment_id', [ids]);
      for (const r of secs) out.get(Number(r.assessment_id)).sectionCount = Number(r.n);
      const [qs] = await pool.query(
        `SELECT aq.assessment_id, COUNT(*) AS n, SUM(CASE WHEN a.status = 'draft' THEN COALESCE(q.points, aq.points) ELSE aq.points END) AS pts
           FROM assessment_questions aq
           JOIN assessments a ON a.assessment_id = aq.assessment_id
           LEFT JOIN questions q ON q.question_id = aq.question_id
          WHERE aq.assessment_id IN (?) GROUP BY aq.assessment_id`, [ids]);
      for (const r of qs) Object.assign(out.get(Number(r.assessment_id)), { questionCount: Number(r.n), totalPoints: Number(r.pts) });
      return out;
    },
    async findById(assessmentId) {
      const [rows] = await pool.execute(`${A_SELECT} WHERE a.assessment_id = ?`, [assessmentId]);
      return mapAssessment(rows[0]) ?? null;
    },
    async list({ scope, classId, status, type, q, page, pageSize }) {
      const where = []; const params = [];
      const sc = scopeClause(scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (classId) { where.push('a.class_id = ?'); params.push(classId); }
      if (type) { where.push('a.assessment_type = ?'); params.push(type); }
      if (status) { where.push('a.status = ?'); params.push(status); } else where.push("a.status <> 'archived'");
      if (q) { where.push('a.title LIKE ?'); params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM assessments a LEFT JOIN classes cl ON cl.class_id = a.class_id ${clause}`, params);
      const [rows] = await pool.query(`${A_SELECT} ${clause} ORDER BY a.assessment_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapAssessment), total: Number(total) };
    },
    // Danh sách trắng cột. class_id / is_public_practice / created_by không đổi được sau khi tạo.
    async update(assessmentId, fields) {
      const COLUMNS = { title: 'title', description: 'description', type: 'assessment_type', instructions: 'instructions', timeLimitMinutes: 'time_limit_minutes',
        opensAt: 'opens_at', closesAt: 'closes_at', maxAttempts: 'max_attempts', releasePolicy: 'release_policy', status: 'status' };
      const BOOLS = { resultsReleased: 'results_released', randomizeQuestions: 'randomize_questions', shuffleOptions: 'shuffle_options' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) {
        if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
        else if (BOOLS[k]) { sets.push(`${BOOLS[k]} = ?`); params.push(v ? 1 : 0); }
        else if (k === 'selectionCriteria') { sets.push('selection_criteria_json = ?'); params.push(v === null ? null : JSON.stringify(v)); }
      }
      if (sets.length) {
        try { await pool.execute(`UPDATE assessments SET ${sets.join(', ')} WHERE assessment_id = ?`, [...params, assessmentId]); }
        catch (err) { rethrowDbError(err); }
      }
      return this.findById(assessmentId);
    },

    // ----------------------------- Section -----------------------------
    async listSections(assessmentId) {
      const [rows] = await pool.execute(
        `SELECT s.*, k.code AS skill_code FROM assessment_sections s JOIN skills k ON k.skill_id = s.skill_id WHERE s.assessment_id = ? ORDER BY s.position, s.section_id`, [assessmentId]);
      return rows.map(mapSection);
    },
    async findSection(sectionId) {
      const [rows] = await pool.execute('SELECT s.*, k.code AS skill_code FROM assessment_sections s JOIN skills k ON k.skill_id = s.skill_id WHERE s.section_id = ?', [sectionId]);
      return mapSection(rows[0]) ?? null;
    },
    async createSection({ assessmentId, skillId, title, instructions, timeLimitMinutes }) {
      return inDraftTx(assessmentId, async (conn) => {
        const [[{ next }]] = await conn.execute('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM assessment_sections WHERE assessment_id = ?', [assessmentId]);
        const [r] = await conn.execute(
          'INSERT INTO assessment_sections (assessment_id, skill_id, title, instructions, position, time_limit_minutes) VALUES (?, ?, ?, ?, ?, ?)',
          [assessmentId, skillId, title, instructions ?? null, next, timeLimitMinutes ?? null]);
        return Number(r.insertId);
      });
    },
    async updateSection(assessmentId, sectionId, fields) {
      return inDraftTx(assessmentId, async (conn) => {
        const COLUMNS = { title: 'title', instructions: 'instructions', timeLimitMinutes: 'time_limit_minutes' };
        const sets = []; const params = [];
        for (const [k, v] of Object.entries(fields)) if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
        if (sets.length) await conn.execute(`UPDATE assessment_sections SET ${sets.join(', ')} WHERE section_id = ?`, [...params, sectionId]);
      });
    },
    // Xóa section (đề nháp): các câu thuộc section bị xóa theo (FK ON DELETE CASCADE).
    async deleteSection(assessmentId, sectionId) {
      return inDraftTx(assessmentId, async (conn) => {
        const [r] = await conn.execute('DELETE FROM assessment_sections WHERE section_id = ? AND assessment_id = ?', [sectionId, assessmentId]);
        return r.affectedRows > 0;
      });
    },

    /**
     * Sắp xếp lại thứ tự section của đề nháp. `orderedIds` phải là HOÁN VỊ ĐÚNG của tập section hiện có (đủ, không thừa, không trùng):
     * thiếu/thừa nghĩa là FE đang cầm danh sách cũ (có người vừa thêm/xóa), nên từ chối thay vì đoán. Khóa hàng bằng FOR UPDATE để
     * thêm/xóa section chạy song song không chen vào giữa lúc đọc tập id và lúc ghi vị trí. `position` của section không có UNIQUE.
     */
    async reorderSections(assessmentId, orderedIds) {
      return inDraftTx(assessmentId, async (conn) => {
        const [rows] = await conn.execute('SELECT section_id FROM assessment_sections WHERE assessment_id = ? FOR UPDATE', [assessmentId]);
        if (!samePermutation(rows.map((r) => Number(r.section_id)), orderedIds)) return 'mismatch';
        for (let i = 0; i < orderedIds.length; i += 1) {
          await conn.execute('UPDATE assessment_sections SET position = ? WHERE section_id = ? AND assessment_id = ?', [i + 1, orderedIds[i], assessmentId]);
        }
        return 'ok';
      });
    },
    /**
     * Sắp xếp lại câu trong MỘT section của đề nháp (cùng quy tắc hoán vị như trên). Bảng có UNIQUE (section_id, position) nên không thể
     * ghi thẳng vị trí mới (đổi chỗ hai câu sẽ trùng khóa giữa chừng): bước 1 dời cả section lên vùng vị trí lớn, bước 2 gán 1..n.
     */
    async reorderItems(assessmentId, sectionId, orderedIds) {
      return inDraftTx(assessmentId, async (conn) => {
        const [rows] = await conn.execute('SELECT assessment_question_id FROM assessment_questions WHERE section_id = ? AND assessment_id = ? FOR UPDATE', [sectionId, assessmentId]);
        if (!samePermutation(rows.map((r) => Number(r.assessment_question_id)), orderedIds)) return 'mismatch';
        await conn.execute('UPDATE assessment_questions SET position = position + ? WHERE section_id = ? AND assessment_id = ?', [REORDER_OFFSET, sectionId, assessmentId]);
        for (let i = 0; i < orderedIds.length; i += 1) {
          await conn.execute('UPDATE assessment_questions SET position = ? WHERE assessment_question_id = ? AND section_id = ?', [i + 1, orderedIds[i], sectionId]);
        }
        return 'ok';
      });
    },

    // ----------------------------- Câu hỏi trong đề -----------------------------
    async listItems(assessmentId) {
      const [rows] = await pool.execute(
        `SELECT aq.*, q.status AS live_status, q.points AS live_points, q.content_json AS live_content, q.answer_key_json AS live_answer, q.explanation AS live_explanation,
                q.group_id AS live_group_id, q.group_position AS live_group_position,
                g.title AS g_title, g.instructions AS g_instructions, g.passage_text AS g_passage, g.audio_file_id AS g_audio
           FROM assessment_questions aq
           LEFT JOIN questions q ON q.question_id = aq.question_id
           LEFT JOIN question_groups g ON g.group_id = q.group_id
          WHERE aq.assessment_id = ? ORDER BY aq.section_id, aq.position`, [assessmentId]);
      return rows.map(mapItem);
    },
    // Câu của đề ĐÃ PUBLISH chỉ đọc từ SNAPSHOT (không JOIN bảng questions). Dùng cho làm bài: học viên không bao giờ nhận
    // dữ liệu "sống" của câu hỏi gốc, và sửa câu gốc không làm đổi bài đang làm.
    async listPublishedItems(assessmentId) {
      const [rows] = await pool.execute('SELECT aq.* FROM assessment_questions aq WHERE aq.assessment_id = ? ORDER BY aq.section_id, aq.position', [assessmentId]);
      return rows.map(mapItem);
    },
    async findPublishedItem(assessmentId, assessmentQuestionId) {
      const [rows] = await pool.execute('SELECT aq.* FROM assessment_questions aq WHERE aq.assessment_id = ? AND aq.assessment_question_id = ?', [assessmentId, assessmentQuestionId]);
      return rows[0] ? mapItem(rows[0]) : null;
    },
    async questionIdsInAssessment(assessmentId) {
      const [rows] = await pool.execute('SELECT question_id FROM assessment_questions WHERE assessment_id = ? AND question_id IS NOT NULL', [assessmentId]);
      return rows.map((r) => Number(r.question_id));
    },
    // items: [{ questionId, type, points }]; vị trí được gán nối tiếp trong section.
    async addQuestions({ assessmentId, sectionId, items }) {
      return inDraftTx(assessmentId, async (conn) => {
        const [[{ next }]] = await conn.execute('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM assessment_questions WHERE section_id = ?', [sectionId]);
        let pos = Number(next);
        const ids = [];
        for (const it of items) {
          const [r] = await conn.execute(
            'INSERT INTO assessment_questions (assessment_id, section_id, question_id, position, question_type, points) VALUES (?, ?, ?, ?, ?, ?)',
            [assessmentId, sectionId, it.questionId, pos, it.type, it.points]);
          ids.push(Number(r.insertId)); pos += 1;
        }
        return ids;
      });
    },
    async removeItem(assessmentId, assessmentQuestionId) {
      return inDraftTx(assessmentId, async (conn) => {
        const [r] = await conn.execute('DELETE FROM assessment_questions WHERE assessment_question_id = ? AND assessment_id = ?', [assessmentQuestionId, assessmentId]);
        return r.affectedRows > 0;
      });
    },

    /**
     * PUBLISH + SNAPSHOT trong MỘT transaction:
     *  1. Khóa độc quyền dòng đề (chặn mọi sửa cấu trúc đang chạy song song) và khóa chia sẻ các câu hỏi nguồn
     *     (chặn sửa câu hỏi giữa lúc kiểm tra và sao chép).
     *  2. Kiểm tra mọi câu còn ở trạng thái published và cùng kỹ năng với section.
     *  3. Sao chép nội dung, đáp án, rubric, điểm và đoạn đọc/audio của nhóm vào assessment_questions.
     *  4. Đổi trạng thái đề sang published.
     * Từ đây đề chỉ đọc từ snapshot; sửa câu hỏi gốc không làm đổi đề.
     * Trả { ok: true } | { ok: false, reason: 'not_draft' } | { ok: false, problems: [{ questionId, reason }] }.
     */
    async publish({ assessmentId, publishedAt }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [lock] = await conn.execute('SELECT status FROM assessments WHERE assessment_id = ? FOR UPDATE', [assessmentId]);
        if (!lock[0] || lock[0].status !== 'draft') { await conn.rollback(); return { ok: false, reason: 'not_draft' }; }

        const [rows] = await conn.execute(
          `SELECT aq.question_id, q.status AS q_status, q.skill_id AS q_skill, s.skill_id AS s_skill
             FROM assessment_questions aq
             JOIN assessment_sections s ON s.section_id = aq.section_id
             LEFT JOIN questions q ON q.question_id = aq.question_id
            WHERE aq.assessment_id = ? LOCK IN SHARE MODE`, [assessmentId]); // khóa chia sẻ các dòng đã đọc; bỏ `FOR SHARE OF q` vì MariaDB không có
        const problems = [];
        for (const r of rows) {
          if (r.q_status === null) problems.push({ questionId: numOrNull(r.question_id), reason: 'question_missing' });
          else if (r.q_status !== 'published') problems.push({ questionId: Number(r.question_id), reason: `question_${r.q_status}` });
          else if (Number(r.q_skill) !== Number(r.s_skill)) problems.push({ questionId: Number(r.question_id), reason: 'skill_mismatch' });
        }
        if (problems.length) { await conn.rollback(); return { ok: false, problems }; }

        await conn.execute(
          `UPDATE assessment_questions aq
             JOIN questions q ON q.question_id = aq.question_id
             LEFT JOIN question_groups g ON g.group_id = q.group_id
              SET aq.question_type = q.question_type, aq.points = q.points,
                  aq.content_snapshot_json = q.content_json, aq.answer_key_snapshot_json = q.answer_key_json, aq.rubric_snapshot_json = q.rubric_json,
                  aq.explanation_snapshot = q.explanation,
                  aq.group_snapshot_json = IF(g.group_id IS NULL, NULL,
                    JSON_OBJECT('groupId', g.group_id, 'title', g.title, 'instructions', g.instructions, 'passageText', g.passage_text,
                                'audioFileId', g.audio_file_id, 'groupPosition', q.group_position))
            WHERE aq.assessment_id = ?`, [assessmentId]);
        await conn.execute("UPDATE assessments SET status = 'published', published_at = ? WHERE assessment_id = ?", [publishedAt, assessmentId]);
        await conn.commit();
        return { ok: true };
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
  };
}

module.exports = { createAssessmentRepository };
