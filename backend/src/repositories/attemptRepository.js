'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

const mapAttempt = (r) => r && ({
  attemptId: Number(r.attempt_id), assessmentId: Number(r.assessment_id), studentId: Number(r.student_id), attemptNo: r.attempt_no,
  status: r.status, startedAt: r.started_at, deadlineAt: r.deadline_at, submittedAt: r.submitted_at,
  timeSpentSeconds: numOrNull(r.time_spent_seconds), shuffleSeed: Number(r.shuffle_seed), createdAt: r.created_at,
  // Kết quả chấm (M8): null cho tới khi lượt được chốt và chấm. DECIMAL từ mysql2 là chuỗi nên ép về số.
  objectiveScore: numOrNull(r.objective_score), teacherScore: numOrNull(r.teacher_score), totalScore: numOrNull(r.total_score), maxScore: numOrNull(r.max_score), gradingStatus: r.grading_status,
  // Người chấm cuối cùng và thời điểm chấm xong (chỉ có khi lượt đã `graded`, M9b).
  gradedBy: numOrNull(r.graded_by), gradedAt: r.graded_at ?? null,
  // Nhận xét chung của giáo viên cho CẢ LƯỢT (độc lập với nhận xét từng câu); null nếu chưa có.
  overallFeedback: r.overall_feedback ?? null,
});

/**
 * Repository lượt làm bài (M7). Nguyên tắc đồng thời:
 *  - Mọi thao tác GHI trên một lượt (autosave, chốt) đều khóa dòng assessment_attempts bằng SELECT ... FOR UPDATE,
 *    nên "nộp" và "autosave" chạy song song bị xếp hàng: autosave đến trước thì được lưu rồi mới chốt;
 *    đến sau thì thấy lượt đã chốt và bị từ chối. Không bao giờ có câu trả lời ghi vào lượt đã chốt.
 *  - Quyết định nghiệp vụ (còn trong hạn không, chốt thành trạng thái gì) nằm ở service và được truyền xuống
 *    dưới dạng hàm (guard/decide) chạy BÊN TRONG transaction, trên dữ liệu đã khóa.
 */
// Mô tả tệp đính kèm (chỉ thông tin hiển thị; nội dung tệp truy cập qua POST /files/:id/access-url, có kiểm tra quyền).
const mapAttachedFile = (r) => ({ fileId: Number(r.file_id), name: r.original_name, extension: r.extension, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes) });
const FILES_OF_ANSWER_SQL = `SELECT f.file_id, f.original_name, f.extension, f.mime_type, f.size_bytes FROM attempt_files af JOIN files f ON f.file_id = af.file_id
  WHERE af.answer_id = ? AND af.kind = 'submission' ORDER BY af.attempt_file_id`;

function createAttemptRepository(pool) {
  async function inTx(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (err) {
      await conn.rollback();
      return rethrowDbError(err);
    } finally { conn.release(); }
  }

  return {
    async findById(attemptId) {
      const [rows] = await pool.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);
      return mapAttempt(rows[0]) ?? null;
    },

    /**
     * Bắt đầu (idempotent) trong một transaction, tuần tự hóa theo HỌC VIÊN bằng cách khóa dòng users của học viên đó
     * (khóa đơn, không gây deadlock): hai request bắt đầu cùng lúc sẽ xếp hàng, request sau thấy lượt do request trước tạo và trả lại nó.
     *  - Có lượt in_progress  => trả lại { attempt, created: false } (service tự kiểm tra còn hạn không).
     *  - Đã đủ maxAttempts    => { limitReached: true }. Chỉ lượt đã chốt mới có thể ở đây vì lượt đang làm dở đã trả về ở trên.
     *  - Còn lượt             => tạo mới, attempt_no = số lượt đã có + 1.
     * Ràng buộc UNIQUE (uq_attempt_no, uq_attempt_one_open) là chốt chặn cuối ở tầng DB.
     */
    async start({ assessmentId, studentId, startedAt, deadlineAt, shuffleSeed, maxAttempts }) {
      return inTx(async (conn) => {
        await conn.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [studentId]);
        const [open] = await conn.execute("SELECT * FROM assessment_attempts WHERE assessment_id = ? AND student_id = ? AND status = 'in_progress'", [assessmentId, studentId]);
        if (open[0]) return { attempt: mapAttempt(open[0]), created: false };
        const [[agg]] = await conn.execute('SELECT COUNT(*) AS n, COALESCE(MAX(attempt_no), 0) AS max_no FROM assessment_attempts WHERE assessment_id = ? AND student_id = ?', [assessmentId, studentId]);
        if (Number(agg.n) >= maxAttempts) return { limitReached: true };
        const [r] = await conn.execute(
          "INSERT INTO assessment_attempts (assessment_id, student_id, attempt_no, status, started_at, deadline_at, shuffle_seed) VALUES (?, ?, ?, 'in_progress', ?, ?, ?)",
          [assessmentId, studentId, Number(agg.max_no) + 1, startedAt, deadlineAt, shuffleSeed]);
        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [r.insertId]);
        return { attempt: mapAttempt(rows[0]), created: true };
      });
    },

    // Câu trả lời đã lưu của lượt: [{ assessmentQuestionId, answer, savedAt }]
    async listAnswers(attemptId) {
      const [rows] = await pool.execute('SELECT assessment_question_id, answer_json, saved_at FROM attempt_answers WHERE attempt_id = ?', [attemptId]);
      return rows.map((r) => ({ assessmentQuestionId: Number(r.assessment_question_id), answer: parseJson(r.answer_json)?.value ?? null, savedAt: r.saved_at }));
    },

    /**
     * Autosave = UPSERT (một câu một dòng theo uq_answer_attempt_question) nên gửi lại nhiều lần vẫn an toàn.
     * guard(attempt) chạy trên dòng đã khóa; trả null nếu được lưu, hoặc một chuỗi lý do để từ chối.
     * Câu trả lời được bọc { value } để sau này các dạng câu phức tạp (ghép nối...) mở rộng mà không đổi cột.
     */
    async saveAnswer({ attemptId, assessmentQuestionId, answer, savedAt, guard }) {
      return inTx(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);
        if (!rows[0]) return { ok: false, reason: 'not_found' };
        const attempt = mapAttempt(rows[0]);
        const reason = guard(attempt);
        if (reason) return { ok: false, reason, attempt };
        await conn.execute(
          `INSERT INTO attempt_answers (attempt_id, assessment_question_id, answer_json, saved_at) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE answer_json = VALUES(answer_json), saved_at = VALUES(saved_at)`, // VALUES(col): chạy được trên MySQL 8 và MariaDB (alias `AS new` thì MariaDB không hiểu)
          [attemptId, assessmentQuestionId, JSON.stringify({ value: answer }), savedAt]);
        return { ok: true, attempt };
      });
    },

    /**
     * CHỐT lượt (nộp tay hoặc tự chốt khi hết giờ), idempotent: lượt không còn in_progress thì trả nguyên trạng, changed=false.
     * decide(attempt) chạy trên dòng đã khóa và trả { status, submittedAt } hoặc null (không chốt, vd còn trong hạn khi quét định kỳ).
     * grade (tùy chọn, M8): hàm thuần ({ items, answers }) => kết quả chấm; chạy TRONG CÙNG transaction và cùng khóa với việc chốt,
     * nên không bao giờ có lượt đã nộp mà chưa có điểm, và nộp song song với quét chỉ chấm đúng một lần. Chấm từ SNAPSHOT của đề.
     */
    async finalize(attemptId, decide, grade) {
      return inTx(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);
        if (!rows[0]) return null;
        const attempt = mapAttempt(rows[0]);
        if (attempt.status !== 'in_progress') return { attempt, changed: false };
        const d = decide(attempt);
        if (!d) return { attempt, changed: false };
        const spent = Math.max(0, Math.floor((d.submittedAt.getTime() - new Date(attempt.startedAt).getTime()) / 1000));
        await conn.execute('UPDATE assessment_attempts SET status = ?, submitted_at = ?, time_spent_seconds = ? WHERE attempt_id = ?', [d.status, d.submittedAt, spent, attemptId]);
        if (grade) {
          const [itemRows] = await conn.execute('SELECT assessment_question_id, question_type, points, answer_key_snapshot_json FROM assessment_questions WHERE assessment_id = ?', [attempt.assessmentId]);
          const [ansRows] = await conn.execute('SELECT assessment_question_id, answer_json FROM attempt_answers WHERE attempt_id = ?', [attemptId]);
          const items = itemRows.map((r) => ({ assessmentQuestionId: Number(r.assessment_question_id), type: r.question_type, points: Number(r.points), answerKey: parseJson(r.answer_key_snapshot_json) }));
          const answers = new Map(ansRows.map((r) => [Number(r.assessment_question_id), parseJson(r.answer_json)?.value ?? null]));
          // Câu file_submission không có văn bản (answer_json trống): "có câu trả lời" nghĩa là có ít nhất một tệp nộp đính kèm.
          // Đếm tệp ngay trong transaction chốt (đã khóa lượt nên không ai gắn/gỡ tệp chen vào giữa).
          const [fileCounts] = await conn.execute(
            `SELECT aa.assessment_question_id, COUNT(*) AS n FROM attempt_answers aa JOIN attempt_files af ON af.answer_id = aa.answer_id AND af.kind = 'submission'
              WHERE aa.attempt_id = ? GROUP BY aa.assessment_question_id`, [attemptId]);
          for (const fc of fileCounts) answers.set(Number(fc.assessment_question_id), `${fc.n} file(s)`);
          const result = grade({ items, answers });
          // Chỉ cập nhật câu ĐÃ có dòng trả lời; câu bỏ trống tính 0 điểm khi đọc kết quả. `saved_at = saved_at` chặn ON UPDATE đổi mốc lưu.
          for (const q of result.perQuestion.filter((x) => ansRows.some((r) => Number(r.assessment_question_id) === x.assessmentQuestionId))) {
            await conn.execute(
              'UPDATE attempt_answers SET is_correct = ?, auto_score = ?, final_score = ?, grading_status = ?, saved_at = saved_at WHERE attempt_id = ? AND assessment_question_id = ?',
              [q.isCorrect === null ? null : (q.isCorrect ? 1 : 0), q.score, q.score, q.auto ? 'not_required' : 'pending', attemptId, q.assessmentQuestionId]);
          }
          await conn.execute('UPDATE assessment_attempts SET objective_score = ?, total_score = ?, max_score = ?, grading_status = ? WHERE attempt_id = ?',
            [result.objectiveScore, result.totalScore, result.maxScore, result.gradingStatus, attemptId]);
        }
        const [after] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);
        return { attempt: mapAttempt(after[0]), changed: true };
      });
    },

    /**
     * GẮN một tệp đã tải lên vào câu file_submission (M9c). Cùng khuôn với saveAnswer: khóa dòng lượt, guard chạy trên dữ liệu đã khóa.
     * Kết quả: { ok: true, files } hoặc { ok: false, reason }, với reason: not_found | (lý do của guard: closed/expired) | file_in_use | limit.
     *  - Idempotent: gắn lại đúng tệp đó vào đúng câu đó thì giữ nguyên (không tính vào giới hạn).
     *  - Một tệp chỉ thuộc MỘT câu trả lời (file_in_use nếu đã gắn ở câu khác): tránh dùng lại một bản ghi âm cho nhiều câu/lượt.
     *  - Tạo dòng attempt_answers nếu chưa có (answer_json để trống: câu trả lời của câu này chính là các tệp đính kèm).
     * Mọi lần đọc SAU khi khóa đều dùng đọc có khóa (FOR UPDATE) vì lý do cách ly REPEATABLE READ (xem gradingRepository.saveGrade).
     */
    async attachFile({ attemptId, assessmentQuestionId, fileId, maxFiles, savedAt, guard }) {
      return inTx(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);
        if (!rows[0]) return { ok: false, reason: 'not_found' };
        const attempt = mapAttempt(rows[0]);
        const reason = guard(attempt);
        if (reason) return { ok: false, reason, attempt };
        await conn.execute('INSERT INTO attempt_answers (attempt_id, assessment_question_id, saved_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE saved_at = VALUES(saved_at)', [attemptId, assessmentQuestionId, savedAt]);
        const [[ans]] = await conn.execute('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ? FOR UPDATE', [attemptId, assessmentQuestionId]);
        const answerId = Number(ans.answer_id);
        const [used] = await conn.execute("SELECT answer_id FROM attempt_files WHERE file_id = ? AND kind = 'submission' FOR UPDATE", [fileId]);
        if (used[0] && Number(used[0].answer_id) !== answerId) return { ok: false, reason: 'file_in_use', attempt };
        if (!used[0]) {
          const [[cnt]] = await conn.execute("SELECT COUNT(*) AS n FROM attempt_files WHERE answer_id = ? AND kind = 'submission' FOR UPDATE", [answerId]);
          if (Number(cnt.n) >= maxFiles) return { ok: false, reason: 'limit', attempt };
          await conn.execute("INSERT INTO attempt_files (answer_id, file_id, kind) VALUES (?, ?, 'submission')", [answerId, fileId]);
        }
        const [files] = await conn.execute(FILES_OF_ANSWER_SQL, [answerId]);
        return { ok: true, attempt, files: files.map(mapAttachedFile) };
      });
    },

    // GỠ một tệp khỏi câu file_submission (idempotent: tệp không có ở đó thì coi như đã gỡ). Cùng quy tắc khóa/guard như attachFile.
    async detachFile({ attemptId, assessmentQuestionId, fileId, savedAt, guard }) {
      return inTx(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);
        if (!rows[0]) return { ok: false, reason: 'not_found' };
        const attempt = mapAttempt(rows[0]);
        const reason = guard(attempt);
        if (reason) return { ok: false, reason, attempt };
        const [ans] = await conn.execute('SELECT answer_id FROM attempt_answers WHERE attempt_id = ? AND assessment_question_id = ? FOR UPDATE', [attemptId, assessmentQuestionId]);
        if (!ans[0]) return { ok: true, attempt, files: [] };
        const answerId = Number(ans[0].answer_id);
        await conn.execute("DELETE FROM attempt_files WHERE answer_id = ? AND file_id = ? AND kind = 'submission'", [answerId, fileId]);
        await conn.execute('UPDATE attempt_answers SET saved_at = ? WHERE answer_id = ?', [savedAt, answerId]);
        const [files] = await conn.execute(FILES_OF_ANSWER_SQL, [answerId]);
        return { ok: true, attempt, files: files.map(mapAttachedFile) };
      });
    },

    // Tệp đính kèm của cả lượt, theo câu: [{ assessmentQuestionId, kind: 'submission'|'feedback', file }]. Dùng để dựng màn hình làm bài và kết quả.
    async listAnswerFiles(attemptId) {
      const [rows] = await pool.execute(
        `SELECT aa.assessment_question_id, af.kind, f.file_id, f.original_name, f.extension, f.mime_type, f.size_bytes
           FROM attempt_answers aa JOIN attempt_files af ON af.answer_id = aa.answer_id JOIN files f ON f.file_id = af.file_id
          WHERE aa.attempt_id = ? ORDER BY af.attempt_file_id`, [attemptId]);
      return rows.map((r) => ({ assessmentQuestionId: Number(r.assessment_question_id), kind: r.kind, file: mapAttachedFile(r) }));
    },

    /**
     * Tệp NHẬN XÉT của giáo viên mà học viên này được xem: các (lượt, đề) có gắn tệp đó. fileService dùng cùng chính sách công bố
     * (modules/attempt/release.js) để quyết định học viên đã được tải chưa; trả về đủ dữ kiện cho hàm đó.
     */
    async feedbackFileContexts(studentId, fileId) {
      const [rows] = await pool.execute(
        `SELECT att.attempt_id, att.status, att.total_score, att.grading_status, a.release_policy, a.results_released, a.closes_at
           FROM attempt_files af JOIN attempt_answers aa ON aa.answer_id = af.answer_id JOIN assessment_attempts att ON att.attempt_id = aa.attempt_id
           JOIN assessments a ON a.assessment_id = att.assessment_id
          WHERE af.file_id = ? AND af.kind = 'feedback' AND att.student_id = ?`, [fileId, studentId]);
      return rows.map((r) => ({
        attempt: { status: r.status, totalScore: numOrNull(r.total_score), gradingStatus: r.grading_status },
        assessment: { releasePolicy: r.release_policy, resultsReleased: !!r.results_released, closesAt: r.closes_at },
      }));
    },

    // Câu trả lời kèm kết quả chấm (cho GET /attempts/:id/result). Câu bỏ trống không có dòng nên không xuất hiện ở đây.
    async listGradedAnswers(attemptId) {
      const [rows] = await pool.execute('SELECT assessment_question_id, answer_json, saved_at, is_correct, final_score, grading_status, rubric_scores_json, feedback, graded_at FROM attempt_answers WHERE attempt_id = ?', [attemptId]);
      return rows.map((r) => ({
        assessmentQuestionId: Number(r.assessment_question_id), answer: parseJson(r.answer_json)?.value ?? null, savedAt: r.saved_at,
        isCorrect: r.is_correct === null ? null : !!r.is_correct, finalScore: numOrNull(r.final_score),
        // Phần chấm tay (M9b): trạng thái chấm của câu, điểm theo tiêu chí và nhận xét của giáo viên.
        gradingStatus: r.grading_status, rubricScores: parseJson(r.rubric_scores_json), feedback: r.feedback, gradedAt: r.graded_at,
      }));
    },

    // Lịch sử lượt làm của MỘT học viên (mới nhất trước), kèm thông tin đề đủ để quyết định công bố kết quả.
    async listByStudent({ studentId, assessmentId, page, pageSize }) {
      const where = ['att.student_id = ?']; const params = [studentId];
      if (assessmentId) { where.push('att.assessment_id = ?'); params.push(assessmentId); }
      const clause = where.join(' AND ');
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM assessment_attempts att WHERE ${clause}`, params);
      const [rows] = await pool.query(
        `SELECT att.*, a.title AS a_title, a.assessment_type AS a_type, a.release_policy AS a_policy, a.results_released AS a_released, a.closes_at AS a_closes
           FROM assessment_attempts att JOIN assessments a ON a.assessment_id = att.assessment_id
          WHERE ${clause} ORDER BY att.attempt_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return {
        rows: rows.map((r) => ({
          attempt: mapAttempt(r),
          assessment: { assessmentId: Number(r.assessment_id), title: r.a_title, type: r.a_type, releasePolicy: r.a_policy, resultsReleased: !!r.a_released, closesAt: r.a_closes },
        })),
        total: Number(total),
      };
    },

    // Id các lượt còn in_progress mà deadline_at < cutoff (dùng chỉ mục idx_attempts_deadline) cho lệnh quét định kỳ.
    async listExpiredIds(cutoff, limit) {
      const [rows] = await pool.query("SELECT attempt_id FROM assessment_attempts WHERE status = 'in_progress' AND deadline_at IS NOT NULL AND deadline_at < ? ORDER BY deadline_at LIMIT ?", [cutoff, limit]);
      return rows.map((r) => Number(r.attempt_id));
    },

    /**
     * Học viên có lượt làm của một đề chứa audio này không? (quan hệ truy cập tệp audio của đề thi, xem fileService.canAccess).
     * audioFileId nằm trong SNAPSHOT của nhóm (group_snapshot_json), nên so sánh dạng chuỗi để tránh cảnh báo ép kiểu với JSON null.
     */
    async studentHasAttemptWithAudio(studentId, fileId) {
      const [rows] = await pool.execute(
        `SELECT 1 FROM assessment_attempts att JOIN assessment_questions aq ON aq.assessment_id = att.assessment_id
          WHERE att.student_id = ? AND aq.group_snapshot_json IS NOT NULL
            AND JSON_UNQUOTE(JSON_EXTRACT(aq.group_snapshot_json, '$.audioFileId')) = ? LIMIT 1`, [studentId, String(fileId)]);
      return rows.length > 0;
    },
  };
}

module.exports = { createAttemptRepository };
