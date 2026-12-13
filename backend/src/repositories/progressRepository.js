'use strict';

const mapProgress = (r) => r && ({
  enrollmentId: Number(r.enrollment_id), lessonId: Number(r.lesson_id), status: r.status,
  lastPositionSeconds: r.last_position_seconds, startedAt: r.started_at, completedAt: r.completed_at,
});

// Tổng hợp theo ghi danh: chỉ tính bài ĐÃ publish, nên bài nháp không làm lệch phần trăm.
const SUMMARY_SELECT = `
  SELECT e.enrollment_id, e.student_id, e.status AS enrollment_status, cl.class_id, cl.name AS class_name,
         co.course_id, co.title AS course_title, u.full_name AS student_name,
         (SELECT COUNT(*) FROM lessons l WHERE l.course_id = co.course_id AND l.status = 'published') AS total_lessons,
         (SELECT COUNT(*) FROM lesson_progress p JOIN lessons l ON l.lesson_id = p.lesson_id
           WHERE p.enrollment_id = e.enrollment_id AND p.status = 'completed' AND l.status = 'published') AS completed_lessons,
         (SELECT MAX(p.updated_at) FROM lesson_progress p WHERE p.enrollment_id = e.enrollment_id) AS last_activity_at
    FROM class_enrollments e
    JOIN classes cl ON cl.class_id = e.class_id
    JOIN courses co ON co.course_id = cl.course_id
    JOIN users u ON u.user_id = e.student_id`;

const mapSummary = (r) => ({
  enrollmentId: Number(r.enrollment_id), studentId: Number(r.student_id), studentName: r.student_name,
  enrollmentStatus: r.enrollment_status, classId: Number(r.class_id), className: r.class_name,
  courseId: Number(r.course_id), courseTitle: r.course_title,
  totalLessons: Number(r.total_lessons), completedLessons: Number(r.completed_lessons), lastActivityAt: r.last_activity_at,
});

function createProgressRepository(pool) {
  return {
    /**
     * Upsert bằng MỘT câu lệnh để an toàn khi hai tab gửi đồng thời:
     *  - 'completed' là trạng thái "dính": một request cũ gửi in_progress không hạ bài đã hoàn thành xuống.
     *  - completed_at / started_at chỉ ghi lần đầu.
     *  - lastPositionSeconds=null nghĩa là "không gửi", giữ nguyên giá trị cũ (tham số được bind hai lần: INSERT và UPDATE).
     * Chú ý thứ tự gán trong ON DUPLICATE KEY UPDATE: MySQL gán từ trái sang phải và các cột sau thấy giá trị mới,
     * nên completed_at phải đứng TRƯỚC status.
     */
    async upsert({ enrollmentId, lessonId, status, lastPositionSeconds, now }) {
      const completedAt = status === 'completed' ? now : null;
      await pool.execute(
        `INSERT INTO lesson_progress (enrollment_id, lesson_id, status, last_position_seconds, started_at, completed_at)
         VALUES (?, ?, ?, COALESCE(?, 0), ?, ?)
         ON DUPLICATE KEY UPDATE
           completed_at = IF(VALUES(status) = 'completed' AND lesson_progress.completed_at IS NULL, VALUES(completed_at), lesson_progress.completed_at),
           started_at = COALESCE(lesson_progress.started_at, VALUES(started_at)),
           last_position_seconds = COALESCE(?, lesson_progress.last_position_seconds),
           status = IF(lesson_progress.status = 'completed', 'completed', VALUES(status))`,
        [enrollmentId, lessonId, status, lastPositionSeconds ?? null, now, completedAt, lastPositionSeconds ?? null],
      );
      return this.findOne(enrollmentId, lessonId);
    },

    async findOne(enrollmentId, lessonId) {
      const [rows] = await pool.execute('SELECT * FROM lesson_progress WHERE enrollment_id = ? AND lesson_id = ?', [enrollmentId, lessonId]);
      return mapProgress(rows[0]) ?? null;
    },

    async summariesForStudent(studentId) {
      const [rows] = await pool.execute(
        `${SUMMARY_SELECT} WHERE e.student_id = ? AND e.status IN ('active','completed') AND cl.status <> 'archived' AND co.status = 'published'
          ORDER BY cl.class_id`, [studentId]);
      return rows.map(mapSummary);
    },

    async summariesForClass(classId) {
      const [rows] = await pool.execute(
        `${SUMMARY_SELECT} WHERE e.class_id = ? AND e.status IN ('active','completed') ORDER BY u.full_name`, [classId]);
      return rows.map(mapSummary);
    },

    // Chi tiết từng bài (đã publish) của khóa học trong một ghi danh: LEFT JOIN để bài chưa học vẫn hiện "not_started".
    async lessonProgressForEnrollment(enrollmentId, courseId) {
      const [rows] = await pool.execute(
        `SELECT l.lesson_id, l.title, l.position, p.status, p.last_position_seconds, p.started_at, p.completed_at
           FROM lessons l LEFT JOIN lesson_progress p ON p.lesson_id = l.lesson_id AND p.enrollment_id = ?
          WHERE l.course_id = ? AND l.status = 'published' ORDER BY l.position, l.lesson_id`, [enrollmentId, courseId]);
      return rows.map((r) => ({
        lessonId: Number(r.lesson_id), title: r.title, position: r.position,
        status: r.status ?? 'not_started', lastPositionSeconds: r.last_position_seconds ?? 0, startedAt: r.started_at, completedAt: r.completed_at,
      }));
    },
  };
}

module.exports = { createProgressRepository };
