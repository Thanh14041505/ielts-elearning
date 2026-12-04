'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/learningValidators');
const av = require('../../validators/attemptValidators');

// Dữ liệu của CHÍNH người dùng đăng nhập; không nhận user id từ client nên không thể xem của người khác.
module.exports = ({ meController, attemptController, analyticsController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate, authorize('student'));
  r.get('/progress', meController.progress);
  r.get('/classes/:classId/progress', validate(v.classProgress), meController.classProgress);
  r.get('/attempts', validate(av.listMine), attemptController.listMine);
  r.get('/dashboard', analyticsController.myDashboard);
  return r;
};
