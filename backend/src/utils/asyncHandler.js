'use strict';
// Express 4 không tự bắt lỗi từ handler async; bọc lại để lỗi đi vào errorHandler tập trung.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
module.exports = { asyncHandler };
