'use strict';
/**
 * Tạo (hoặc bỏ qua nếu đã có) tài khoản Admin đầu tiên.
 * Đọc ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_FULL_NAME từ môi trường; mật khẩu được hash bằng bcrypt
 * trước khi ghi DB. Không có mật khẩu mặc định nào được nhúng trong code hay SQL.
 *
 * Chạy: npm run seed:admin   (sau khi đã chạy 3 file SQL và cấu hình backend/.env)
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { contactEmail } = require('../src/validators/commonValidators');
const { loadConfig } = require('../src/config/env');
const { createPool } = require('../src/config/db');
const { createUserRepository } = require('../src/repositories/userRepository');

const inputSchema = z.object({
  ADMIN_EMAIL: contactEmail,
  ADMIN_PASSWORD: z.string().min(12, 'ADMIN_PASSWORD phải có ít nhất 12 ký tự').refine((v) => Buffer.byteLength(v) <= 72, 'Tối đa 72 byte'),
  ADMIN_FULL_NAME: z.string().trim().min(1).default('System Admin'),
});

async function main() {
  const config = loadConfig();
  const parsed = inputSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Thiếu hoặc sai thông tin Admin trong môi trường:');
    for (const i of parsed.error.issues) console.error(`  - ${i.path.join('.')}: ${i.message}`);
    process.exit(1);
  }
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_FULL_NAME } = parsed.data;

  const pool = createPool(config.db);
  try {
    const userRepo = createUserRepository(pool);
    if (await userRepo.findByEmail(ADMIN_EMAIL)) {
      console.log(`Tài khoản ${ADMIN_EMAIL} đã tồn tại, không thay đổi gì.`);
      return;
    }
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, config.auth.bcryptRounds);
    const user = await userRepo.createWithRole({
      email: ADMIN_EMAIL, passwordHash, fullName: ADMIN_FULL_NAME, roleCode: 'admin',
    });
    console.log(`Đã tạo Admin: ${user.email} (id=${user.userId}). Hãy xóa ADMIN_PASSWORD khỏi .env sau khi xong.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Không tạo được Admin:', err.message);
  process.exit(1);
});
