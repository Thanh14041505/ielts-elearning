'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/fileValidators');

module.exports = ({ fileController, authenticate, uploadLimiter, uploadMiddleware }) => {
  const r = express.Router();

  // URL có chữ ký: KHÔNG qua authenticate (không có header); quyền được kiểm tra bằng token trong service.
  r.get('/:fileId/content', validate(v.content), fileController.content);

  r.use(authenticate);
  // Thứ tự quan trọng: xác thực + vai trò + giới hạn tốc độ chạy TRƯỚC khi nhận bất kỳ byte tệp nào.
  // Manager không tải lên (chỉ giám sát). Quyền chi tiết theo mục đích (purpose) kiểm tra trong fileService.
  // Validate field text SAU khi multer đã ghi tệp tạm: nếu lỗi thì phải xóa tệp tạm ngay trước khi trả lỗi.
  const validateUpload = (req, res, next) => validate(v.upload)(req, res, (err) => {
    if (err && req.discardUpload) return req.discardUpload().then(() => next(err));
    return next(err);
  });
  r.post('/', authorize('admin', 'teacher', 'student'), uploadLimiter, uploadMiddleware, validateUpload, fileController.upload);
  r.get('/', validate(v.list), fileController.list);
  r.get('/:fileId', validate(v.byId), fileController.get);
  r.get('/:fileId/download', validate(v.byId), fileController.download);
  r.post('/:fileId/access-url', validate(v.byId), fileController.accessUrl);
  r.delete('/:fileId', validate(v.byId), fileController.remove);
  return r;
};
