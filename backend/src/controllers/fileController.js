'use strict';
const { asyncHandler } = require('../utils/asyncHandler');
const { errors } = require('../utils/errors');
const { FILE_TYPES } = require('../utils/fileTypes');

/**
 * Phát nội dung tệp. Audio/video phát inline (cần cho trình phát); tài liệu luôn tải xuống (attachment).
 * ?download=1 ép tải xuống cả với audio/video.
 */
function sendFile({ storage }, req, res, next, file, extraHeaders = {}) {
  const kind = FILE_TYPES[file.extension]?.kind;
  const inline = (kind === 'audio' || kind === 'video') && req.query.download !== '1';
  storage.serve(res, file.storageKey, { filename: file.originalName, contentType: file.mimeType, inline, extraHeaders }, (err) => {
    if (!err) return undefined;
    if (res.headersSent) return undefined; // client ngắt kết nối giữa chừng
    if (err.status === 416) return res.status(416).set(err.headers || {}).end(); // Range không hợp lệ
    if (err.code === 'ENOENT') return next(errors.notFound('File content is missing.'));
    return next(err);
  });
}

function createFileController({ fileService, storage }) {
  return {
    upload: asyncHandler(async (req, res) => {
      if (!req.file) {
        throw errors.validation([{ in: 'body', field: 'file', message: 'A file is required in the multipart field "file".' }]);
      }
      // multer đọc tên theo latin1; khôi phục UTF-8 để tên tiếng Việt (vd "Bài nghe 1.mp3") không bị hỏng.
      const raw = req.file.originalname;
      const decoded = Buffer.from(raw, 'latin1').toString('utf8');
      const originalName = decoded.includes('\uFFFD') ? raw : decoded;
      const data = await fileService.upload(req.auth, { tmpPath: req.file.path, originalName, purpose: req.body.purpose }, req.id);
      res.status(201).json({ data });
    }),
    list: asyncHandler(async (req, res) => {
      const { items, pagination } = await fileService.list(req.auth, req.query);
      res.json({ data: items, pagination });
    }),
    get: asyncHandler(async (req, res) => res.json({ data: await fileService.get(req.auth, req.params.fileId) })),
    download: asyncHandler(async (req, res, next) => {
      sendFile({ storage }, req, res, next, await fileService.forDownload(req.auth, req.params.fileId));
    }),
    accessUrl: asyncHandler(async (req, res) => res.json({ data: await fileService.createAccessUrl(req.auth, req.params.fileId) })),
    // URL có chữ ký: không dùng Bearer. CORP cross-origin để FE (origin khác) nhúng được vào <audio>/<video>.
    content: asyncHandler(async (req, res, next) => {
      const file = await fileService.forToken(req.query.token, req.params.fileId);
      sendFile({ storage }, req, res, next, file, { 'Cross-Origin-Resource-Policy': 'cross-origin' });
    }),
    remove: asyncHandler(async (req, res) => { await fileService.remove(req.auth, req.params.fileId, req.id); res.status(204).end(); }),
  };
}

module.exports = { createFileController };
