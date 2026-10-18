'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/learningValidators');

module.exports = ({ courseController, lessonController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  // Tạo/sửa khóa học: chỉ Admin. Xem: mọi vai trò nhưng service lọc theo phạm vi (assignment/ghi danh).
  r.get('/', validate(v.courseList), courseController.list);
  r.post('/', authorize('admin'), validate(v.courseCreate), courseController.create);
  r.get('/:courseId', validate(v.courseGet), courseController.get);
  r.patch('/:courseId', authorize('admin'), validate(v.courseUpdate), courseController.update);

  // Bài học thuộc khóa học. authorize loại sớm Manager/Student khỏi thao tác ghi; service kiểm tra tiếp
  // giáo viên có thực sự dạy khóa học này không.
  r.get('/:courseId/lessons', validate(v.lessonList), lessonController.listByCourse);
  r.post('/:courseId/lessons', authorize('admin', 'teacher'), validate(v.lessonCreate), lessonController.create);
  return r;
};
