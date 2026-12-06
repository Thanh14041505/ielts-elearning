'use strict';

// Ghi nhật ký đăng nhập (AUTH-05). Tuyệt đối không nhận/ghi mật khẩu hoặc token.
function createLoginEventRepository(pool) {
  return {
    async record({ userId, emailAttempted, success, failureReason, ipAddress, userAgent }) {
      await pool.execute(
        `INSERT INTO login_events (user_id, email_attempted, success, failure_reason, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId ?? null, emailAttempted, success ? 1 : 0, failureReason ?? null, ipAddress ?? null, userAgent ?? null],
      );
    },

    // Nhật ký của MỘT tài khoản (gồm cả lần đăng nhập thất bại gắn với tài khoản đó), mới nhất trước. success: true|false|undefined.
    async listByUser({ userId, success, page, pageSize }) {
      const where = ['user_id = ?']; const params = [userId];
      if (success !== undefined) { where.push('success = ?'); params.push(success ? 1 : 0); }
      const clause = `WHERE ${where.join(' AND ')}`;
      const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM login_events ${clause}`, params);
      const [rows] = await pool.query(`SELECT * FROM login_events ${clause} ORDER BY event_id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
      return {
        total: Number(total),
        rows: rows.map((r) => ({ eventId: Number(r.event_id), userId: Number(r.user_id), emailAttempted: r.email_attempted, success: r.success === 1, failureReason: r.failure_reason, ipAddress: r.ip_address, userAgent: r.user_agent, createdAt: r.created_at })),
      };
    },
  };
}

module.exports = { createLoginEventRepository };
