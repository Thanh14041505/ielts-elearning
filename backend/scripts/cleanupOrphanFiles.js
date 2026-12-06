'use strict';
/**
 * Dọn tệp mồ côi. Cách dùng (từ backend/):
 *   npm run files:cleanup                       # CHỈ LIỆT KÊ (dry-run, mặc định), không xóa gì
 *   npm run files:cleanup -- --apply            # xóa thật tệp mồ côi cũ hơn 7 ngày
 *   npm run files:cleanup -- --apply --days 30  # đổi ngưỡng tuổi tệp
 * Nên đặt lịch (cron/Task Scheduler) mỗi ngày sau khi đã chạy thử dry-run vài lần và đồng ý với danh sách.
 * Chạy lặp hoặc chạy song song vẫn an toàn (xóa tệp đã mất được bỏ qua).
 */
require('dotenv').config();
const { loadConfig } = require('../src/config/env');
const { createPool } = require('../src/config/db');
const { createFileRepository } = require('../src/repositories/fileRepository');
const { createLocalStorage } = require('../src/modules/files/localStorage');
const { cleanupOrphanFiles } = require('../src/modules/files/orphanCleanup');

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const di = args.indexOf('--days');
  const olderThanDays = di >= 0 ? Number(args[di + 1]) : 7;
  const config = loadConfig();
  const pool = createPool(config.db);
  try {
    const storage = createLocalStorage({ rootDir: config.upload.dir });
    const r = await cleanupOrphanFiles({ fileRepo: createFileRepository(pool), storage, olderThanDays, dryRun: !apply });
    const mb = (r.bytes / 1024 / 1024).toFixed(2);
    if (r.dryRun) {
      console.log(`[dry-run] Tìm thấy ${r.found} tệp mồ côi cũ hơn ${olderThanDays} ngày (${mb} MB). Chưa xóa gì; thêm --apply để xóa thật.`);
      for (const f of r.files.slice(0, 20)) console.log(`  - #${f.id} ${f.purpose} ${f.sizeBytes} byte, tạo lúc ${new Date(f.createdAt).toISOString()}`);
      if (r.files.length > 20) console.log(`  ... và ${r.files.length - 20} tệp nữa`);
    } else {
      console.log(`Đã xóa ${r.deleted} tệp mồ côi (${mb} MB).${r.hasMore ? ' Còn nữa, hãy chạy lại.' : ''}`);
    }
  } finally { await pool.end(); }
}
main().catch((err) => { console.error(err.message); process.exit(1); });
