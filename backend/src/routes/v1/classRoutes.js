'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/learningValidators');
const dv = require('../../validators/discussionValidators');
const iv = require('../../validators/importExportValidators');

module.exports = ({ classController, analyticsController, discussionController, importExportController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  r.get('/', validate(v.classList), classController.list);
  r.post('/', authorize('admin'), validate(v.classCreate), classController.create);
  r.get('/:classId', validate(v.classGet), classController.get);
  r.patch('/:classId', authorize('admin'), validate(v.classUpdate), classController.update);

  r.post('/:classId/teachers', authorize('admin'), validate(v.assignTeacher), classController.assignTeacher);
  r.delete('/:classId/teachers/:teacherId', authorize('admin'), validate(v.removeTeacher), classController.removeTeacher);

  // Danh sách học viên là dữ liệu cá nhân: học viên bị chặn từ route (và service kiểm tra lại).
  r.get('/:classId/enrollments', authorize('admin', 'manager', 'teacher'), validate(v.enrollmentList), classController.listEnrollments);
  r.post('/:classId/enrollments', authorize('admin'), validate(v.enroll), classController.enroll);
  r.patch('/:classId/enrollments/:enrollmentId', authorize('admin'), validate(v.enrollmentStatus), classController.setEnrollmentStatus);

  r.get('/:classId/progress', authorize('admin', 'manager', 'teacher'), validate(v.classProgress), classController.progress);
  // Thống kê lớp (M10): Admin/Manager mọi lớp; giáo viên chỉ lớp mình phụ trách (service kiểm tra lại theo tài nguyên).
  r.get('/:classId/analytics', authorize('admin', 'manager', 'teacher'), validate(v.classProgress), analyticsController.classAnalytics);
  // Xuất kết quả lớp ra Excel (M12): cùng quyền với thống kê lớp (Admin/Manager/giáo viên của lớp).
  r.get('/:classId/results/export', authorize('admin', 'manager', 'teacher'), validate(iv.classResults), importExportController.exportClassResults);
  // Thảo luận lớp (M11): đọc cho mọi vai trò xem được lớp; tạo bài cho Admin/giáo viên/học viên (Manager chỉ đọc).
  r.get('/:classId/discussions', validate(dv.list), discussionController.list);
  r.post('/:classId/discussions', authorize('admin', 'teacher', 'student'), validate(dv.create), discussionController.create);
  return r;
};
