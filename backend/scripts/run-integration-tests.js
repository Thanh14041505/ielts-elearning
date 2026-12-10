'use strict';
/**
 * Chạy test trên MySQL THẬT:
 *  1. tests/integration/*.integration.js : kiểm tra riêng tầng repository (unique key, transaction, múi giờ...)
 *  2. tests/learning.test.js             : bộ test API học tập chạy lại với TEST_DB=1 (repository thật thay vì giả lập)
 * Dùng DB_* trong .env. CẢNH BÁO: test sẽ TRUNCATE các bảng nghiệp vụ, chỉ trỏ vào database TEST riêng.
 */
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dbName = process.env.DB_NAME || '';
if (!/test/i.test(dbName) && process.env.ALLOW_NON_TEST_DB !== '1') {
  console.error(`Từ chối chạy: DB_NAME="${dbName}" không chứa chữ "test". Test sẽ xóa dữ liệu; hãy dùng database test riêng (xem backend/README.md).`);
  process.exit(1);
}
const root = path.join(__dirname, '..', 'tests');
const files = [
  ...fs.readdirSync(path.join(root, 'integration')).filter((f) => f.endsWith('.integration.js')).map((f) => path.join(root, 'integration', f)),
  path.join(root, 'learning.test.js'),
  path.join(root, 'files.test.js'),
  path.join(root, 'questionBankApi.test.js'),
  path.join(root, 'assessments.test.js'),
  path.join(root, 'assessmentStructure.test.js'),
  path.join(root, 'assessmentResults.test.js'),
  path.join(root, 'questionGroupBundle.test.js'),
  path.join(root, 'attempts.test.js'),
  path.join(root, 'results.test.js'),
  path.join(root, 'questionTypesM9a.test.js'),
  path.join(root, 'essayGrading.test.js'),
  path.join(root, 'speakingGrading.test.js'),
  path.join(root, 'analytics.test.js'),
  path.join(root, 'discussions.test.js'),
  path.join(root, 'importExport.test.js'),
  path.join(root, 'importExportUnit.test.js'),
  path.join(root, 'passwordManagement.test.js'),
  path.join(root, 'studentImport.test.js'),
  path.join(root, 'maintenance.test.js'),
  path.join(root, 'multipleSelect.test.js'),
];
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', env: { ...process.env, RUN_DB_TESTS: '1', TEST_DB: '1' } });
process.exit(result.status ?? 1);
