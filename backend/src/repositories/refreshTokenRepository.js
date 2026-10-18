'use strict';

function mapToken(r) {
  if (!r) return null;
  return {
    tokenId: Number(r.token_id),
    userId: Number(r.user_id),
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
    replacedBy: r.replaced_by === null ? null : Number(r.replaced_by),
  };
}

function createRefreshTokenRepository(pool) {
  const insertSql =
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address) VALUES (?, ?, ?, ?, ?)';
  const insertParams = (t) => [t.userId, t.tokenHash, t.expiresAt, t.userAgent ?? null, t.ipAddress ?? null];

  return {
    async create(token) {
      const [result] = await pool.execute(insertSql, insertParams(token));
      return Number(result.insertId);
    },

    async findByHash(tokenHash) {
      const [rows] = await pool.execute(
        'SELECT token_id, user_id, expires_at, revoked_at, replaced_by FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
        [tokenHash],
      );
      return mapToken(rows[0]);
    },

    /**
     * Xoay vòng refresh token trong MỘT transaction: tạo token mới + thu hồi token cũ.
     * Điều kiện "revoked_at IS NULL" đảm bảo nếu hai request cùng dùng một token cũ,
     * chỉ một request thắng; request còn lại nhận null (service coi là không hợp lệ).
     */
    async rotate({ oldTokenId, revokedAt, next }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [revoke] = await conn.execute(
          'UPDATE refresh_tokens SET revoked_at = ? WHERE token_id = ? AND revoked_at IS NULL',
          [revokedAt, oldTokenId],
        );
        if (revoke.affectedRows === 0) {
          await conn.rollback();
          return null;
        }
        const [ins] = await conn.execute(insertSql, insertParams(next));
        await conn.execute('UPDATE refresh_tokens SET replaced_by = ? WHERE token_id = ?', [ins.insertId, oldTokenId]);
        await conn.commit();
        return Number(ins.insertId);
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },

    async revokeByHash(tokenHash, at) {
      await pool.execute('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', [at, tokenHash]);
    },

    async revokeAllForUser(userId, at) {
      await pool.execute('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [at, userId]);
    },
  };
}

module.exports = { createRefreshTokenRepository };
