'use strict';
const express = require('express');

// Gom toàn bộ route v1. Thêm module mới (courses, classes...) bằng cách mount thêm ở đây.
module.exports = (deps) => {
  const router = express.Router();
  router.use('/health', require('./healthRoutes')(deps));
  router.use('/auth', require('./authRoutes')(deps));
  router.use('/users', require('./userRoutes')(deps));
  router.use('/courses', require('./courseRoutes')(deps));
  router.use('/classes', require('./classRoutes')(deps));
  router.use('/lessons', require('./lessonRoutes')(deps));
  router.use('/me', require('./meRoutes')(deps));
  router.use('/files', require('./fileRoutes')(deps));
  router.use('/assessments', require('./assessmentRoutes')(deps));
  router.use('/attempts', require('./attemptRoutes')(deps));
  router.use('/discussions', require('./discussionRoutes')(deps));
  router.use('/analytics', require('./analyticsRoutes')(deps));
  router.use('/grading', require('./gradingRoutes')(deps));
  router.use('/answers', require('./answerRoutes')(deps));
  router.use('/', require('./importExportRoutes')(deps)); // /questions/export, /questions/import, /imports (đứng TRƯỚC questionBankRoutes)
  router.use('/', require('./questionBankRoutes')(deps)); // /skills, /topics, /question-groups, /questions
  return router;
};
