'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapCourse = (r) => r && ({
  courseId: Number(r.course_id), code: r.code, title: r.title, description: r.description,
  levelLabel: r.level_label, status: r.status, publishedAt: r.published_at,
  createdBy: r.created_by === null ? null : Number(r.created_by), createdAt: r.created_at, updatedAt: r.updated_at,
});

const COLS = 'c.course_id, c.code, c.title, c.description, c.level_label, c.status, c.published_at, c.created_by, c.created_at, c.updated_at';

/**
 * scope quyết định ai thấy khóa học nào (đây là "row-level security" của danh sách):
 *  - { type: 'all' }                : Admin/Manager thấy tất cả.
 *  - { type: 'teacher', userId }    : chỉ khóa học có lớp (chưa archived) mà giáo viên được phân công.
 *  - { type: 'student', userId }    : chỉ khóa học ĐÃ publish có lớp mà học viên đang ghi danh (active/completed).
 */
function scopeClause(scope) {
  if (scope.type === 'teacher') {
    return {
      sql: `c.status <> 'archived' AND EXISTS (
              SELECT 1 FROM classes cl JOIN class_teachers ct ON ct.class_id = cl.class_id
               WHERE cl.course_id = c.course_id AND cl.status <> 'archived' AND ct.user_id = ?)`,
      params: [scope.userId],
    };
  }
  if (scope.type === 'student') {
    return {
      sql: `c.status = 'published' AND EXISTS (
              SELECT 1 FROM classes cl JOIN class_enrollments e ON e.class_id = cl.class_id
               WHERE cl.course_id = c.course_id AND cl.status <> 'archived'
                 AND e.student_id = ? AND e.status IN ('active','completed'))`,
      params: [scope.userId],
    };
  }
  return { sql: '', params: [] };
}

function createCourseRepository(pool) {
  return {
    async create({ code, title, description, levelLabel, status, publishedAt, createdBy }) {
      try {
        const [r] = await pool.execute(
          `INSERT INTO courses (code, title, description, level_label, status, published_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [code, title, description ?? null, levelLabel ?? null, status, publishedAt ?? null, createdBy],
        );
        return this.findById(r.insertId);
      } catch (err) { return rethrowDbError(err, { duplicateMessage: 'Course code already exists.' }); }
    },

    async findById(courseId) {
      const [rows] = await pool.execute(`SELECT ${COLS} FROM courses c WHERE c.course_id = ?`, [courseId]);
      return mapCourse(rows[0]) ?? null;
    },

    async list({ scope, page, pageSize, status, q }) {
      const where = [];
      const params = [];
      const sc = scopeClause(scope);
      if (sc.sql) { where.push(sc.sql); params.push(...sc.params); }
      if (status) { where.push('c.status = ?'); params.push(status); }
      if (q) {
        const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
        where.push('(c.title LIKE ? OR c.code LIKE ?)'); params.push(like, like);
      }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM courses c ${clause}`, params);
      // query() thay vì execute() cho LIMIT/OFFSET (xem ghi chú ở userRepository).
      const [rows] = await pool.query(
        `SELECT ${COLS} FROM courses c ${clause} ORDER BY c.course_id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return { rows: rows.map(mapCourse), total: Number(total) };
    },

    // Danh sách trắng cột được phép cập nhật; không bao giờ nối tên cột từ input.
    async update(courseId, fields) {
      const COLUMNS = { title: 'title', description: 'description', levelLabel: 'level_label', status: 'status', publishedAt: 'published_at' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
      if (sets.length) {
        try { await pool.execute(`UPDATE courses SET ${sets.join(', ')} WHERE course_id = ?`, [...params, courseId]); }
        catch (err) { rethrowDbError(err); }
      }
      return this.findById(courseId);
    },
  };
}

module.exports = { createCourseRepository };
