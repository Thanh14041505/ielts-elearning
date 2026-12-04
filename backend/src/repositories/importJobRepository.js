'use strict';
/**
 * Lịch sử các lần import (bảng `import_jobs`, M12). Mỗi lần import ghi MỘT dòng kết quả: thành công (completed) hoặc bị từ chối
 * vì dữ liệu sai (failed, kèm báo cáo lỗi theo dòng; khi đó không có gì được ghi vào ngân hàng câu hỏi).
 * `error_report_json` = { errors: [...tối đa N lỗi đầu], totalErrors, summary }.
 */
const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const map = (r) => r && ({
  jobId: Number(r.job_id), jobType: r.job_type, fileId: r.file_id === null ? null : Number(r.file_id), status: r.status,
  totalRows: Number(r.total_rows), successRows: Number(r.success_rows), report: parseJson(r.error_report_json), createdBy: Number(r.created_by), createdAt: r.created_at,
});

function createImportJobRepository(pool) {
  return {
    async create({ jobType, fileId, status, totalRows, successRows, report, createdBy, createdAt }) {
      const [r] = await pool.execute(
        'INSERT INTO import_jobs (job_type, file_id, status, total_rows, success_rows, error_report_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [jobType, fileId, status, totalRows, successRows, report == null ? null : JSON.stringify(report), createdBy, createdAt]);
      return this.findById(Number(r.insertId));
    },
    async findById(jobId) {
      const [rows] = await pool.execute('SELECT * FROM import_jobs WHERE job_id = ?', [jobId]);
      return map(rows[0]) ?? null;
    },
    // createdBy = null: mọi người (Admin). Mới nhất trước.
    async list({ createdBy, jobType, page, pageSize }) {
      const where = []; const params = [];
      if (createdBy) { where.push('created_by = ?'); params.push(createdBy); }
      if (jobType) { where.push('job_type = ?'); params.push(jobType); }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM import_jobs ${clause}`, params);
      const [rows] = await pool.query(`SELECT * FROM import_jobs ${clause} ORDER BY job_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(map), total: Number(total) };
    },
  };
}

module.exports = { createImportJobRepository };
