'use strict';
const crypto = require('node:crypto');

// Chỉ chấp nhận request-id do client gửi nếu có dạng an toàn, tránh chèn ký tự lạ vào log/header.
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

module.exports = { requestId };
