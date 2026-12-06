'use strict';
const crypto = require('node:crypto');

// Bỏ các ký tự dễ nhầm khi đọc/chép tay (0/O, 1/l/I) vì mật khẩu tạm thường được Admin đọc hoặc gửi cho người dùng.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGIT = '23456789';
const ALL = UPPER + LOWER + DIGIT;

/**
 * Sinh mật khẩu tạm ngẫu nhiên bằng nguồn ngẫu nhiên mật mã học (crypto.randomInt, không dùng Math.random).
 * Luôn có ít nhất một chữ hoa, một chữ thường, một chữ số; 14 ký tự ASCII (14 byte, thấp hơn nhiều giới hạn 72 byte của bcrypt).
 * Ý đồ: mật khẩu tạm chỉ hiển thị MỘT lần cho người cấp, người dùng phải tự đổi ngay bằng POST /auth/change-password.
 */
function generateTemporaryPassword(length = 14) {
  const pick = (set) => set[crypto.randomInt(set.length)];
  const chars = [pick(UPPER), pick(LOWER), pick(DIGIT)];
  while (chars.length < length) chars.push(pick(ALL));
  // Fisher-Yates để 3 ký tự bắt buộc không luôn đứng đầu.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

module.exports = { generateTemporaryPassword };
