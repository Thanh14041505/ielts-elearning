'use strict';

// Audit cho thao tác nhạy cảm. details KHÔNG được chứa mật khẩu, token, đáp án.
function createAuditRepository(pool) {
  return {
    async record({ actorId, action, entityType, entityId, details, requestId }) {
      await pool.execute(
        'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, request_id) VALUES (?, ?, ?, ?, ?, ?)',
        [actorId ?? null, action, entityType, entityId ?? null, details ? JSON.stringify(details) : null, requestId ?? null],
      );
    },
  };
}

module.exports = { createAuditRepository };
