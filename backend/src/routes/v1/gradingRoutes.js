'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/gradingValidators');

/**
 * Hàng đợi chấm: Admin, Manager (chỉ xem), Teacher (chỉ lớp mình). Học viên bị chặn (403).
 * Phạm vi theo lớp của giáo viên được áp ở truy vấn (gradingRepository.listQueue).
 */
module.exports = ({ gradingController: c, authenticate }) => {
  const r = express.Router();
  r.use(authenticate, authorize('admin', 'manager', 'teacher'));
  r.get('/queue', validate(v.queue), c.queue);
  // Nhận xét chung cho cả lượt (Admin và giáo viên của lớp; Manager 403).
  r.put('/attempts/:attemptId/overall-feedback', validate(v.overallFeedback), c.setOverallFeedback);
  return r;
};
