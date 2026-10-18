'use strict';
const express = require('express');

module.exports = ({ healthController }) => {
  const router = express.Router();
  router.get('/', healthController.check); // công khai, không cần đăng nhập
  return router;
};
