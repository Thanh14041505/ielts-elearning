'use strict';
const { z } = require('zod');
const { isInternalEmail } = require('../utils/studentIdentity');

// ID trong URL luôn là số nguyên dương; ép kiểu từ chuỗi để service không phải tự parse.
const idParam = (name = 'id') => z.object({ [name]: z.coerce.number().int().positive() });

const email = z.string().trim().toLowerCase().max(254).email();

const contactEmail = email.refine((value) => !isInternalEmail(value), 'Tên miền này dành riêng cho tài khoản nội bộ');

/**
 * Mật khẩu: bcrypt chỉ xét 72 byte đầu. Nếu cho phép dài hơn, hai mật khẩu khác nhau ở phần đuôi
 * sẽ bị coi là một. Giới hạn theo BYTE (không phải ký tự) vì tiếng Việt/emoji chiếm nhiều byte.
 */
const password = z
  .string()
  .min(8, 'Mật khẩu phải có ít nhất 8 ký tự')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Mật khẩu quá dài (tối đa 72 byte)');

const fullName = z.string().trim().min(1).max(150);
const phone = z.string().trim().max(30).regex(/^[0-9+()\-.\s]*$/, 'Số điện thoại không hợp lệ');

const roleCode = z.enum(['admin', 'manager', 'teacher', 'student']);
const userStatus = z.enum(['active', 'locked', 'archived']);

module.exports = { idParam, email, contactEmail, password, fullName, phone, roleCode, userStatus };
