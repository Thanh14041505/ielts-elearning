'use strict';
/**
 * Nạp ngân hàng câu hỏi DEMO từ JSON vào DB (an toàn khi chạy lại: upsert theo external_id).
 *
 *   npm run seed:demo-questions                      # nạp demo-data/question_bank_demo.json
 *   npm run seed:demo-questions -- --dry-run         # chỉ kiểm tra dữ liệu, không ghi DB
 *   npm run seed:demo-questions -- --audio-dir ./audio   # thư mục chứa listening-campus-services.mp3
 *   npm run seed:demo-questions -- --file duong/dan.json
 *
 * Quy trình: (1) kiểm tra TOÀN BỘ dữ liệu theo schema từng dạng câu hỏi, có lỗi thì dừng, chưa ghi gì;
 * (2) mỗi nhóm câu hỏi được ghi trong một transaction; (3) audio (nếu có file) đi qua file service
 * nên được kiểm tra loại tệp/magic bytes như mọi tệp tải lên.
 * Cần Admin đã tồn tại (npm run seed:admin) để làm người tạo; đọc ADMIN_EMAIL từ .env.
 * LƯU Ý: chạy lại sẽ GHI ĐÈ nội dung của các câu demo bằng nội dung trong file JSON.
 */
require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadConfig } = require('../src/config/env');
const { createPool } = require('../src/config/db');
const { createLogger } = require('../src/utils/logger');
const { createUserRepository } = require('../src/repositories/userRepository');
const { createFileRepository } = require('../src/repositories/fileRepository');
const { createCourseRepository } = require('../src/repositories/courseRepository');
const { createAuditRepository } = require('../src/repositories/auditRepository');
const { createQuestionBankRepository } = require('../src/repositories/questionBankRepository');
const { createLocalStorage } = require('../src/modules/files/localStorage');
const { createFileService } = require('../src/services/fileService');
const { planDemoImport, runDemoImport } = require('../src/modules/questionBank/demoImport');

function parseArgs(argv) {
  const args = { file: path.join(__dirname, '..', 'demo-data', 'question_bank_demo.json'), audioDir: null, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--file') args.file = path.resolve(argv[++i]);
    else if (argv[i] === '--audio-dir') args.audioDir = path.resolve(argv[++i]);
    else if (argv[i] === '--dry-run') args.dryRun = true;
    else throw new Error(`Tham số không hợp lệ: ${argv[i]}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = JSON.parse(await fs.readFile(args.file, 'utf8'));
  const plan = planDemoImport(data);
  const total = plan.sets.reduce((n, s) => n + s.questions.length, 0);

  if (plan.errors.length) {
    console.error(`Dữ liệu có ${plan.errors.length} lỗi, KHÔNG ghi gì vào DB:`);
    for (const e of plan.errors) console.error(`  - ${e.where}: ${e.message}`);
    process.exit(1);
  }
  console.log(`Dữ liệu hợp lệ: ${plan.sets.length} nhóm, ${total} câu hỏi.`);
  if (args.dryRun) { console.log('--dry-run: không ghi DB.'); return; }

  const config = loadConfig();
  const logger = createLogger({ level: 'warn' });
  const pool = createPool(config.db);
  try {
    const userRepo = createUserRepository(pool);
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const admin = adminEmail ? await userRepo.findByEmail(adminEmail) : null;
    if (!admin || admin.roleCode !== 'admin') throw new Error('Cần ADMIN_EMAIL trỏ tới tài khoản Admin đã tồn tại (chạy npm run seed:admin trước).');

    const storage = createLocalStorage({ rootDir: config.upload.dir });
    await storage.init();
    const fileRepo = createFileRepository(pool);
    // Audio đi qua file service để được kiểm tra loại tệp/nội dung như mọi tệp tải lên.
    const fileService = createFileService({
      fileRepo, courseRepo: createCourseRepository(pool), userRepo, auditRepo: createAuditRepository(pool),
      access: null, storage, config, logger,
    });
    const actor = { userId: admin.userId, role: 'admin' };

    const audioFor = async (asset) => {
      if (!args.audioDir) return null;
      const src = path.join(args.audioDir, path.basename(asset));
      try { await fs.access(src); } catch { return null; }
      const tmp = path.join(storage.tmpDir, crypto.randomUUID());
      await fs.copyFile(src, tmp); // fileService.upload di chuyển tệp tạm nên phải sao chép, không động vào bản gốc
      const f = await fileService.upload(actor, { tmpPath: tmp, originalName: path.basename(asset), purpose: 'listening_audio' });
      await fileRepo.setAccessLevel(f.id, 'class');
      return f.id;
    };

    const summary = await runDemoImport(plan, { qbRepo: createQuestionBankRepository(pool), createdBy: admin.userId, audioFor, logger: console });
    console.log(`Xong: ${summary.groups} nhóm, tạo ${summary.questionsCreated} câu, cập nhật ${summary.questionsUpdated} câu, gắn ${summary.audioAttached} audio.`);
    for (const w of summary.warnings) console.warn(`  Cảnh báo: ${w}`);
  } finally { await pool.end(); }
}

main().catch((err) => { console.error('Không nạp được dữ liệu demo:', err.message); process.exit(1); });
