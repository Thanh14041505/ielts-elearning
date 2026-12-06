'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/userValidators');

module.exports = ({ userController, authenticate }) => {
  const router = express.Router();
  router.use(authenticate); // mọi route /users đều yêu cầu đăng nhập

  // Danh sách / tạo / đổi trạng thái: chỉ Admin (kiểm tra ở route).
  router.get('/', authorize('admin'), validate(v.list), userController.list);
  router.post('/', authorize('admin'), validate(v.create), userController.create);
  router.patch('/:id/status', authorize('admin'), validate(v.setStatus), userController.setStatus);
  router.get('/:id/login-events', authorize('admin'), validate(v.loginEvents), userController.loginEvents);
  router.post('/:id/reset-password', authorize('admin'), validate(v.resetPassword), userController.resetPassword);

  // Xem/sửa một user: Admin hoặc chính chủ; quyền theo tài nguyên được kiểm tra trong service.
  router.get('/:id', validate(v.getOne), userController.getOne);
  router.patch('/:id', validate(v.update), userController.update);
  return router;
};
