'use strict';
/**
 * Quét và CHỐT các lượt làm bài đã quá hạn mà không có request nào chạm tới (vd học viên đóng trình duyệt).
 * Chạy: npm run attempts:finalize   (nên đặt cron/Task Scheduler mỗi 1-5 phút; chạy thừa hoặc chạy song song vẫn an toàn).
 * Không bắt buộc cho tính đúng đắn: lượt quá hạn cũng được chốt ngay khi có request chạm tới (lazy finalize),
 * lệnh này chỉ để dữ liệu (trạng thái, thời gian làm, thống kê) không bị treo ở in_progress.
 */
require('dotenv').config();
const { loadConfig } = require('../src/config/env');
const { createPool } = require('../src/config/db');
const { createAttemptRepository } = require('../src/repositories/attemptRepository');
const { createAssessmentRepository } = require('../src/repositories/assessmentRepository');
const { createAuditRepository } = require('../src/repositories/auditRepository');
const { createAttemptService } = require('../src/services/attemptService');

async function main() {
  const config = loadConfig();
  const pool = createPool(config.db);
  try {
    // Chỉ các repo mà finalizeExpired thật sự dùng; classRepo/enrollmentRepo không cần cho việc quét.
    const service = createAttemptService({
      assessmentRepo: createAssessmentRepository(pool), attemptRepo: createAttemptRepository(pool), auditRepo: createAuditRepository(pool),
      classRepo: null, enrollmentRepo: null, graceSeconds: config.attempt.autosaveGraceSeconds,
    });
    let total = 0;
    // Lặp theo lô cho tới khi hết lượt quá hạn (mỗi lô tối đa 500).
    for (;;) {
      const { scanned, finalized } = await service.finalizeExpired({ limit: 500 });
      total += finalized;
      if (scanned < 500) break;
    }
    console.log(`Đã chốt ${total} lượt làm bài quá hạn.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
