'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/attemptValidators');

/**
 * Làm bài. Chỉ HỌC VIÊN (Admin/Manager/Teacher nhận 403: xem bài làm của học viên thuộc phần chấm điểm, M9).
 * Quyền theo tài nguyên (lượt phải của chính học viên; bắt đầu cần đúng lớp/đề công khai) kiểm tra ở service.
 */
module.exports = ({ attemptController: c, authenticate }) => {
  const r = express.Router();
  r.use(authenticate, authorize('student'));
  r.get('/:attemptId', validate(v.get), c.get);
  r.put('/:attemptId/answers/:assessmentQuestionId', validate(v.saveAnswer), c.saveAnswer);
  // Gắn/gỡ tệp ghi âm cho câu file_submission (Speaking, M9c). PUT idempotent; tệp phải do chính học viên tải lên (purpose "submission").
  r.put('/:attemptId/answers/:assessmentQuestionId/files/:fileId', validate(v.fileOp), c.attachFile);
  r.delete('/:attemptId/answers/:assessmentQuestionId/files/:fileId', validate(v.fileOp), c.detachFile);
  r.post('/:attemptId/submit', validate(v.submit), c.submit);
  r.get('/:attemptId/result', validate(v.result), c.result);
  return r;
};
