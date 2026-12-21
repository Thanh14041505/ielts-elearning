'use strict';
/**
 * Import học viên theo lô (M12 phần 2): tạo tài khoản + ghi danh trong MỘT transaction ("tất cả hoặc không gì cả").
 *
 * Khóa (ý đồ): khóa dòng user theo email, rồi khóa dòng lớp (FOR UPDATE) trước khi đếm sĩ số bằng ĐỌC CÓ KHÓA (xem ghi chú ở chỗ đếm), đúng như enrollmentRepository.enroll,
 * nên import và ghi danh thủ công đồng thời không thể làm lớp vượt capacity. Thứ tự khóa luôn là users (theo email) -> classes (theo class_id)
 * để hai lần import chồng chéo không khóa chéo nhau; nếu vẫn có deadlock/trùng khóa thì báo IMPORT_CONFLICT (người dùng thử lại).
 * Mọi QUYẾT ĐỊNH nằm ở hàm thuần decideStudentImport; ở đây chỉ đọc hiện trạng và thực thi.
 */
const { errors } = require('../utils/errors');
const { rethrowDbError } = require('../utils/dbErrors');
const { decideStudentImport } = require('../modules/importExport/studentExcel');

function createStudentImportRepository(pool) {
  return {
    /**
     * rows: các dòng đã phân tích. hashes: Map(email -> bcrypt hash) cho các tài khoản MỚI (chỉ cần khi dryRun=false).
     * Trả { errors, counts, ops } (ops có userId đã điền cho tài khoản mới sau khi ghi thật).
     */
    async importStudentBatch({ actorId, rows, hashes, enrolledAt, dryRun }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const emails = [...new Set(rows.map((r) => r.email))].sort();
        const codes = [...new Set(rows.map((r) => r.classCode).filter(Boolean))];

        const existingUsers = new Map();
        if (emails.length) {
          const [found] = await conn.query(
            // Mã vai trò bằng truy vấn con (không JOIN): `FOR UPDATE` chỉ khóa dòng users, và tránh `FOR UPDATE OF u` (chỉ MySQL 8 hiểu).
            `SELECT u.user_id, u.email, u.status, u.full_name, u.place_of_birth,
              DATE_FORMAT(u.date_of_birth, '%Y-%m-%d') AS date_of_birth, (SELECT r.code FROM roles r WHERE r.role_id = u.role_id) AS role_code FROM users u
              WHERE u.email IN (?) ORDER BY u.email FOR UPDATE`, [emails]);
          for (const u of found) {
            existingUsers.set(u.email.toLowerCase(), {
              userId: Number(u.user_id), roleCode: u.role_code, status: u.status, fullName: u.full_name,
              dateOfBirth: u.date_of_birth, placeOfBirth: u.place_of_birth,
            });
          }
        }
        const classes = new Map();
        if (codes.length) {
          const [found] = await conn.query('SELECT class_id, code, status, capacity FROM classes WHERE code IN (?) ORDER BY class_id FOR UPDATE', [codes]);
          const ids = found.map((c) => Number(c.class_id));
          const active = new Map();
          if (ids.length) {
            // ĐỌC CÓ KHÓA (FOR UPDATE), không dùng COUNT(*) thường. Lý do (bài học thật, đã gặp): câu truy vấn users ở trên có JOIN roles,
            // phần JOIN đọc roles KHÔNG khóa nên đã chốt "ảnh chụp" REPEATABLE READ của transaction TRƯỚC khi ta chờ khóa lớp. Một COUNT(*)
            // thường sau đó sẽ đọc ảnh chụp cũ, không thấy ghi danh mà import khác vừa commit trong lúc ta chờ, nên hai import đồng thời
            // cùng thấy "còn chỗ" và lớp vượt sĩ số. Đọc có khóa luôn thấy dữ liệu mới nhất đã commit. (Số dòng active <= sĩ số nên khóa nhẹ.)
            const [act] = await conn.query("SELECT class_id FROM class_enrollments WHERE class_id IN (?) AND status = 'active' FOR UPDATE", [ids]);
            for (const e of act) active.set(Number(e.class_id), (active.get(Number(e.class_id)) ?? 0) + 1);
          }
          for (const c of found) classes.set(c.code, { classId: Number(c.class_id), status: c.status, capacity: c.capacity === null ? null : Number(c.capacity), activeCount: active.get(Number(c.class_id)) ?? 0 });
        }
        const enrollments = new Map();
        const userIds = [...existingUsers.values()].map((u) => u.userId);
        const classIds = [...classes.values()].map((c) => c.classId);
        if (userIds.length && classIds.length) {
          const [found] = await conn.query('SELECT class_id, student_id, status FROM class_enrollments WHERE class_id IN (?) AND student_id IN (?) FOR UPDATE', [classIds, userIds]);
          for (const e of found) enrollments.set(`${Number(e.class_id)}:${Number(e.student_id)}`, e.status);
        }

        const plan = decideStudentImport({ rows, existingUsers, classes, enrollments });
        if (plan.errors.length || dryRun) { await conn.rollback(); return { errors: plan.errors, counts: plan.counts, ops: plan.ops }; }

        for (const op of plan.ops) {
          if (op.create) {
            const hash = hashes.get(op.email);
            // Chỉ xảy ra khi giữa hai lần gọi (chạy thử rồi ghi thật) có người tạo email này: hiếm, báo thử lại.
            if (!hash) throw errors.conflict('The set of new accounts changed during the import. Please retry.', 'IMPORT_CONFLICT');
            const [r] = await conn.execute(
              "INSERT INTO users (role_id, email, password_hash, full_name, phone, date_of_birth, place_of_birth) SELECT role_id, ?, ?, ?, ?, ?, ? FROM roles WHERE code = 'student'",
              [op.email, hash, op.fullName, op.phone, op.dateOfBirth, op.placeOfBirth]);
            op.userId = Number(r.insertId);
          }
          if (op.enroll === 'created') {
            await conn.execute('INSERT INTO class_enrollments (class_id, student_id, enrolled_by, enrolled_at) VALUES (?, ?, ?, ?)', [op.classId, op.userId, actorId, enrolledAt]);
          } else if (op.enroll === 'reactivated') {
            await conn.execute("UPDATE class_enrollments SET status = 'active', enrolled_by = ?, enrolled_at = ?, completed_at = NULL WHERE class_id = ? AND student_id = ?", [actorId, enrolledAt, op.classId, op.userId]);
          }
        }
        await conn.commit();
        return { errors: [], counts: plan.counts, ops: plan.ops };
      } catch (err) {
        await conn.rollback().catch(() => {});
        if (err?.errno === 1213 || err?.code === 'ER_LOCK_DEADLOCK' || err?.code === 'ER_DUP_ENTRY') {
          throw errors.conflict('Another import or enrollment is changing the same accounts right now. Please retry.', 'IMPORT_CONFLICT');
        }
        if (err?.status) throw err; // lỗi nghiệp vụ đã chuẩn hóa (vd IMPORT_CONFLICT ở trên)
        return rethrowDbError(err);
      } finally { conn.release(); }
    },
  };
}

module.exports = { createStudentImportRepository };
