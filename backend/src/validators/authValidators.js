'use strict';
const { z } = require('zod');
const { email, password, fullName, phone } = require('./commonValidators');

// .strict(): request có field lạ (vd roleCode, role_id) bị từ chối thay vì âm thầm bỏ qua.
// Đăng ký công khai KHÔNG nhận vai trò từ client; service luôn gán 'student'.
const register = {
  body: z.object({ email, password, fullName, phone: phone.optional() }).strict(),
};

// Khi đăng nhập không áp quy tắc độ dài mật khẩu mới; chỉ cần có giá trị (tài khoản cũ vẫn đăng nhập được).
const login = {
  body: z.object({ email, password: z.string().min(1).max(200) }).strict(),
};

module.exports = { register, login };
