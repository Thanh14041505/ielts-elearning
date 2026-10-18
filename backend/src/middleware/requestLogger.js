'use strict';

function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      // Chỉ log path (bỏ query string) để không vô tình ghi token/từ khóa nhạy cảm đi kèm URL.
      logger.info('request', {
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
        userId: req.auth?.userId,
      });
    });
    next();
  };
}

module.exports = { requestLogger };
