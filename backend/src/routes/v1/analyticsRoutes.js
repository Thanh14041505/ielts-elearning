'use strict';
const express = require('express');
const { authorize } = require('../../middleware/authorize');

// Tổng quan toàn hệ thống: chỉ Admin/Manager. (Thống kê lớp nằm ở classRoutes, dashboard học viên ở meRoutes.)
module.exports = ({ analyticsController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate, authorize('admin', 'manager'));
  r.get('/overview', analyticsController.overview);
  return r;
};
