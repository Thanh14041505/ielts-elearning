'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/authValidators');

module.exports = ({ authController, authenticate, authLimiter }) => {
  const router = express.Router();
  // Rate limit áp cho các endpoint dễ bị lạm dụng; /me và /logout không cần.
  router.post('/register', authLimiter, validate(v.register), authController.register);
  router.post('/login', authLimiter, validate(v.login), authController.login);
  router.post('/refresh', authLimiter, authController.refresh);
  router.post('/logout', authController.logout);
  router.get('/me', authenticate, authController.me);
  // Đổi mật khẩu: cần đăng nhập + chịu rate limit (chống dò mật khẩu hiện tại bằng token bị lộ).
  router.post('/change-password', authenticate, authLimiter, validate(v.changePassword), authController.changePassword);
  return router;
};
