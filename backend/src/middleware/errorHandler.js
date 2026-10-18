'use strict';
const { AppError, errors } = require('../utils/errors');

function notFoundHandler(req, res, next) {
  next(errors.notFound(`Route ${req.method} ${req.path} not found.`));
}

/**
 * Điểm duy nhất biến lỗi thành response. Quy tắc:
 *  - AppError: trả đúng status/code/message đã chủ định.
 *  - Lỗi parse JSON / body quá lớn: trả 400 / 413 thân thiện.
 *  - Mọi thứ khác: log đầy đủ ở server, nhưng client chỉ nhận INTERNAL_ERROR (không stack, không SQL).
 */
function createErrorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let status = 500;
    let body = { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', details: [] };

    if (err instanceof AppError) {
      status = err.status;
      body = { code: err.code, message: err.message, details: err.details };
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      body = { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.', details: [] };
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      body = { code: 'VALIDATION_ERROR', message: 'Request body is too large.', details: [] };
    } else {
      logger.error('unhandled_error', {
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        error: err?.message,
        stack: err?.stack,
      });
    }

    if (res.headersSent) return next(err);
    res.status(status).json({ error: body, requestId: req.id });
  };
}

module.exports = { notFoundHandler, createErrorHandler };
