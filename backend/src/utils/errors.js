'use strict';
/**
 * Lỗi nghiệp vụ có thể "an toàn" trả về cho client.
 * Mọi lỗi khác (bug, lỗi DB...) bị errorHandler đổi thành INTERNAL_ERROR, không lộ chi tiết.
 */
class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const errors = {
  validation: (details = [], message = 'Please check the submitted fields.') =>
    new AppError(422, 'VALIDATION_ERROR', message, details),
  badRequest: (message = 'Malformed request.') => new AppError(400, 'VALIDATION_ERROR', message),
  unauthenticated: (message = 'Authentication is required.') => new AppError(401, 'UNAUTHENTICATED', message),
  forbidden: (message = 'You do not have permission to perform this action.', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Resource not found.') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message = 'The request conflicts with the current state.', code = 'CONFLICT') => new AppError(409, code, message),
  fileTooLarge: (message = 'File is too large.') => new AppError(413, 'FILE_TOO_LARGE', message),
  fileTypeNotAllowed: (message = 'File type is not allowed.') => new AppError(415, 'FILE_TYPE_NOT_ALLOWED', message),
  rateLimited: (message = 'Too many requests, please try again later.') =>
    new AppError(429, 'RATE_LIMITED', message),
};

module.exports = { AppError, errors };
