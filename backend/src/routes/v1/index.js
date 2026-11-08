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
  return router;
};
