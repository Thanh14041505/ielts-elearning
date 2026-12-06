'use strict';
const { z } = require('zod');
const { idParam, email, password, fullName, phone, roleCode, userStatus } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const list = {
  query: z.object({
    ...paginationQuery,
    roleCode: roleCode.optional(),
    status: userStatus.optional(),
    q: z.string().trim().max(100).optional(), // tìm theo email / họ tên
  }),
};

const create = {
  body: z.object({ email, password, fullName, phone: phone.optional(), roleCode }).strict(),
};

const getOne = { params: idParam() };

// Một schema cho cả Admin và chính chủ; quyền sửa từng field được service kiểm tra
// (field đặc quyền như roleCode/email chỉ Admin được đổi, người thường gửi lên sẽ nhận 403).
const update = {
  params: idParam(),
  body: z
    .object({ fullName: fullName.optional(), phone: phone.nullable().optional(), email: email.optional(), roleCode: roleCode.optional() })
    .strict()
    .refine((b) => Object.keys(b).length > 0, 'Cần ít nhất một field để cập nhật'),
};

const setStatus = {
  params: idParam(),
  body: z.object({ status: userStatus }).strict(),
};

// Đặt lại mật khẩu không nhận body: mật khẩu tạm do SERVER sinh (client không được tự chọn mật khẩu cho người khác).
// success=true|false lọc theo kết quả; query string luôn là chuỗi nên ép kiểu rõ ràng ('false' không được hiểu là true).
const loginEvents = {
  params: idParam(),
  query: z.object({ ...paginationQuery, success: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).strict(),
};
const resetPassword = { params: idParam(), body: z.object({}).strict() };

module.exports = { list, create, getOne, update, setStatus, resetPassword, loginEvents };
