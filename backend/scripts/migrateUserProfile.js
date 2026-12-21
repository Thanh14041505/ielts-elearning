'use strict';

// Nâng cấp tại chỗ DB cũ bằng đúng migration D1. Chạy từ thư mục backend.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const migration = path.join(__dirname, '..', '..', 'sql', '05_migration_post_review_user_profile.sql');

async function readProfileState(conn) {
  const [[table]] = await conn.execute(
    `SELECT TABLE_COLLATION AS tableCollation FROM information_schema.tables
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND TABLE_TYPE = 'BASE TABLE'`,
  );
  if (!table) throw new Error('Database đích chưa có bảng users.');

  const [columns] = await conn.execute(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS isNullable,
            COLUMN_DEFAULT AS defaultValue, COLLATION_NAME AS collation
     FROM information_schema.columns
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
       AND COLUMN_NAME IN ('date_of_birth', 'place_of_birth')`,
  );
  if (columns.length === 0) return 'missing';

  const expected = { date_of_birth: ['date', null], place_of_birth: ['varchar(200)', table.tableCollation] };
  const matches = columns.length === 2 && columns.every(({ name, type, isNullable, defaultValue, collation }) => {
    const [expectedType, expectedCollation] = expected[name] ?? [];
    const hasNullDefault = defaultValue === null || defaultValue === 'NULL';
    return type === expectedType && collation === expectedCollation && isNullable === 'YES' && hasNullDefault;
  });
  if (!matches) {
    throw new Error('Schema hồ sơ đã có một phần hoặc khác định nghĩa D1. Kiểm tra bảng users trước khi tiếp tục.');
  }
  return 'ready';
}

async function main() {
  const [target, option, ...extra] = process.argv.slice(2);
  if (!target || (option && option !== '--apply') || extra.length) {
    throw new Error('Cách dùng: npm run db:migrate:profile -- <DB_NAME> [--apply]');
  }
  if (target !== process.env.DB_NAME) {
    throw new Error('Tên database trong lệnh phải trùng DB_NAME của backend.');
  }

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: target,
    charset: 'utf8mb4',
  });
  try {
    const [[{ selected }]] = await conn.query('SELECT DATABASE() AS selected');
    if (selected !== target) throw new Error('Kết nối MySQL đang chọn database khác đích yêu cầu.');

    if (await readProfileState(conn) === 'ready') {
      console.log(`Database "${target}" đã có đủ hai cột hồ sơ. Bỏ qua migration.`);
      return;
    }

    const [[{ collision }]] = await conn.execute(
      'SELECT EXISTS(SELECT 1 FROM users WHERE email LIKE ?) AS collision',
      ['%@accounts.invalid'],
    );
    if (Number(collision) === 1) {
      throw new Error('Database có sẵn email thuộc miền @accounts.invalid. Kiểm tra dữ liệu trước khi nâng cấp.');
    }

    if (!option) {
      console.log(`Database "${target}" thiếu cả hai cột hồ sơ. Sau khi sao lưu, chạy lại lệnh với --apply.`);
      return;
    }

    try {
      await conn.query(fs.readFileSync(migration, 'utf8'));
    } catch (error) {
      // Có thể một người vận hành vừa áp dụng đúng migration này trên cùng DB.
      if (error.code !== 'ER_DUP_FIELDNAME' || await readProfileState(conn) !== 'ready') throw error;
    }
    if (await readProfileState(conn) !== 'ready') throw new Error('Kiểm tra sau migration chưa xác nhận được đủ hai cột.');
    console.log(`Database "${target}" đã sẵn sàng với hai cột hồ sơ nullable.`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`Migration D1 dừng: ${err.message}`);
  process.exitCode = 1;
});
