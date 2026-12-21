'use strict';
const { z } = require('zod');
const { email, contactEmail, password, fullName, phone } = require('./commonValidators');

// .strict(): request có field lạ (vd roleCode, role_id) bị từ chối thay vì âm thầm bỏ qua.
// Đăng ký công khai KHÔNG nhận vai trò từ client; service luôn gán 'student'.
const { usernameId } = require('../utils/studentIdentity');

const register = {
  body: z.object({ email: contactEmail, password, fullName, phone: phone.optional() }).strict(),
};

// Khi đăng nhập không áp quy tắc độ dài mật khẩu mới; chỉ cần có giá trị (tài khoản cũ vẫn đăng nhập được).
const login = {
  body: z.object({
    email: email.optional(),
    username: z.string().trim().toLowerCase().max(19).refine((value) => usernameId(value) !== null, 'Tài khoản đăng nhập không hợp lệ').optional(),
    password: z.string().min(1).max(200),
  }).strict().refine(({ email, username }) => Boolean(email) !== Boolean(username), {
    path: ['username'], message: 'Nhập một email hoặc một tài khoản đăng nhập',
  }),
};

// Đổi mật khẩu: mật khẩu mới theo đúng quy tắc đăng ký (>= 8 ký tự, <= 72 byte).
// Mật khẩu hiện tại chỉ cần có giá trị: tài khoản cũ có thể có mật khẩu không theo quy tắc mới.
const changePassword = {
  body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: password }).strict(),
};

module.exports = { register, login, changePassword };
