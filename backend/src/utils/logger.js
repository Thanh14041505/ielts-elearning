'use strict';
/**
 * Logger JSON một dòng, tự che các trường nhạy cảm.
 * Chủ ý tự viết nhỏ gọn thay vì thêm thư viện; nếu sau này cần pino thì chỉ đổi file này.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

// Bất kỳ key nào khớp mẫu này sẽ bị che: mật khẩu, token, secret, cookie, đáp án, rubric.
const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|answer_?key|rubric|hash/i;

function redact(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  }
  return out;
}

function createLogger({ level = 'info', write = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const log = (lvl) => (msg, fields = {}) => {
    if (LEVELS[lvl] < threshold) return;
    write(JSON.stringify({ level: lvl, time: new Date().toISOString(), msg, ...redact(fields) }));
  };
  return { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') };
}

module.exports = { createLogger, redact };
