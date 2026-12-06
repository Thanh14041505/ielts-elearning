'use strict';
const request = require('supertest');
const bcrypt = require('bcryptjs');
const os = require('node:os');
const fsSync = require('node:fs');
const path = require('node:path');

const { loadConfig } = require('../../src/config/env');
const { createLogger } = require('../../src/utils/logger');
const { createApp } = require('../../src/app');
const { buildControllers } = require('../../src/container');
const { createMemoryRepos } = require('./memoryRepos');
const { createLocalStorage } = require('../../src/modules/files/localStorage');

const TEST_PASSWORD = 'Sup3r-secret-pass';

const pools = [];
// Đóng mọi pool MySQL đã mở (gọi trong hook `after` của file test) để tiến trình test thoát được.
async function closeAllPools() { await Promise.all(pools.splice(0).map((p) => p.end().catch(() => {}))); }

const REFERENCE_TABLES = ['roles', 'skills', 'topics', 'system_settings'];
const SEED_TOPIC_SLUGS = ['education', 'work-career', 'environment', 'technology', 'health', 'society-culture', 'travel-transport', 'science', 'media-communication'];

/**
 * real=true: dùng repository MySQL THẬT (DB_* trong môi trường, nên trỏ database test) thay vì bản giả lập.
 * Mục đích: chạy CÙNG bộ test API trên cả hai để chứng minh bản giả lập khớp với SQL thật.
 */
function buildRealRepos(config) {
  const { createPool } = require('../../src/config/db');
  const pool = createPool(config.db);
  pools.push(pool);
  const make = (mod, fn) => require(`../../src/repositories/${mod}`)[fn](pool);
  const repos = {
    userRepo: make('userRepository', 'createUserRepository'),
    refreshTokenRepo: make('refreshTokenRepository', 'createRefreshTokenRepository'),
    loginEventRepo: make('loginEventRepository', 'createLoginEventRepository'),
    auditRepo: make('auditRepository', 'createAuditRepository'),
    courseRepo: make('courseRepository', 'createCourseRepository'),
    classRepo: make('classRepository', 'createClassRepository'),
    enrollmentRepo: make('enrollmentRepository', 'createEnrollmentRepository'),
    lessonRepo: make('lessonRepository', 'createLessonRepository'),
    progressRepo: make('progressRepository', 'createProgressRepository'),
    fileRepo: make('fileRepository', 'createFileRepository'),
    qbRepo: make('questionBankRepository', 'createQuestionBankRepository'),
    assessmentRepo: make('assessmentRepository', 'createAssessmentRepository'),
    attemptRepo: make('attemptRepository', 'createAttemptRepository'),
    gradingRepo: make('gradingRepository', 'createGradingRepository'),
    analyticsRepo: make('analyticsRepository', 'createAnalyticsRepository'),
    discussionRepo: make('discussionRepository', 'createDiscussionRepository'),
    importJobRepo: make('importJobRepository', 'createImportJobRepository'),
    studentImportRepo: make('studentImportRepository', 'createStudentImportRepository'),
  };
  // Xóa sạch dữ liệu nghiệp vụ giữa các test, giữ lại bảng tham chiếu (roles, skills...).
  async function reset() {
    const [tables] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [config.db.database]);
    const conn = await pool.getConnection();
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const { t } of tables) if (!REFERENCE_TABLES.includes(t)) await conn.query(`TRUNCATE TABLE \`${t}\``);
      // topics là bảng tham chiếu (có seed) nhưng test có tạo thêm chủ đề: xóa phần phát sinh, giữ 9 chủ đề seed.
      await conn.query(`DELETE FROM topics WHERE slug NOT IN (${SEED_TOPIC_SLUGS.map(() => '?').join(',')})`, SEED_TOPIC_SLUGS);
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally { conn.release(); }
  }
  // Đọc audit từ DB cho test dùng chung (bản giả lập đọc từ bộ nhớ).
  async function audits() {
    const [rows] = await pool.query('SELECT actor_id, action, entity_type, entity_id, details_json FROM audit_logs ORDER BY audit_id');
    return rows.map((r) => ({ actorId: Number(r.actor_id), action: r.action, entityType: r.entity_type, entityId: r.entity_id === null ? null : Number(r.entity_id), details: r.details_json }));
  }
  return { pool, repos, reset, audits };
}

function buildTestApp({ dbOk = true, env = {}, clock, real = false } = {}) {
  const dbEnv = real
    ? Object.fromEntries(['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]))
    : {};
  const config = loadConfig({
    ...dbEnv,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123456',
    BCRYPT_ROUNDS: '4', // cost thấp để test nhanh; production dùng mặc định 12
    // Mỗi app test có thư mục lưu tệp riêng, tránh các test ảnh hưởng lẫn nhau.
    UPLOAD_DIR: fsSync.mkdtempSync(path.join(os.tmpdir(), 'ielts-uploads-')),
    AUTH_RATE_LIMIT_MAX: '1000',
    ...env,
  });
  const logger = createLogger({ level: 'silent' });
  let state; let repos; let pool; let reset; let audits;
  if (real) {
    ({ pool, repos, reset, audits } = buildRealRepos(config));
  } else {
    ({ state, repos } = createMemoryRepos());
    audits = async () => state.audits;
    // Pool giả: chỉ cần query() cho health check.
    pool = { query: async () => { if (!dbOk) throw new Error('connect ECONNREFUSED 10.0.0.5:3306 secret-host'); return [[{ 1: 1 }]]; } };
  }
  const storage = createLocalStorage({ rootDir: config.upload.dir });
  fsSync.mkdirSync(storage.tmpDir, { recursive: true });
  const controllers = buildControllers({ config, logger, repos, pool, now: clock, version: 'test', storage });
  const app = createApp({ config, logger, controllers, storage });
  return { app, state, repos, config, reset, audits, storage };
}

// Tạo user trực tiếp qua repo (bỏ qua API) để dựng sẵn Admin/Teacher cho test phân quyền.
async function seedUser(repos, { email, roleCode, status = 'active' }) {
  const user = await repos.userRepo.createWithRole({
    email, passwordHash: await bcrypt.hash(TEST_PASSWORD, 4), fullName: `User ${email}`, roleCode,
  });
  if (status !== 'active') await repos.userRepo.update(user.userId, { status });
  return user;
}

async function login(app, email, password = TEST_PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  return {
    res,
    token: res.body?.data?.accessToken,
    cookie: (res.headers['set-cookie'] || []).find((c) => c.startsWith('refresh_token=')),
  };
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

module.exports = { buildTestApp, seedUser, login, bearer, TEST_PASSWORD, request, closeAllPools };
