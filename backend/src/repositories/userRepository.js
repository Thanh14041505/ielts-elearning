'use strict';
const { usernameId } = require('../utils/studentIdentity');
const { errors } = require('../utils/errors');

// Chuyển dòng SQL (snake_case) sang object domain (camelCase). Hash mật khẩu chỉ nằm trong object này,
// service/DTO có trách nhiệm không bao giờ đưa nó ra response.
function mapUser(r) {
  if (!r) return null;
  return {
    userId: Number(r.user_id),
    roleCode: r.role_code,
    email: r.email,
    passwordHash: r.password_hash,
    fullName: r.full_name,
    phone: r.phone,
    dateOfBirth: r.date_of_birth,
    placeOfBirth: r.place_of_birth,
    status: r.status,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const SELECT_USER = `
  SELECT u.user_id, r.code AS role_code, u.email, u.password_hash, u.full_name, u.phone,
         DATE_FORMAT(u.date_of_birth, '%Y-%m-%d') AS date_of_birth, u.place_of_birth,
         u.status, u.last_login_at, u.created_at, u.updated_at
    FROM users u
    JOIN roles r ON r.role_id = u.role_id`;

function createUserRepository(pool) {
  return {
    async findByEmail(email) {
      const [rows] = await pool.execute(`${SELECT_USER} WHERE u.email = ? LIMIT 1`, [email]);
      return mapUser(rows[0]);
    },

    async findById(userId) {
      const [rows] = await pool.execute(`${SELECT_USER} WHERE u.user_id = ? LIMIT 1`, [userId]);
      return mapUser(rows[0]);
    },

    /**
     * Tạo user với vai trò theo MÃ (code), tra role_id ngay trong SQL.
     * Client không bao giờ cung cấp role_id; mã vai trò do service quyết định.
     */
    async createWithRole({ email, passwordHash, fullName, phone, roleCode, dateOfBirth, placeOfBirth }) {
      try {
        const [result] = await pool.execute(
          `INSERT INTO users (role_id, email, password_hash, full_name, phone, date_of_birth, place_of_birth)
           SELECT role_id, ?, ?, ?, ?, ?, ? FROM roles WHERE code = ?`,
          [email, passwordHash, fullName, phone ?? null, dateOfBirth ?? null, placeOfBirth ?? null, roleCode],
        );
        // 0 dòng được chèn nghĩa là mã vai trò không tồn tại (DB chưa chạy script seed 03).
        if (result.affectedRows === 0) throw new Error(`Role '${roleCode}' not found; run sql/03_seed_reference_data.sql`);
        return this.findById(result.insertId);
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw errors.conflict('Email is already registered.');
        throw err;
      }
    },

    async list({ page, pageSize, roleCode, status, q }) {
      const where = [];
      const params = [];
      if (roleCode) { where.push('r.code = ?'); params.push(roleCode); }
      if (status) { where.push('u.status = ?'); params.push(status); }
      if (q) {
        // Escape ký tự đại diện LIKE để người dùng gõ % hoặc _ không biến thành wildcard.
        const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
        const id = usernameId(q.toLowerCase());
        where.push(id ? "(u.email LIKE ? OR u.full_name LIKE ? OR (r.code = 'student' AND u.user_id = ?))"
          : '(u.email LIKE ? OR u.full_name LIKE ?)');
        params.push(like, like);
        if (id) params.push(id);
      }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const [[{ total }]] = await pool.execute(
        `SELECT COUNT(*) AS total FROM users u JOIN roles r ON r.role_id = u.role_id ${clause}`,
        params,
      );
      // Dùng query() (mysql2 tự escape tham số) cho LIMIT/OFFSET vì execute() với LIMIT ? dễ lỗi
      // "Incorrect arguments to mysqld_stmt_execute" trên một số bản MySQL 8. page/pageSize đã được Zod ép về số nguyên.
      const [rows] = await pool.query(
        `${SELECT_USER} ${clause} ORDER BY u.user_id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return { rows: rows.map(mapUser), total: Number(total) };
    },

    // Chỉ cho phép cập nhật các cột nằm trong danh sách trắng dưới đây (không nối tên cột từ input).
    async update(userId, fields) {
      const COLUMNS = { fullName: 'full_name', phone: 'phone', email: 'email', status: 'status', dateOfBirth: 'date_of_birth', placeOfBirth: 'place_of_birth' };
      const sets = [];
      const params = [];
      for (const [key, value] of Object.entries(fields)) {
        if (key === 'roleCode') {
          sets.push('role_id = (SELECT role_id FROM roles WHERE code = ?)');
          params.push(value);
        } else if (COLUMNS[key]) {
          sets.push(`${COLUMNS[key]} = ?`);
          params.push(value);
        }
      }
      if (!sets.length) return this.findById(userId);
      try {
        await pool.execute(`UPDATE users SET ${sets.join(', ')} WHERE user_id = ?`, [...params, userId]);
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw errors.conflict('Email is already registered.');
        throw err;
      }
      return this.findById(userId);
    },

    // Chỉ đổi hash mật khẩu. Tách riêng khỏi update() để hash không bao giờ đi qua danh sách cột "hồ sơ"
    // (update() nhận field từ API; mật khẩu chỉ được đổi qua hai luồng có kiểm soát: đổi mật khẩu / Admin đặt lại).
    async updatePasswordHash(userId, passwordHash) {
      await pool.execute('UPDATE users SET password_hash = ? WHERE user_id = ?', [passwordHash, userId]);
    },

    async touchLastLogin(userId, at) {
      await pool.execute('UPDATE users SET last_login_at = ? WHERE user_id = ?', [at, userId]);
    },
  };
}

module.exports = { createUserRepository };
