'use strict';
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

/**
 * Token ngắn hạn cho URL truy cập tệp.
 * Vì sao cần: thẻ <audio src>, <video src>, <a href> của trình duyệt KHÔNG gửi được header Authorization,
 * nên không phát/tua được tệp nếu chỉ có endpoint dùng Bearer. FE gọi POST /files/:id/access-url (có Bearer)
 * để lấy một URL có chữ ký sống vài phút rồi gán vào thẻ media.
 *
 * Khóa ký được DẪN XUẤT từ JWT_ACCESS_SECRET nhưng KHÁC khóa của access token, nên token tệp không thể
 * bị dùng như access token (và ngược lại) dù cùng định dạng JWT.
 */
const keyFor = (accessSecret) => crypto.createHash('sha256').update(`file-url:${accessSecret}`).digest();

function signFileUrlToken({ fileId, userId }, { accessSecret }, ttlSeconds) {
  return jwt.sign({ fid: fileId }, keyFor(accessSecret), {
    algorithm: 'HS256', subject: String(userId), audience: 'file-url', expiresIn: ttlSeconds,
  });
}

function verifyFileUrlToken(token, { accessSecret }) {
  const p = jwt.verify(token, keyFor(accessSecret), { algorithms: ['HS256'], audience: 'file-url' });
  return { fileId: Number(p.fid), userId: Number(p.sub) };
}

module.exports = { signFileUrlToken, verifyFileUrlToken };
