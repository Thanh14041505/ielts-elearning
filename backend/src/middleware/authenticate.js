'use strict';
const { errors } = require('../utils/errors');
const { verifyAccessToken } = require('../utils/tokens');

/**
 * Xác thực (authentication): xác định "bạn là ai" từ access token trong header Authorization.
 * Việc kiểm tra "bạn được làm gì" (authorization) nằm ở authorize() và ở tầng service
 * (kiểm tra theo tài nguyên, vd giáo viên chỉ được lớp mình dạy).
 *
 * Đánh đổi có chủ ý: access token là stateless nên tài khoản vừa bị khóa vẫn dùng được token cũ
 * tối đa ACCESS_TOKEN_TTL_SECONDS (mặc định 15 phút). Ngay khi bị khóa, refresh token bị thu hồi
 * và login bị chặn, nên phiên không thể kéo dài thêm.
 */
function createAuthenticate(authConfig) {
  return (req, res, next) => {
    const header = req.get('authorization') || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) return next(errors.unauthenticated());
    try {
      req.auth = verifyAccessToken(token, authConfig);
      return next();
    } catch {
      // Hết hạn / sai chữ ký / token hỏng đều trả cùng một lỗi, không tiết lộ lý do cụ thể.
      return next(errors.unauthenticated('Access token is invalid or expired.'));
    }
  };
}

module.exports = { createAuthenticate };
