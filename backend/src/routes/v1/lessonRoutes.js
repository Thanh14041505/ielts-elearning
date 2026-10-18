'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/learningValidators');

module.exports = ({ lessonController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  r.get('/:lessonId', validate(v.lessonGet), lessonController.get);
  r.patch('/:lessonId', authorize('admin', 'teacher'), validate(v.lessonUpdate), lessonController.update);
  r.post('/:lessonId/resources', authorize('admin', 'teacher'), validate(v.resourceCreate), lessonController.addResource);
  r.delete('/:lessonId/resources/:resourceId', authorize('admin', 'teacher'), validate(v.resourceDelete), lessonController.deleteResource);
  // Chỉ học viên có tiến độ học tập của riêng mình.
  r.put('/:lessonId/progress', authorize('student'), validate(v.progressUpdate), lessonController.updateProgress);
  return r;
};
