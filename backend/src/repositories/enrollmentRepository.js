'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapEnrollment = (r) => r && ({
  enrollmentId: Number(r.enrollment_id), classId: Number(r.class_id), studentId: Number(r.student_id),
  status: r.status, enrolledAt: r.enrolled_at, completedAt: r.completed_at,
  studentName: r.full_name, studentEmail: r.email,
});

const SELECT_ENROLLMENT = `
  SELECT e.enrollment_id, e.class_id, e.student_id, e.status, e.enrolled_at, e.completed_at, u.full_name, u.email
    FROM class_enrollments e JOIN users u ON u.user_id = e.student_id`;

function createEnrollmentRepository(pool) {
  return {
    /**
     * Ghi danh trong MỘT transaction, khóa dòng lớp (FOR UPDATE) trước khi đếm sĩ số.
     * Nếu không khóa, hai request đồng thời có thể cùng thấy "còn 1 chỗ" và cùng ghi danh => vượt capacity.
     * Học viên từng rút (withdrawn) được kích hoạt lại thay vì tạo dòng mới (unique class_id + student_id).
     * Trả về: 'created' | 'reactivated' | 'already_enrolled' | 'full'
     */
    async enroll({ classId, studentId, enrolledBy, now }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[cls]] = await conn.execute('SELECT capacity FROM classes WHERE class_id = ? FOR UPDATE', [classId]);
        const [existing] = await conn.execute(
          'SELECT enrollment_id, status FROM class_enrollments WHERE class_id = ? AND student_id = ? FOR UPDATE', [classId, studentId]);
        if (existing[0] && existing[0].status !== 'withdrawn') { await conn.rollback(); return 'already_enrolled'; }

        if (cls.capacity !== null) {
          const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM class_enrollments WHERE class_id = ? AND status = 'active'", [classId]);
          if (Number(n) >= cls.capacity) { await conn.rollback(); return 'full'; }
        }
        let result;
        if (existing[0]) {
          await conn.execute(
            "UPDATE class_enrollments SET status = 'active', enrolled_by = ?, enrolled_at = ?, completed_at = NULL WHERE enrollment_id = ?",
            [enrolledBy, now, existing[0].enrollment_id]);
          result = 'reactivated';
        } else {
          await conn.execute('INSERT INTO class_enrollments (class_id, student_id, enrolled_by, enrolled_at) VALUES (?, ?, ?, ?)',
            [classId, studentId, enrolledBy, now]);
          result = 'created';
        }
        await conn.commit();
        return result;
      } catch (err) {
        await conn.rollback();
        return rethrowDbError(err);
      } finally { conn.release(); }
    },

    async findById(enrollmentId) {
      const [rows] = await pool.execute(`${SELECT_ENROLLMENT} WHERE e.enrollment_id = ?`, [enrollmentId]);
      return mapEnrollment(rows[0]) ?? null;
    },
    async findByClassAndStudent(classId, studentId) {
      const [rows] = await pool.execute(`${SELECT_ENROLLMENT} WHERE e.class_id = ? AND e.student_id = ?`, [classId, studentId]);
      return mapEnrollment(rows[0]) ?? null;
    },

    async listByClass({ classId, status, page, pageSize }) {
      const where = ['e.class_id = ?']; const params = [classId];
      if (status) { where.push('e.status = ?'); params.push(status); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM class_enrollments e ${clause}`, params);
      const [rows] = await pool.query(`${SELECT_ENROLLMENT} ${clause} ORDER BY u.full_name LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapEnrollment), total: Number(total) };
    },

    async listExamCandidates({ classId, page, pageSize }) {
      const from = `FROM class_enrollments e
        JOIN users u ON u.user_id = e.student_id
        JOIN roles r ON r.role_id = u.role_id
        WHERE e.class_id = ? AND e.status = 'active' AND r.code = 'student'`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from}`, [classId]);
      const [rows] = await pool.query(
        `SELECT e.student_id, u.full_name, DATE_FORMAT(u.date_of_birth, '%Y-%m-%d') AS date_of_birth, u.place_of_birth
         ${from} ORDER BY u.full_name, e.student_id LIMIT ? OFFSET ?`,
        [classId, pageSize, (page - 1) * pageSize]);
      return {
        rows: rows.map((u) => ({
          id: Number(u.student_id), fullName: u.full_name, dateOfBirth: u.date_of_birth, placeOfBirth: u.place_of_birth,
        })),
        total: Number(total),
      };
    },

    async updateStatus(enrollmentId, status, completedAt) {
      await pool.execute('UPDATE class_enrollments SET status = ?, completed_at = ? WHERE enrollment_id = ?', [status, completedAt ?? null, enrollmentId]);
      return this.findById(enrollmentId);
    },

    // Học viên có ghi danh còn hiệu lực (active/completed) trong lớp này không?
    async hasViewingEnrollment(classId, studentId) {
      const [rows] = await pool.execute(
        "SELECT 1 FROM class_enrollments WHERE class_id = ? AND student_id = ? AND status IN ('active','completed') LIMIT 1", [classId, studentId]);
      return rows.length > 0;
    },
    // Các ghi danh của học viên trong những lớp (chưa archived) thuộc một khóa học.
    async viewingEnrollmentsForCourse(studentId, courseId) {
      const [rows] = await pool.execute(
        `SELECT e.enrollment_id, e.class_id FROM class_enrollments e JOIN classes cl ON cl.class_id = e.class_id
          WHERE e.student_id = ? AND cl.course_id = ? AND cl.status <> 'archived' AND e.status IN ('active','completed')
          ORDER BY e.enrollment_id`, [studentId, courseId]);
      return rows.map((r) => ({ enrollmentId: Number(r.enrollment_id), classId: Number(r.class_id) }));
    },
  };
}

module.exports = { createEnrollmentRepository };
