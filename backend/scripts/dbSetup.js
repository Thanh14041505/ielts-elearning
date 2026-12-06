'use strict';
/**
 * Dựng database KHÔNG cần cài CLI `mysql` (hữu ích trên Windows): đọc sql/01..03 và chạy bằng chính driver mysql2 của dự án.
 *
 * Cách dùng (từ backend/, đã có .env với DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME):
 *   npm run db:setup                      # dựng DB_NAME (từ chối nếu DB đã có bảng, để không xóa nhầm dữ liệu)
 *   npm run db:setup -- --with-test       # dựng thêm DB test `<DB_NAME>_test` (dùng cho npm run test:integration)
 *   npm run db:setup -- --drop            # XÓA rồi dựng lại (mất toàn bộ dữ liệu); tự từ chối nếu tên DB không chứa "test"
 *                                         # trừ khi đặt thêm ALLOW_DROP=1
 * Ý đồ an toàn: mặc định KHÔNG bao giờ ghi đè DB đã có dữ liệu; xóa là hành động phải yêu cầu rõ ràng.
 */
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const SQL_DIR = path.join(__dirname, '..', '..', 'sql');
const SOURCE_NAME = 'ielts_elearning'; // tên DB viết cứng trong các file sql/*.sql

async function buildOne(conn, name, { drop }) {
  const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?', [name]);
  if (Number(n) > 0 && !drop) throw new Error(`Database \`${name}\` đã có ${n} bảng. Dùng --drop nếu thật sự muốn xóa và dựng lại.`);
  if (drop) {
    if (!/test/i.test(name) && process.env.ALLOW_DROP !== '1') throw new Error(`Từ chối xóa \`${name}\` (tên không chứa "test"). Đặt ALLOW_DROP=1 nếu bạn chắc chắn.`);
    await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
  }
  for (const file of ['01_create_database.sql', '02_schema.sql', '03_seed_reference_data.sql']) {
    // Đổi tên DB trong script bằng tên đích (giống with-mysql.sh); các script chỉ nhắc tên này ở CREATE DATABASE/USE.
    const sql = fs.readFileSync(path.join(SQL_DIR, file), 'utf8').split(SOURCE_NAME).join(name);
    await conn.query(sql);
  }
  const [[{ t }]] = await conn.query('SELECT COUNT(*) AS t FROM information_schema.tables WHERE table_schema = ?', [name]);
  console.log(`✔ Database \`${name}\` sẵn sàng (${t} bảng, đã nạp dữ liệu tham chiếu).`);
}

async function main() {
  const args = process.argv.slice(2);
  const name = process.env.DB_NAME || SOURCE_NAME;
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('DB_NAME chỉ được gồm chữ, số và dấu gạch dưới.');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
    multipleStatements: true, charset: 'utf8mb4',
  });
  try {
    const drop = args.includes('--drop');
    await buildOne(conn, name, { drop });
    if (args.includes('--with-test')) await buildOne(conn, `${name}_test`, { drop: true });
    console.log('Bước tiếp theo: npm run seed:admin (tạo tài khoản Admin đầu tiên).');
  } finally { await conn.end(); }
}
main().catch((err) => { console.error(`Lỗi: ${err.message}`); process.exit(1); });
