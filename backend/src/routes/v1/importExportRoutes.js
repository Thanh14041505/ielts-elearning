'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/importExportValidators');

/**
 * Import/Export Excel (M12). Mount ở gốc /api/v1 và PHẢI đứng TRƯỚC questionBankRoutes: `/questions/export` và
 * `/questions/import/template` nếu đến sau sẽ bị `/questions/:questionId` nuốt (id = "export").
 * (Xuất kết quả lớp nằm ở classRoutes: GET /classes/:classId/results/export.)
 */
module.exports = ({ importExportController: c, authenticate }) => {
  const r = express.Router();
  const staff = [authenticate, authorize('admin', 'teacher')];                  // ghi/nhập: Manager chỉ xem
  const reader = [authenticate, authorize('admin', 'manager', 'teacher')];      // xuất (đọc): gồm Manager

  r.get('/questions/export', ...reader, validate(v.questionExport), c.exportQuestions);
  r.get('/questions/import/template', ...staff, c.questionTemplate);
  r.post('/questions/import', ...staff, validate(v.importQuestions), c.importQuestions);
  // Tạo tài khoản học viên hàng loạt: chỉ Admin (giống POST /users). Đứng cùng router này nhưng khác tiền tố /users nên không đụng /users/:id.
  const admin = [authenticate, authorize('admin')];
  r.get('/users/import/template', ...admin, validate(v.studentTemplate), c.studentTemplate);
  r.post('/users/import', ...admin, validate(v.importStudents), c.importStudents);
  r.get('/imports', ...staff, validate(v.jobList), c.listJobs);
  r.get('/imports/:jobId', ...staff, validate(v.jobGet), c.getJob);
  return r;
};
