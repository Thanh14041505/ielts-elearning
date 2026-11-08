'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapQuestion = (r) => r && ({
  questionId: Number(r.question_id), externalId: r.external_id, groupId: r.group_id === null ? null : Number(r.group_id),
  groupPosition: r.group_position, skillId: Number(r.skill_id), type: r.question_type, difficulty: r.difficulty,
  // Cột JSON: mysql2 tự parse thành object; phòng trường hợp driver trả chuỗi.
  content: typeof r.content_json === 'string' ? JSON.parse(r.content_json) : r.content_json,
  answerKey: typeof r.answer_key_json === 'string' ? JSON.parse(r.answer_key_json) : r.answer_key_json,
  explanation: r.explanation, points: Number(r.points), status: r.status,
});
const mapGroup = (r) => r && ({
  groupId: Number(r.group_id), externalId: r.external_id, skillId: Number(r.skill_id), title: r.title,
  instructions: r.instructions, passageText: r.passage_text, audioFileId: r.audio_file_id === null ? null : Number(r.audio_file_id), status: r.status,
});

function createQuestionBankRepository(pool) {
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

    /**
     * Lưu một nhóm cùng toàn bộ câu hỏi trong MỘT transaction, upsert theo external_id:
     * chạy lại không tạo trùng, lỗi giữa chừng thì rollback hết (không để lại nhóm thiếu câu).
     * audioFileId=null nghĩa là "không đổi" khi nhóm đã tồn tại (không xóa audio đã gắn).
     */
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
