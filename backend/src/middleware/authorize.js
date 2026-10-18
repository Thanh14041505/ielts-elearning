'use strict';
const { errors } = require('../utils/errors');

/**
 * Chặn theo vai trò ở mức route. Đây chỉ là lớp kiểm tra thô; các thao tác theo tài nguyên
 * (lớp, bài làm, tệp...) PHẢI kiểm tra thêm ở service. Luôn dùng sau authenticate.
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth) return next(errors.unauthenticated());
    if (!allowedRoles.includes(req.auth.role)) return next(errors.forbidden());
    return next();
  };
}

module.exports = { authorize };
