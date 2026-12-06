'use strict';
const { rethrowDbError } = require('../utils/dbErrors');

const mapFile = (r) => r && ({
  fileId: Number(r.file_id), uploadedBy: r.uploaded_by === null ? null : Number(r.uploaded_by),
  storageDriver: r.storage_driver, storageKey: r.storage_key, originalName: r.original_name, mimeType: r.mime_type,
  extension: r.extension, sizeBytes: Number(r.size_bytes), sha256: r.sha256, purpose: r.purpose,
  accessLevel: r.access_level, status: r.status, createdAt: r.created_at,
});

function createFileRepository(pool) {
  return {
    async create(f) {
      try {
        const [r] = await pool.execute(
          `INSERT INTO files (uploaded_by, storage_driver, storage_key, original_name, mime_type, extension, size_bytes, sha256, purpose, access_level, status)
           VALUES (?, 'local', ?, ?, ?, ?, ?, ?, ?, ?, 'ready')`,
          [f.uploadedBy, f.storageKey, f.originalName, f.mimeType, f.extension, f.sizeBytes, f.sha256, f.purpose, f.accessLevel]);
        return this.findById(r.insertId);
      } catch (err) { return rethrowDbError(err); }
    },

    async findById(fileId) {
      const [rows] = await pool.execute('SELECT * FROM files WHERE file_id = ?', [fileId]);
      return mapFile(rows[0]) ?? null;
    },

    // uploaderId=null: không lọc theo người tải (dùng cho Admin). Chỉ liệt kê tệp còn dùng được.
    async list({ uploaderId, purpose, page, pageSize }) {
      const where = ["status = 'ready'"]; const params = [];
      if (uploaderId !== null) { where.push('uploaded_by = ?'); params.push(uploaderId); }
      if (purpose) { where.push('purpose = ?'); params.push(purpose); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM files ${clause}`, params);
      const [rows] = await pool.query(`SELECT * FROM files ${clause} ORDER BY file_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapFile), total: Number(total) };
    },

    async setAccessLevel(fileId, level) { await pool.execute('UPDATE files SET access_level = ? WHERE file_id = ?', [level, fileId]); },
    async markDeleted(fileId) { await pool.execute("UPDATE files SET status = 'deleted' WHERE file_id = ?", [fileId]); },

    // Số nơi đang tham chiếu tệp: không cho xóa tệp còn được dùng.
    async referenceCount(fileId) {
      const [[row]] = await pool.execute(
        `SELECT (SELECT COUNT(*) FROM lesson_resources WHERE file_id = ?)
              + (SELECT COUNT(*) FROM question_groups WHERE audio_file_id = ?)
              + (SELECT COUNT(*) FROM attempt_files WHERE file_id = ?)
              + (SELECT COUNT(*) FROM import_jobs WHERE file_id = ?) AS n`, [fileId, fileId, fileId, fileId]);
      return Number(row.n);
    },

    /**
     * Tệp MỒ CÔI: còn 'ready', tạo trước `before`, và KHÔNG được gắn vào bài học / audio nhóm câu hỏi / bài nộp-nhận xét.
     * Cố ý KHÔNG tính tham chiếu từ import_jobs: tệp .xlsx import chỉ là nguồn để đọc một lần, lịch sử import chỉ cần số liệu và báo lỗi.
     * (referenceCount bên trên vẫn tính import_jobs để người dùng không xóa tay tệp của một lần import đang được tham chiếu.)
     */
    async listOrphans({ before, limit }) {
      const [rows] = await pool.query(
        `SELECT f.* FROM files f
          WHERE f.status = 'ready' AND f.created_at < ?
            AND NOT EXISTS (SELECT 1 FROM lesson_resources r WHERE r.file_id = f.file_id)
            AND NOT EXISTS (SELECT 1 FROM question_groups g WHERE g.audio_file_id = f.file_id)
            AND NOT EXISTS (SELECT 1 FROM attempt_files a WHERE a.file_id = f.file_id)
          ORDER BY f.file_id LIMIT ?`, [before, limit]);
      return rows.map(mapFile);
    },

    // Các bài học đang gắn tệp này (để quyết định học viên/giáo viên nào được xem tệp có access_level = 'class').
    async lessonContexts(fileId) {
      const [rows] = await pool.execute(
        `SELECT l.lesson_id, l.course_id, l.status FROM lesson_resources r JOIN lessons l ON l.lesson_id = r.lesson_id WHERE r.file_id = ?`, [fileId]);
      return rows.map((r) => ({ lessonId: Number(r.lesson_id), courseId: Number(r.course_id), lessonStatus: r.status }));
    },
  };
}

module.exports = { createFileRepository };
