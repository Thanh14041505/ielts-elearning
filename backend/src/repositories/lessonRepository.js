'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapLesson = (r) => r && ({
  lessonId: Number(r.lesson_id), courseId: Number(r.course_id), title: r.title, description: r.description, content: r.content,
  position: r.position, estimatedMinutes: r.estimated_minutes, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
});
const mapResource = (r) => r && ({
  resourceId: Number(r.resource_id), lessonId: Number(r.lesson_id), resourceType: r.resource_type, title: r.title,
  externalUrl: r.external_url, position: r.position,
});

const LESSON_COLS = 'lesson_id, course_id, title, description, content, position, estimated_minutes, status, created_at, updated_at';

function createLessonRepository(pool) {
  return {
    async nextPosition(courseId) {
      const [[row]] = await pool.execute('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM lessons WHERE course_id = ?', [courseId]);
      return Number(row.next);
    },

    async create(l) {
      const [r] = await pool.execute(
        `INSERT INTO lessons (course_id, title, description, content, position, estimated_minutes, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [l.courseId, l.title, l.description ?? null, l.content ?? null, l.position, l.estimatedMinutes ?? null, l.status, l.createdBy]);
      return this.findById(r.insertId);
    },

    async findById(lessonId) {
      const [rows] = await pool.execute(`SELECT ${LESSON_COLS} FROM lessons WHERE lesson_id = ?`, [lessonId]);
      return mapLesson(rows[0]) ?? null;
    },

    // onlyPublished=true cho học viên: họ không bao giờ thấy bài nháp/lưu trữ.
    async listByCourse(courseId, { onlyPublished }) {
      const [rows] = await pool.execute(
        `SELECT ${LESSON_COLS} FROM lessons WHERE course_id = ? ${onlyPublished ? "AND status = 'published'" : "AND status <> 'archived'"}
          ORDER BY position, lesson_id`, [courseId]);
      return rows.map(mapLesson);
    },

    async update(lessonId, fields) {
      const COLUMNS = { title: 'title', description: 'description', content: 'content', position: 'position', estimatedMinutes: 'estimated_minutes', status: 'status' };
      const sets = []; const params = [];
      for (const [k, v] of Object.entries(fields)) if (COLUMNS[k]) { sets.push(`${COLUMNS[k]} = ?`); params.push(v); }
      if (sets.length) await pool.execute(`UPDATE lessons SET ${sets.join(', ')} WHERE lesson_id = ?`, [...params, lessonId]);
      return this.findById(lessonId);
    },

    // ----- Tài nguyên (hiện chỉ link ngoài; tệp upload sẽ có khi làm file service) -----
    async addResource({ lessonId, resourceType, title, externalUrl, position }) {
      try {
        const [r] = await pool.execute(
          'INSERT INTO lesson_resources (lesson_id, resource_type, title, external_url, position) VALUES (?, ?, ?, ?, ?)',
          [lessonId, resourceType, title, externalUrl, position]);
        const [rows] = await pool.execute('SELECT * FROM lesson_resources WHERE resource_id = ?', [r.insertId]);
        return mapResource(rows[0]);
      } catch (err) { return rethrowDbError(err); }
    },
    async listResources(lessonId) {
      const [rows] = await pool.execute('SELECT * FROM lesson_resources WHERE lesson_id = ? ORDER BY position, resource_id', [lessonId]);
      return rows.map(mapResource);
    },
    async nextResourcePosition(lessonId) {
      const [[row]] = await pool.execute('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM lesson_resources WHERE lesson_id = ?', [lessonId]);
      return Number(row.next);
    },
    async deleteResource(lessonId, resourceId) {
      const [r] = await pool.execute('DELETE FROM lesson_resources WHERE lesson_id = ? AND resource_id = ?', [lessonId, resourceId]);
      return r.affectedRows > 0;
    },
  };
}

module.exports = { createLessonRepository };
