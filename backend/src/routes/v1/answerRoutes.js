'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/gradingValidators');

/**
 * Chấm một câu trả lời (theo hợp đồng API: PATCH /answers/:answerId/grade).
 *  - GET: xem bài để chấm (Admin, Manager, Teacher của lớp).
 *  - PATCH .../grade: chấm/chấm lại (Admin, Teacher của lớp). Manager nhận 403 vì chỉ được xem.
 * Quyền theo lớp kiểm tra ở service vì cần biết lớp của đề.
 */
module.exports = ({ gradingController: c, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  r.get('/:answerId', authorize('admin', 'manager', 'teacher'), validate(v.getAnswer), c.getAnswer);
  r.patch('/:answerId/grade', authorize('admin', 'teacher'), validate(v.grade), c.grade);
  // Tệp NHẬN XÉT của giáo viên (M9c): chỉ người chấm được đính kèm/gỡ. Học viên chỉ tải được khi kết quả đã công bố.
  r.put('/:answerId/feedback-files/:fileId', authorize('admin', 'teacher'), validate(v.feedbackFile), c.attachFeedbackFile);
  r.delete('/:answerId/feedback-files/:fileId', authorize('admin', 'teacher'), validate(v.feedbackFile), c.detachFeedbackFile);
  return r;
};
