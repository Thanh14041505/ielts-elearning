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
  };
}

module.exports = { createLoginEventRepository };
