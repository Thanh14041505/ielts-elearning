'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapClass = (r) => r && ({
  classId: Number(r.class_id), courseId: Number(r.course_id), courseTitle: r.course_title, courseStatus: r.course_status, code: r.code, name: r.name,
  description: r.description, scheduleText: r.schedule_text, startDate: r.start_date, endDate: r.end_date,
  capacity: r.capacity, status: r.status, activeStudentCount: Number(r.active_student_count),
  createdAt: r.created_at, updatedAt: r.updated_at,
});

const SELECT_CLASS = `
  SELECT cl.class_id, cl.course_id, co.title AS course_title, co.status AS course_status, cl.code, cl.name, cl.description, cl.schedule_text,
         cl.start_date, cl.end_date, cl.capacity, cl.status, cl.created_at, cl.updated_at,
         (SELECT COUNT(*) FROM class_enrollments e WHERE e.class_id = cl.class_id AND e.status = 'active') AS active_student_count
    FROM classes cl JOIN courses co ON co.course_id = cl.course_id`;

// Phạm vi nhìn thấy lớp theo vai trò (xem courseRepository để so sánh).
function scopeClause(scope) {
  if (scope.type === 'teacher') {
    return { sql: `cl.status <> 'archived' AND EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.class_id = cl.class_id AND ct.user_id = ?)`, params: [scope.userId] };
  }
  if (scope.type === 'student') {
    return {
      sql: `cl.status <> 'archived' AND co.status = 'published' AND EXISTS (
              SELECT 1 FROM class_enrollments e WHERE e.class_id = cl.class_id AND e.student_id = ? AND e.status IN ('active','completed'))`,
      params: [scope.userId],
    };
  }
  return { sql: '', params: [] };
}

function createClassRepository(pool) {
  return {
    async create(c) {
      try {
        const [r] = await pool.execute(
          `INSERT INTO classes (course_id, code, name, description, schedule_text, start_date, end_date, capacity, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [c.courseId, c.code, c.name, c.description ?? null, c.scheduleText ?? null, c.startDate ?? null, c.endDate ?? null, c.capacity ?? null, c.status, c.createdBy],
        );
        return this.findById(r.insertId);
      } catch (err) { return rethrowDbError(err, { duplicateMessage: 'Class code already exists.' }); }
    },

    async findById(classId) {
      const [rows] = await pool.execute(`${SELECT_CLASS} WHERE cl.class_id = ?`, [classId]);
      return mapClass(rows[0]) ?? null;
    },

    async list({ scope, page, pageSize, status, courseId, q }) {
      const where = []; const params = [];
      const sc = scopeClause(scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (status) { where.push('cl.status = ?'); params.push(status); }
      if (courseId) { where.push('cl.course_id = ?'); params.push(courseId); }
      if (q) {
        const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
        where.push('(cl.name LIKE ? OR cl.code LIKE ?)'); params.push(like, like);
      }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const [[{ total }]] = await pool.execute(
        `SELECT COUNT(*) AS total FROM classes cl JOIN courses co ON co.course_id = cl.course_id ${clause}`, params);
      const [rows] = await pool.query(`${SELECT_CLASS} ${clause} ORDER BY cl.class_id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapClass), total: Number(total) };
    },

    // courseId và code không được đổi sau khi tạo (đổi khóa học của lớp đã có tiến độ sẽ làm sai dữ liệu).
    async update(classId, fields) {
      const COLUMNS = { name: 'name', description: 'description', scheduleText: 'schedule_text', startDate: 'start_date', endDate: 'end_date', capacity: 'capacity', status: 'status' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
      if (sets.length) {
        try { await pool.execute(`UPDATE classes SET ${sets.join(', ')} WHERE class_id = ?`, [...params, classId]); }
        catch (err) { rethrowDbError(err); }
      }
      return this.findById(classId);
    },

    // ----- Giáo viên được phân công -----
    async addTeacher(classId, teacherId, assignedBy) {
      try {
        await pool.execute('INSERT INTO class_teachers (class_id, user_id, assigned_by) VALUES (?, ?, ?)', [classId, teacherId, assignedBy]);
      } catch (err) { rethrowDbError(err, { duplicateMessage: 'Teacher is already assigned to this class.' }); }
    },
    async removeTeacher(classId, teacherId) {
      const [r] = await pool.execute('DELETE FROM class_teachers WHERE class_id = ? AND user_id = ?', [classId, teacherId]);
      return r.affectedRows > 0;
    },
    async listTeachers(classId) {
      const [rows] = await pool.execute(
        `SELECT u.user_id, u.full_name FROM class_teachers ct JOIN users u ON u.user_id = ct.user_id WHERE ct.class_id = ? ORDER BY u.full_name`, [classId]);
      return rows.map((r) => ({ userId: Number(r.user_id), fullName: r.full_name }));
    },
    async isTeacherOfClass(userId, classId) {
      const [rows] = await pool.execute('SELECT 1 FROM class_teachers WHERE class_id = ? AND user_id = ? LIMIT 1', [classId, userId]);
      return rows.length > 0;
    },
    // Giáo viên có dạy ít nhất một lớp (chưa archived) thuộc khóa học này không?
    async teachesCourse(userId, courseId) {
      const [rows] = await pool.execute(
        `SELECT 1 FROM classes cl JOIN class_teachers ct ON ct.class_id = cl.class_id
          WHERE cl.course_id = ? AND ct.user_id = ? AND cl.status <> 'archived' LIMIT 1`, [courseId, userId]);
      return rows.length > 0;
    },
  };
}

module.exports = { createClassRepository };
