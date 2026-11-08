'use strict';
const { rateLimit } = require('express-rate-limit');
const { errors } = require('../utils/errors');

/**
 * Giới hạn tốc độ cho các endpoint xác thực để giảm dò mật khẩu / spam đăng ký.
 * Đếm theo IP; khi chạy sau reverse proxy cần bật TRUST_PROXY để IP thật được đọc đúng.
 */
function createAuthLimiter({ rateLimitMax, rateLimitWindowMinutes }) {
  return rateLimit({
    windowMs: rateLimitWindowMinutes * 60 * 1000,
    limit: rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(errors.rateLimited()),
  });
}

// Giới hạn số lần tải tệp lên (theo IP) để tránh làm đầy đĩa.
function createUploadLimiter({ rateLimitMax }) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(errors.rateLimited()),
  });
}

module.exports = { createAuthLimiter, createUploadLimiter };
