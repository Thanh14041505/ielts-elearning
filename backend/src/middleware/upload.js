'use strict';
const multer = require('multer');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { errors } = require('../utils/errors');

/**
 * Nhận multipart/form-data với đúng MỘT tệp ở field "file", ghi thẳng xuống thư mục tạm (không giữ trong RAM,
 * tránh một video lớn làm tràn bộ nhớ khi nhiều người tải cùng lúc).
 * Chặn sớm ở đây: kích thước tối đa, số tệp, số field, đuôi tệp nằm ngoài danh sách cho phép.
 * Việc kiểm tra nội dung thật và quyền theo mục đích nằm ở fileService.upload.
 * Hãy đặt authenticate + authorize TRƯỚC middleware này để người chưa đủ quyền không thể gửi dữ liệu lớn lên server.
 */
function createUploadMiddleware({ config, storage }) {
  const allowed = new Set(config.upload.allowedExtensions);
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, storage.tmpDir),
      filename: (req, file, cb) => cb(null, crypto.randomUUID()), // tên tạm ngẫu nhiên, không dùng tên client
    }),
    limits: { fileSize: config.upload.maxSizeBytes, files: 1, fields: 5, fieldSize: 1024, parts: 10 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(1).toLowerCase();
      if (!allowed.has(ext)) return cb(errors.fileTypeNotAllowed());
      return cb(null, true);
    },
  }).single('file');

  return (req, res, next) => upload(req, res, (err) => {
    if (!err) {
      if (req.file) {
        // Lưới an toàn: dù request kết thúc theo cách nào (lỗi validate, client ngắt, exception), tệp tạm đều bị xóa.
        // Nếu fileService đã chuyển tệp đi thì unlink báo ENOENT và bị bỏ qua.
        const discard = () => fs.unlink(req.file.path).catch(() => {});
        req.discardUpload = discard;
        res.on('close', discard);
      }
      return next();
    }
    if (err.name === 'MulterError') {
      if (err.code === 'LIMIT_FILE_SIZE') return next(errors.fileTooLarge());
      // Sai tên field, gửi nhiều tệp, quá nhiều field...: lỗi định dạng request.
      return next(errors.validation([{ in: 'body', field: 'file', message: 'Send exactly one file in the multipart field "file".' }]));
    }
    return next(err); // AppError từ fileFilter hoặc lỗi khác
  });
}

module.exports = { createUploadMiddleware };
