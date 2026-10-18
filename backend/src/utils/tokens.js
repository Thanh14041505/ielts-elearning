'use strict';
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const ISSUER = 'ielts-elearning';

function signAccessToken({ userId, role }, { accessSecret, accessTtlSeconds }) {
  // Chỉ đưa vào token những gì cần cho phân quyền thô (id + role). Dữ liệu khác luôn đọc từ DB.
  return jwt.sign({ role }, accessSecret, {
    algorithm: 'HS256',
    subject: String(userId),
    issuer: ISSUER,
    expiresIn: accessTtlSeconds,
  });
}

function verifyAccessToken(token, { accessSecret }) {
  // Ghim thuật toán để chặn tấn công đổi alg (vd 'none').
  const payload = jwt.verify(token, accessSecret, { algorithms: ['HS256'], issuer: ISSUER });
  return { userId: Number(payload.sub), role: payload.role };
}

// Refresh token: 48 byte ngẫu nhiên mật mã học (384 bit), đủ mạnh để chỉ cần băm SHA-256 (không cần bcrypt).
function generateRefreshToken() {
  const token = crypto.randomBytes(48).toString('base64url');
  return { token, hash: hashToken(token) };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = { signAccessToken, verifyAccessToken, generateRefreshToken, hashToken };
