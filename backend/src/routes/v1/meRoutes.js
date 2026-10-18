'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/learningValidators');

// Dữ liệu của CHÍNH người dùng đăng nhập; không nhận user id từ client nên không thể xem của người khác.
module.exports = ({ meController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate, authorize('student'));
  r.get('/progress', meController.progress);
  r.get('/classes/:classId/progress', validate(v.classProgress), meController.classProgress);
  return r;
};
