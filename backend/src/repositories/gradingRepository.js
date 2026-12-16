'use strict';
const { rethrowDbError } = require('../utils/dbErrors');
const { MANUAL_GRADED_TYPES } = require('../modules/questionBank/questionTypes');

const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
// Chỉ các lượt đã chốt mới có bài để chấm (lượt đang làm dở chưa được phép xuất hiện trong hàng đợi).
const mapFile = (r) => ({ fileId: Number(r.file_id), name: r.original_name, extension: r.extension, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes) });
const FINISHED_SQL = "('submitted', 'auto_submitted', 'graded')";
const MANUAL_IN_SQL = `(${MANUAL_GRADED_TYPES.map(() => '?').join(', ')})`;

/**
 * Repository CHẤM TAY (M9b): hàng đợi chấm, đọc một câu trả lời để chấm, và lưu điểm.
 *
 * Nguyên tắc đồng thời giống attemptRepository: mọi thay đổi trên một lượt khóa dòng `assessment_attempts` (FOR UPDATE).
 * Hai giáo viên chấm hai câu khác nhau của CÙNG một lượt (hoặc một người chấm lại) được xếp hàng, nên tổng điểm của lượt
 * luôn được tính lại từ dữ liệu mới nhất, không bao giờ "mất" điểm của một câu do hai bên ghi đè nhau.
 */
function createGradingRepository(pool) {
  return {
    /**
     * Hàng đợi chấm. scope: { role, userId }.
     *  - teacher: chỉ bài thuộc lớp mình được phân công (bảng class_teachers); đề công khai (không có lớp) KHÔNG xuất hiện.
     *  - admin / manager: tất cả (manager chỉ xem, việc chặn chấm nằm ở service).
     * status: 'pending' (chờ chấm) hoặc 'graded' (đã chấm). Cũ nhất trước để bài nộp sớm được chấm sớm.
     */
    async listQueue({ scope, status, classId, assessmentId, page, pageSize }) {
      const where = ['aa.grading_status = ?', `att.status IN ${FINISHED_SQL}`, `aq.question_type IN ${MANUAL_IN_SQL}`];
      const params = [status, ...MANUAL_GRADED_TYPES];
      if (scope.role === 'teacher') { where.push('a.class_id IN (SELECT ct.class_id FROM class_teachers ct WHERE ct.user_id = ?)'); params.push(scope.userId); }
      if (classId) { where.push('a.class_id = ?'); params.push(classId); }
      if (assessmentId) { where.push('a.assessment_id = ?'); params.push(assessmentId); }
      const from = `FROM attempt_answers aa
        JOIN assessment_attempts att ON att.attempt_id = aa.attempt_id
        JOIN assessments a ON a.assessment_id = att.assessment_id
        LEFT JOIN classes cl ON cl.class_id = a.class_id
        JOIN users stu ON stu.user_id = att.student_id
        JOIN assessment_questions aq ON aq.assessment_question_id = aa.assessment_question_id
        WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from}`, params);
      const [rows] = await pool.query(
        `SELECT aa.answer_id, aa.attempt_id, aa.answer_json, aa.grading_status, aa.final_score, aa.graded_at,
                att.submitted_at, att.attempt_no, a.assessment_id, a.title AS a_title, a.class_id, cl.name AS class_name,
                stu.user_id AS student_id, stu.full_name AS student_name, aq.assessment_question_id, aq.question_type, aq.content_snapshot_json, aq.points,
                (SELECT COUNT(*) FROM attempt_files af WHERE af.answer_id = aa.answer_id AND af.kind = 'submission') AS file_count,
                att.grading_status AS att_grading,
                (SELECT COUNT(*) FROM attempt_answers x JOIN assessment_questions xq ON xq.assessment_question_id = x.assessment_question_id
                  WHERE x.attempt_id = aa.attempt_id AND xq.question_type IN ${MANUAL_IN_SQL}) AS manual_count,
                (SELECT COUNT(*) FROM attempt_answers x JOIN assessment_questions xq ON xq.assessment_question_id = x.assessment_question_id
                  WHERE x.attempt_id = aa.attempt_id AND x.grading_status = 'graded' AND xq.question_type IN ${MANUAL_IN_SQL}) AS graded_count
         ${from} ORDER BY att.submitted_at ASC, aa.answer_id ASC LIMIT ? OFFSET ?`, [...MANUAL_GRADED_TYPES, ...MANUAL_GRADED_TYPES, ...params, pageSize, (page - 1) * pageSize]);
      return {
        total: Number(total),
        rows: rows.map((r) => ({
          answerId: Number(r.answer_id), attemptId: Number(r.attempt_id), attemptNo: r.attempt_no, submittedAt: r.submitted_at,
          attemptProgress: { gradingStatus: r.att_grading, manualCount: Number(r.manual_count), gradedCount: Number(r.graded_count) },
          answer: parseJson(r.answer_json)?.value ?? null, fileCount: Number(r.file_count), gradingStatus: r.grading_status, finalScore: numOrNull(r.final_score), gradedAt: r.graded_at,
          assessment: { assessmentId: Number(r.assessment_id), title: r.a_title, classId: numOrNull(r.class_id) },
          cls: r.class_id === null ? null : { classId: Number(r.class_id), name: r.class_name },
          student: { userId: Number(r.student_id), fullName: r.student_name },
          item: { assessmentQuestionId: Number(r.assessment_question_id), type: r.question_type, points: Number(r.points), content: parseJson(r.content_snapshot_json) },
        })),
      };
    },

    /** Toàn bộ ngữ cảnh để chấm một câu (câu trả lời + lượt + đề + lớp + học viên + câu hỏi từ SNAPSHOT + người chấm trước nếu có). */
    /** Lượt kèm lớp của đề (để kiểm tra quyền) cho API nhận xét chung. null nếu không có lượt. */
    async findAttemptForFeedback(attemptId) {
      const [rows] = await pool.execute(
        `SELECT att.attempt_id, att.status, att.overall_feedback, a.assessment_id, a.class_id
           FROM assessment_attempts att JOIN assessments a ON a.assessment_id = att.assessment_id WHERE att.attempt_id = ?`, [attemptId]);
      const r = rows[0];
      if (!r) return null;
      return { attemptId: Number(r.attempt_id), status: r.status, overallFeedback: r.overall_feedback ?? null,
        assessment: { assessmentId: Number(r.assessment_id), classId: numOrNull(r.class_id) } };
    },

    /** Ghi (hoặc xóa khi text=null) nhận xét chung của lượt. Chỉ động tới đúng một cột nên không ảnh hưởng điểm/trạng thái chấm. */
    async setOverallFeedback(attemptId, text) {
      await pool.execute('UPDATE assessment_attempts SET overall_feedback = ? WHERE attempt_id = ?', [text, attemptId]);
    },

    async findAnswerContext(answerId) {
      const [rows] = await pool.execute(
        `SELECT aa.answer_id, aa.attempt_id, aa.assessment_question_id, aa.answer_json, aa.saved_at, aa.grading_status AS ans_status, aa.manual_score, aa.final_score,
                aa.rubric_scores_json, aa.feedback, aa.graded_by, aa.graded_at AS ans_graded_at,
                att.status AS att_status, att.attempt_no, att.student_id, att.submitted_at, att.grading_status AS att_grading, att.overall_feedback AS att_overall, att.assessment_id,
                att.objective_score AS att_objective, att.teacher_score AS att_teacher, att.total_score AS att_total, att.max_score AS att_max,
                a.title AS a_title, a.class_id, cl.name AS class_name, stu.full_name AS student_name, gr.full_name AS grader_name,
                aq.question_type, aq.points, aq.content_snapshot_json, aq.rubric_snapshot_json, aq.explanation_snapshot
           FROM attempt_answers aa
           JOIN assessment_attempts att ON att.attempt_id = aa.attempt_id
           JOIN assessments a ON a.assessment_id = att.assessment_id
           LEFT JOIN classes cl ON cl.class_id = a.class_id
           JOIN users stu ON stu.user_id = att.student_id
           LEFT JOIN users gr ON gr.user_id = aa.graded_by
           JOIN assessment_questions aq ON aq.assessment_question_id = aa.assessment_question_id
          WHERE aa.answer_id = ?`, [answerId]);
      const r = rows[0];
      if (!r) return null;
      // Tệp đính kèm của câu trả lời: tệp học viên nộp (Speaking) và tệp nhận xét của giáo viên.
      const [fileRows] = await pool.execute(
        `SELECT af.kind, f.file_id, f.original_name, f.extension, f.mime_type, f.size_bytes FROM attempt_files af JOIN files f ON f.file_id = af.file_id
          WHERE af.answer_id = ? ORDER BY af.attempt_file_id`, [answerId]);
      return {
        files: fileRows.filter((f) => f.kind === 'submission').map(mapFile), feedbackFiles: fileRows.filter((f) => f.kind === 'feedback').map(mapFile),
        answer: {
          answerId: Number(r.answer_id), attemptId: Number(r.attempt_id), assessmentQuestionId: Number(r.assessment_question_id), answer: parseJson(r.answer_json)?.value ?? null,
          savedAt: r.saved_at, gradingStatus: r.ans_status, manualScore: numOrNull(r.manual_score), finalScore: numOrNull(r.final_score),
          rubricScores: parseJson(r.rubric_scores_json), feedback: r.feedback, gradedBy: numOrNull(r.graded_by), gradedByName: r.grader_name ?? null, gradedAt: r.ans_graded_at,
        },
        attempt: { attemptId: Number(r.attempt_id), status: r.att_status, attemptNo: r.attempt_no, studentId: Number(r.student_id), submittedAt: r.submitted_at, gradingStatus: r.att_grading, overallFeedback: r.att_overall ?? null, assessmentId: Number(r.assessment_id),
          // Điểm của CẢ LƯỢT (phần tự chấm / phần giáo viên / tổng / tối đa) để trang chấm hiện điểm tự chấm riêng. Chỉ đọc, không nhập tay.
          objectiveScore: numOrNull(r.att_objective), teacherScore: numOrNull(r.att_teacher), totalScore: numOrNull(r.att_total), maxScore: numOrNull(r.att_max) },
        assessment: { assessmentId: Number(r.assessment_id), title: r.a_title, classId: numOrNull(r.class_id) },
        cls: r.class_id === null ? null : { classId: Number(r.class_id), name: r.class_name },
        student: { userId: Number(r.student_id), fullName: r.student_name },
        item: {
          assessmentQuestionId: Number(r.assessment_question_id), type: r.question_type, points: Number(r.points),
          content: parseJson(r.content_snapshot_json), rubric: parseJson(r.rubric_snapshot_json), explanation: r.explanation_snapshot,
        },
      };
    },

    /**
     * Giáo viên này có phụ trách lớp của đề chứa tệp đính kèm (bài nộp hoặc tệp nhận xét) này không? fileService dùng để cho giáo viên
     * của lớp tải bài nộp của học viên (Admin/Manager đã được cho phép ở nơi khác). Lọc theo lớp ngay trong truy vấn.
     */
    async teacherCanViewAttemptFile(teacherId, fileId) {
      const [rows] = await pool.execute(
        `SELECT 1 FROM attempt_files af JOIN attempt_answers aa ON aa.answer_id = af.answer_id JOIN assessment_attempts att ON att.attempt_id = aa.attempt_id
           JOIN assessments a ON a.assessment_id = att.assessment_id
          WHERE af.file_id = ? AND a.class_id IN (SELECT ct.class_id FROM class_teachers ct WHERE ct.user_id = ?) LIMIT 1`, [fileId, teacherId]);
      return rows.length > 0;
    },

    /**
     * GẮN / GỠ tệp NHẬN XÉT của giáo viên vào một câu trả lời (kind = 'feedback'). Khuôn như saveGrade: khóa dòng lượt, guard trên dữ liệu đã khóa,
     * đọc có khóa sau khi khóa. guard({ attempt, answer }) trả null hoặc lý do. Idempotent; giới hạn số tệp nhận xét bằng maxFiles.
     */
    async attachFeedbackFile({ answerId, fileId, maxFiles, guard }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [pre] = await conn.execute('SELECT attempt_id FROM attempt_answers WHERE answer_id = ?', [answerId]);
        if (!pre[0]) { await conn.rollback(); return { ok: false, reason: 'not_found' }; }
        const [attRows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [Number(pre[0].attempt_id)]);
        const [ansRows] = await conn.execute('SELECT aa.*, aq.question_type FROM attempt_answers aa JOIN assessment_questions aq ON aq.assessment_question_id = aa.assessment_question_id WHERE aa.answer_id = ? FOR UPDATE', [answerId]);
        const reason = guard({ attempt: { status: attRows[0].status }, answer: { type: ansRows[0].question_type, gradingStatus: ansRows[0].grading_status } });
        if (reason) { await conn.rollback(); return { ok: false, reason }; }
        const [existing] = await conn.execute("SELECT 1 FROM attempt_files WHERE answer_id = ? AND file_id = ? AND kind = 'feedback' FOR UPDATE", [answerId, fileId]);
        if (!existing[0]) {
          const [[cnt]] = await conn.execute("SELECT COUNT(*) AS n FROM attempt_files WHERE answer_id = ? AND kind = 'feedback' FOR UPDATE", [answerId]);
          if (Number(cnt.n) >= maxFiles) { await conn.rollback(); return { ok: false, reason: 'limit' }; }
          await conn.execute("INSERT INTO attempt_files (answer_id, file_id, kind) VALUES (?, ?, 'feedback')", [answerId, fileId]);
        }
        await conn.commit();
        return { ok: true };
      } catch (err) { await conn.rollback(); return rethrowDbError(err); } finally { conn.release(); }
    },
    async detachFeedbackFile({ answerId, fileId }) {
      await pool.execute("DELETE FROM attempt_files WHERE answer_id = ? AND file_id = ? AND kind = 'feedback'", [answerId, fileId]);
    },

    /**
     * LƯU ĐIỂM của một câu và TÍNH LẠI điểm của cả lượt trong cùng một transaction.
     *  - guard({ attempt, answer }) chạy trên dữ liệu ĐÃ KHÓA, trả null nếu được chấm hoặc chuỗi lý do để từ chối.
     *  - grade: { manualScore, rubricScores, feedback } đã được service kiểm tra và tính (service dùng rubric trong SNAPSHOT).
     *  - Sau khi lưu: teacher_score = tổng điểm các câu chấm tay đã chấm; total_score = objective_score + teacher_score;
     *    grading_status của lượt = completed (hết câu chờ chấm) | partial (còn chờ và đã chấm được một số) | pending.
     *    Khi completed thì status của lượt chuyển sang 'graded' kèm người chấm/thời điểm CUỐI. Chấm lại (sửa điểm) vẫn đi qua đây.
     *  - Trả { ok, previous, attemptId } (previous = điểm/trạng thái trước đó để ghi audit).
     *
     * LƯU Ý QUAN TRỌNG VỀ CÁCH LY (MySQL REPEATABLE READ): câu SELECT đọc thường đầu tiên của transaction chốt một "ảnh chụp" dữ liệu.
     * Nếu sau khi khóa dòng lượt mà ta vẫn đọc THƯỜNG, ta chỉ thấy ảnh cũ và KHÔNG thấy điểm câu kia vừa được người chấm khác lưu
     * (tổng điểm lượt sẽ bị tính thiếu và đè mất điểm của họ: lỗi này đã từng xảy ra và được test đồng thời bắt). Vì vậy mọi lần đọc
     * SAU khi khóa ở đây đều dùng đọc CÓ KHÓA (FOR UPDATE), vốn luôn thấy dữ liệu mới nhất đã commit.
     */
    async saveGrade({ answerId, graderId, gradedAt, grade, guard }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [pre] = await conn.execute('SELECT attempt_id FROM attempt_answers WHERE answer_id = ?', [answerId]);
        if (!pre[0]) { await conn.rollback(); return { ok: false, reason: 'not_found' }; }
        const attemptId = Number(pre[0].attempt_id);
        const [attRows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);
        const [ansRows] = await conn.execute(
          `SELECT aa.*, aq.question_type FROM attempt_answers aa JOIN assessment_questions aq ON aq.assessment_question_id = aa.assessment_question_id WHERE aa.answer_id = ? FOR UPDATE`, [answerId]);
        const att = attRows[0]; const ans = ansRows[0];
        const reason = guard({ attempt: { status: att.status }, answer: { type: ans.question_type, gradingStatus: ans.grading_status } });
        if (reason) { await conn.rollback(); return { ok: false, reason }; }
        const previous = { finalScore: numOrNull(ans.final_score), gradingStatus: ans.grading_status };

        await conn.execute(
          `UPDATE attempt_answers SET manual_score = ?, final_score = ?, rubric_scores_json = ?, feedback = ?, grading_status = 'graded', graded_by = ?, graded_at = ?, saved_at = saved_at
            WHERE answer_id = ?`,
          [grade.manualScore, grade.manualScore, JSON.stringify(grade.rubricScores), grade.feedback ?? null, graderId, gradedAt, answerId]);

        // Tính lại điểm lượt từ TẤT CẢ câu chấm tay của lượt (dữ liệu mới nhất, đã khóa).
        const [manual] = await conn.execute(
          `SELECT aa.grading_status, aa.final_score FROM attempt_answers aa JOIN assessment_questions aq ON aq.assessment_question_id = aa.assessment_question_id
            WHERE aa.attempt_id = ? AND aq.question_type IN ${MANUAL_IN_SQL} FOR UPDATE`, [attemptId, ...MANUAL_GRADED_TYPES]);
        const pending = manual.filter((m) => m.grading_status === 'pending').length;
        const graded = manual.filter((m) => m.grading_status === 'graded');
        const teacherScore = round2(graded.reduce((s, m) => s + Number(m.final_score ?? 0), 0));
        const total = round2(Number(att.objective_score ?? 0) + teacherScore);
        const gradingStatus = pending === 0 ? 'completed' : graded.length > 0 ? 'partial' : 'pending';
        if (gradingStatus === 'completed') {
          await conn.execute("UPDATE assessment_attempts SET teacher_score = ?, total_score = ?, grading_status = 'completed', status = 'graded', graded_by = ?, graded_at = ? WHERE attempt_id = ?",
            [teacherScore, total, graderId, gradedAt, attemptId]);
        } else {
          await conn.execute('UPDATE assessment_attempts SET teacher_score = ?, total_score = ?, grading_status = ? WHERE attempt_id = ?', [teacherScore, total, gradingStatus, attemptId]);
        }
        await conn.commit();
        return { ok: true, previous, attemptId };
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
  };
}

module.exports = { createGradingRepository };
