'use strict';
const { errors } = require('../utils/errors');

/**
 * Validate body/params/query bằng Zod ở server (không tin frontend).
 * Dữ liệu đã parse (đã trim, ép kiểu, loại field thừa nếu schema yêu cầu) ghi đè lại vào req,
 * để controller chỉ làm việc với dữ liệu sạch.
 */
function validate(schemas) {
  return (req, res, next) => {
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (result.success) {
        req[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ in: part, field: issue.path.join('.'), message: issue.message });
        }
      }
    }
    if (details.length) return next(errors.validation(details));
    return next();
  };
}

module.exports = { validate };
