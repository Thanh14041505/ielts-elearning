'use strict';
/**
 * Repository thống kê (M10). CHỈ ĐỌC: không có hàm ghi nào, nên không có vấn đề khóa/đồng thời;
 * số liệu là ảnh chụp tại thời điểm truy vấn (đọc nhất quán từng câu lệnh là đủ cho báo cáo).
 *
 * Nguyên tắc: SQL chỉ làm việc nó làm tốt (đếm, nhóm, join) và trả DỮ LIỆU THÔ; quy tắc nghiệp vụ
 * ("lượt nào được tính", "lượt tốt nhất", "học viên được thấy gì") nằm ở modules/analytics/aggregate.js
 * để bản giả lập trong test cho cùng kết quả.
 */
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

// Điều kiện SQL của "lượt tính được" (khớp aggregate.isCountable): đã chốt + chấm xong + có điểm + điểm tối đa > 0.
const COUNTABLE_SQL = `att.status IN ('submitted','auto_submitted','graded') AND att.grading_status IN ('not_required','completed')
  AND att.total_score IS NOT NULL AND att.max_score > 0`;

const mapRow = (r) => ({
  attempt: {
    attemptId: Number(r.attempt_id), assessmentId: Number(r.assessment_id), studentId: Number(r.student_id), attemptNo: r.attempt_no,
    status: r.status, gradingStatus: r.grading_status, submittedAt: r.submitted_at, startedAt: r.started_at,
    totalScore: numOrNull(r.total_score), maxScore: numOrNull(r.max_score),
  },
  assessment: {
    assessmentId: Number(r.assessment_id), title: r.a_title, type: r.a_type, classId: numOrNull(r.a_class),
    releasePolicy: r.a_policy, resultsReleased: !!r.a_released, closesAt: r.a_closes,
  },
});

function createAnalyticsRepository(pool) {
  return {
    /**
     * Số liệu tổng quan cho Admin/Manager. `since` = mốc bắt đầu của cửa sổ "lượt nộp gần đây" (service tính từ đồng hồ server).
     * Dùng chỉ mục idx_users_role_status, idx_classes_course, idx_attempts_grading.
     */
    async overviewCounts({ since }) {
      const [users] = await pool.query(
        `SELECT r.code AS role_code, COUNT(*) AS n FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.status = 'active' GROUP BY r.code`);
      const [[cls]] = await pool.query(`SELECT COUNT(*) AS n FROM classes WHERE status = 'active'`);
      const [[sub]] = await pool.query(
        `SELECT COUNT(*) AS n FROM assessment_attempts WHERE status IN ('submitted','auto_submitted','graded') AND submitted_at >= ?`, [since]);
      const [[pend]] = await pool.query(
        `SELECT COUNT(*) AS n FROM assessment_attempts WHERE status IN ('submitted','auto_submitted','graded') AND grading_status IN ('pending','partial')`);
      return {
        usersByRole: users.map((u) => ({ roleCode: u.role_code, count: Number(u.n) })),
        activeClasses: Number(cls.n), submissionsSince: Number(sub.n), pendingGradingCount: Number(pend.n),
      };
    },

    /**
     * Số lượt đã chốt theo NGÀY (UTC) kể từ `since`: dữ liệu cho biểu đồ "lượt nộp theo ngày". Chỉ những ngày có lượt được trả về;
     * service điền số 0 cho ngày trống. Pool đặt timezone 'Z' nên DATE_FORMAT cho đúng ngày UTC.
     */
    async submissionsByDay({ since }) {
      const [rows] = await pool.query(
        `SELECT DATE_FORMAT(submitted_at, '%Y-%m-%d') AS day, COUNT(*) AS n FROM assessment_attempts
          WHERE status IN ('submitted','auto_submitted','graded') AND submitted_at >= ? GROUP BY day`, [since]);
      return rows.map((r) => ({ day: r.day, count: Number(r.n) }));
    },

    /**
     * % trung bình theo kỹ năng toàn hệ thống: TỔNG điểm / TỔNG điểm tối đa trên mọi lượt tính được.
     * Điểm tối đa lấy từ TẤT CẢ câu của đề (LEFT JOIN câu trả lời) nên câu bỏ trống vẫn tính 0 điểm chứ không bị bỏ khỏi mẫu số.
     */
    async skillRowsAll() {
      const [rows] = await pool.query(
        `SELECT sk.code AS skill_code, SUM(aq.points) AS max_points, SUM(COALESCE(ans.final_score, 0)) AS score, COUNT(DISTINCT att.attempt_id) AS attempts
           FROM assessment_attempts att
           JOIN assessment_questions aq ON aq.assessment_id = att.assessment_id
           JOIN assessment_sections s ON s.section_id = aq.section_id
           JOIN skills sk ON sk.skill_id = s.skill_id
           LEFT JOIN attempt_answers ans ON ans.attempt_id = att.attempt_id AND ans.assessment_question_id = aq.assessment_question_id
          WHERE ${COUNTABLE_SQL}
          GROUP BY sk.code`);
      return rows.map((r) => ({ skillCode: r.skill_code, score: Number(r.score), max: Number(r.max_points), attemptCount: Number(r.attempts) }));
    },

    /**
     * Mọi lượt (mọi trạng thái) của các đề THUỘC MỘT LỚP, chỉ của học viên còn ghi danh (active/completed).
     * Học viên đã rút khỏi lớp không còn xuất hiện trong thống kê lớp (lịch sử vẫn nằm nguyên trong DB).
     */
    async listAttemptsOfClass(classId) {
      const [rows] = await pool.query(
        `SELECT att.*, a.title AS a_title, a.assessment_type AS a_type, a.class_id AS a_class, a.release_policy AS a_policy,
                a.results_released AS a_released, a.closes_at AS a_closes
           FROM assessment_attempts att
           JOIN assessments a ON a.assessment_id = att.assessment_id
           JOIN class_enrollments e ON e.class_id = a.class_id AND e.student_id = att.student_id AND e.status IN ('active','completed')
          WHERE a.class_id = ? AND a.status <> 'draft'`, [classId]);
      return rows.map(mapRow);
    },

    // Mọi lượt của một học viên (kể cả đề công khai không thuộc lớp).
    async listAttemptsOfStudent(studentId) {
      const [rows] = await pool.query(
        `SELECT att.*, a.title AS a_title, a.assessment_type AS a_type, a.class_id AS a_class, a.release_policy AS a_policy,
                a.results_released AS a_released, a.closes_at AS a_closes
           FROM assessment_attempts att JOIN assessments a ON a.assessment_id = att.assessment_id
          WHERE att.student_id = ?`, [studentId]);
      return rows.map(mapRow);
    },

    /**
     * Điểm theo kỹ năng của TỪNG lượt trong danh sách (đã chọn sẵn, ví dụ các lượt tốt nhất).
     * Chia lô 500 id mỗi câu lệnh để không vượt giới hạn gói tin khi lớp rất đông.
     */
    async skillBreakdown(attemptIds) {
      const out = [];
      for (const ids of chunk(attemptIds, 500)) {
        const [rows] = await pool.query(
          `SELECT att.attempt_id, sk.code AS skill_code, SUM(aq.points) AS max_points, SUM(COALESCE(ans.final_score, 0)) AS score
             FROM assessment_attempts att
             JOIN assessment_questions aq ON aq.assessment_id = att.assessment_id
             JOIN assessment_sections s ON s.section_id = aq.section_id
             JOIN skills sk ON sk.skill_id = s.skill_id
             LEFT JOIN attempt_answers ans ON ans.attempt_id = att.attempt_id AND ans.assessment_question_id = aq.assessment_question_id
            WHERE att.attempt_id IN (?)
            GROUP BY att.attempt_id, sk.code`, [ids]);
        for (const r of rows) out.push({ attemptId: Number(r.attempt_id), skillCode: r.skill_code, score: Number(r.score), max: Number(r.max_points) });
      }
      return out;
    },

    // Đề đã publish (không phải nháp/lưu trữ) của một lớp: dùng cho bảng "theo đề" và tình trạng nộp bài tập.
    async publishedAssessmentsOfClass(classId) {
      const [rows] = await pool.query(
        `SELECT assessment_id, title, assessment_type, class_id, closes_at, release_policy, results_released
           FROM assessments WHERE class_id = ? AND status = 'published' ORDER BY assessment_id`, [classId]);
      return rows.map((r) => ({ assessmentId: Number(r.assessment_id), title: r.title, type: r.assessment_type, classId: Number(r.class_id), closesAt: r.closes_at, releasePolicy: r.release_policy, resultsReleased: !!r.results_released }));
    },

    // Danh sách học viên của lớp (đang học hoặc đã hoàn thành) để biết ai CHƯA làm bài.
    async rosterOfClass(classId) {
      const [rows] = await pool.query(
        `SELECT u.user_id, u.full_name, u.email FROM class_enrollments e JOIN users u ON u.user_id = e.student_id
          WHERE e.class_id = ? AND e.status IN ('active','completed') ORDER BY u.full_name, u.user_id`, [classId]);
      return rows.map((r) => ({ studentId: Number(r.user_id), fullName: r.full_name, email: r.email }));
    },

    // Đề đã publish của các lớp mà học viên đang ghi danh (lớp chưa lưu trữ, khóa học đã publish) -> danh sách bài tập của họ.
    async publishedAssessmentsForStudent(studentId) {
      const [rows] = await pool.query(
        `SELECT a.assessment_id, a.title, a.assessment_type, a.class_id, a.closes_at, a.release_policy, a.results_released, c.name AS class_name
           FROM assessments a
           JOIN classes c ON c.class_id = a.class_id AND c.status <> 'archived'
           JOIN courses co ON co.course_id = c.course_id AND co.status = 'published'
           JOIN class_enrollments e ON e.class_id = c.class_id AND e.student_id = ? AND e.status IN ('active','completed')
          WHERE a.status = 'published' ORDER BY a.assessment_id`, [studentId]);
      return rows.map((r) => ({ assessmentId: Number(r.assessment_id), title: r.title, type: r.assessment_type, classId: Number(r.class_id), className: r.class_name, closesAt: r.closes_at, releasePolicy: r.release_policy, resultsReleased: !!r.results_released }));
    },
  };
}

module.exports = { createAnalyticsRepository };
