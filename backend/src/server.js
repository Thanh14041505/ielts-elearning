'use strict';
require('dotenv').config();

const { loadConfig } = require('./config/env');
const { createPool } = require('./config/db');
const { createLogger } = require('./utils/logger');
const { createApp } = require('./app');
const { buildControllers } = require('./container');
const { createUserRepository } = require('./repositories/userRepository');
const { createRefreshTokenRepository } = require('./repositories/refreshTokenRepository');
const { createLoginEventRepository } = require('./repositories/loginEventRepository');
const { createAuditRepository } = require('./repositories/auditRepository');
const { createCourseRepository } = require('./repositories/courseRepository');
const { createClassRepository } = require('./repositories/classRepository');
const { createEnrollmentRepository } = require('./repositories/enrollmentRepository');
const { createLessonRepository } = require('./repositories/lessonRepository');
const { createProgressRepository } = require('./repositories/progressRepository');
const { createFileRepository } = require('./repositories/fileRepository');
const { createQuestionBankRepository } = require('./repositories/questionBankRepository');
const { createAssessmentRepository } = require('./repositories/assessmentRepository');
const { createAttemptRepository } = require('./repositories/attemptRepository');
const { createGradingRepository } = require('./repositories/gradingRepository');
const { createAnalyticsRepository } = require('./repositories/analyticsRepository');
const { createDiscussionRepository } = require('./repositories/discussionRepository');
const { createImportJobRepository } = require('./repositories/importJobRepository');
const { createStudentImportRepository } = require('./repositories/studentImportRepository');
const { createLocalStorage } = require('./modules/files/localStorage');
const pkg = require('../package.json');

async function main() {
  // Lỗi cấu hình làm tiến trình dừng ngay (fail fast) với thông báo rõ ràng.
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel });
  const pool = createPool(config.db);

  const repos = {
    userRepo: createUserRepository(pool),
    refreshTokenRepo: createRefreshTokenRepository(pool),
    loginEventRepo: createLoginEventRepository(pool),
    auditRepo: createAuditRepository(pool),
    courseRepo: createCourseRepository(pool),
    classRepo: createClassRepository(pool),
    enrollmentRepo: createEnrollmentRepository(pool),
    lessonRepo: createLessonRepository(pool),
    progressRepo: createProgressRepository(pool),
    fileRepo: createFileRepository(pool),
    qbRepo: createQuestionBankRepository(pool),
    assessmentRepo: createAssessmentRepository(pool),
    attemptRepo: createAttemptRepository(pool),
    gradingRepo: createGradingRepository(pool),
    analyticsRepo: createAnalyticsRepository(pool),
    discussionRepo: createDiscussionRepository(pool),
    importJobRepo: createImportJobRepository(pool),
    studentImportRepo: createStudentImportRepository(pool),
  };
  // Lưu tệp cục bộ (adapter có thể thay bằng object storage sau này). Tạo thư mục tạm và dọn tệp tải dở từ lần chạy trước.
  const storage = createLocalStorage({ rootDir: config.upload.dir });
  await storage.init();
  const cleaned = await storage.cleanupTemp();
  if (cleaned) logger.info('temp_files_cleaned', { count: cleaned });

  const controllers = buildControllers({ config, logger, repos, pool, version: pkg.version, storage });
  const app = createApp({ config, logger, controllers, storage });

  const server = app.listen(config.port, () => {
    logger.info('server_started', { port: config.port, env: config.env });
  });

  // Tắt êm: ngừng nhận request mới, đợi request đang chạy xong rồi đóng pool DB.
  const shutdown = (signal) => {
    logger.info('shutdown', { signal });
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref(); // ép thoát nếu treo quá 10 giây
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  // Không dùng logger vì config có thể chưa hợp lệ.
  console.error(err.message);
  process.exit(1);
});
