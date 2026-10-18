'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

/**
 * Health check. Kiểm tra:
 *  1. database: chạy `SELECT 1` qua pool (giới hạn 3 giây).
 *  2. uploadDir: thư mục upload tồn tại (tự tạo nếu chưa có) và ghi được.
 * Cấu hình đã được kiểm tra lúc khởi động (loadConfig), nên không lặp lại ở đây.
 * Response chỉ có "ok"/"fail", KHÔNG kèm thông báo lỗi chi tiết để không lộ hạ tầng; chi tiết nằm trong log.
 */
function createHealthService({ pool, config, logger, version }) {
  const startedAt = Date.now();

  async function checkDatabase() {
    let timer;
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('db timeout')), 3000); });
      await Promise.race([pool.query('SELECT 1'), timeout]);
      return 'ok';
    } catch (err) {
      logger.warn('health_db_failed', { error: err.message });
      return 'fail';
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkUploadDir() {
    try {
      const dir = path.resolve(config.upload.dir);
      await fs.mkdir(dir, { recursive: true });
      await fs.access(dir, fs.constants.W_OK);
      return 'ok';
    } catch (err) {
      logger.warn('health_upload_dir_failed', { error: err.message });
      return 'fail';
    }
  }

  return {
    async check() {
      const [database, uploadDir] = await Promise.all([checkDatabase(), checkUploadDir()]);
      const healthy = database === 'ok' && uploadDir === 'ok';
      return {
        healthy,
        body: {
          status: healthy ? 'ok' : 'degraded',
          version,
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          checks: { database, uploadDir },
        },
      };
    },
  };
}

module.exports = { createHealthService };
