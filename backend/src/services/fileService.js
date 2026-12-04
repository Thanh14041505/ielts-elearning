'use strict';
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { AppError, errors } = require('../utils/errors');
const { FILE_TYPES, PURPOSE_RULES, sanitizeDisplayName } = require('../utils/fileTypes');
const { buildPagination } = require('../utils/pagination');
const { signFileUrlToken, verifyFileUrlToken } = require('../utils/fileUrlToken');
const { resultReleaseState } = require('../modules/attempt/release');

// file-type là ESM thuần, nạp động để dùng được từ CommonJS (Node 20+) và chỉ nạp một lần.
let fileTypeModule;
const loadFileType = () => (fileTypeModule ??= import('file-type'));

const sha256OfFile = (filePath) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  createReadStream(filePath).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

const toPublicFile = (f) => ({
  id: f.fileId, originalName: f.originalName, mimeType: f.mimeType, extension: f.extension, sizeBytes: f.sizeBytes,
  purpose: f.purpose, accessLevel: f.accessLevel, uploadedBy: f.uploadedBy, createdAt: f.createdAt instanceof Date ? f.createdAt.toISOString() : f.createdAt,
  // Cố ý KHÔNG có storageKey / đường dẫn / sha256: lộ cấu trúc lưu trữ nội bộ là không cần thiết.
});

function createFileService({ fileRepo, courseRepo, userRepo, attemptRepo, gradingRepo, auditRepo, access, storage, config, logger, now = () => new Date() }) {
  const allowedExts = new Set(config.upload.allowedExtensions);

  async function discard(tmpPath) { if (tmpPath) await fs.unlink(tmpPath).catch(() => {}); }

  async function loadFile(fileId) {
    const file = await fileRepo.findById(fileId);
    // Tệp đã xóa coi như không tồn tại (kể cả với Admin).
    if (!file || file.status !== 'ready') throw errors.notFound('File not found.');
    return file;
  }

  /**
   * Ai được truy cập NỘI DUNG tệp:
   *  - Người tải lên, Admin, Manager: luôn được (Manager chỉ để giám sát).
   *  - access_level 'public': mọi người đã đăng nhập.
   *  - access_level 'class': người có quyền xem khóa học chứa bài học đang gắn tệp (học viên cần bài đã publish + đã ghi danh,
   *    giáo viên cần dạy khóa học đó).
   *  - 'private' (mặc định): chỉ nhóm đầu tiên. Gắn tệp vào bài học tự nâng lên 'class' (xem lessonService).
   *  - Audio của đề thi (listening_audio): học viên có lượt làm của đề chứa nhóm dùng audio đó (M7).
   *  - Tệp bài nộp (submission) và tệp nhận xét (feedback) gắn vào câu trả lời (M9c): giáo viên PHỤ TRÁCH LỚP của đề được tải cả hai loại;
   *    học viên tải được tệp nhận xét của chính lượt mình CHỈ KHI kết quả đã được công bố (cùng chính sách release.js). Bài nộp của học viên
   *    thì chính họ (người tải lên) luôn tải được; học viên khác không bao giờ.
   * Mặc định TỪ CHỐI mọi quan hệ không có ở trên.
   */
  async function canAccess(actor, file) {
    if (actor.role === 'admin' || actor.role === 'manager' || file.uploadedBy === actor.userId) return true;
    if (file.accessLevel === 'public') return true;
    // Audio của đề thi: học viên có lượt làm của một đề chứa nhóm dùng audio này (kể cả khi tệp để 'private').
    // Chỉ áp dụng cho tệp mục đích listening_audio; quan hệ lấy từ SNAPSHOT của đề nên sửa nhóm gốc không làm đổi quyền của bài đã làm.
    if (actor.role === 'student' && file.purpose === 'listening_audio' && await attemptRepo.studentHasAttemptWithAudio(actor.userId, file.fileId)) return true;
    // Tệp bài nộp / nhận xét của một lượt làm bài (M9c). Giáo viên: theo lớp của đề (lọc ngay trong truy vấn). Học viên: tệp nhận xét chỉ khi đã công bố.
    if (actor.role === 'teacher' && (file.purpose === 'submission' || file.purpose === 'feedback') && await gradingRepo.teacherCanViewAttemptFile(actor.userId, file.fileId)) return true;
    if (actor.role === 'student' && file.purpose === 'feedback') {
      const at = now();
      for (const ctx of await attemptRepo.feedbackFileContexts(actor.userId, file.fileId)) if (resultReleaseState({ assessment: ctx.assessment, attempt: ctx.attempt, at }).released) return true;
    }
    if (file.accessLevel !== 'class') return false;
    for (const ctx of await fileRepo.lessonContexts(file.fileId)) {
      if (actor.role === 'student' && ctx.lessonStatus !== 'published') continue;
      const course = await courseRepo.findById(ctx.courseId);
      try {
        await access.assertCanViewCourse(actor, course);
        return true;
      } catch (err) { if (!(err instanceof AppError)) throw err; }
    }
    return false;
  }

  async function authorizedFile(actor, fileId) {
    const file = await loadFile(fileId);
    if (!(await canAccess(actor, file))) throw errors.forbidden();
    return file;
  }

  return {
    toPublicFile,

    /**
     * Nhận một tệp ĐÃ nằm ở thư mục tạm (multer ghi xuống đĩa), kiểm tra, rồi lưu chính thức.
     * Thứ tự kiểm tra: quyền theo mục đích -> đuôi tệp -> kích thước > 0 -> NỘI DUNG khớp đuôi -> lưu.
     * Mọi nhánh lỗi đều xóa tệp tạm. Tên lưu trên đĩa do hệ thống sinh; tên client chỉ để hiển thị.
     */
    async upload(actor, { tmpPath, originalName, purpose }, requestId) {
      try {
        const rule = PURPOSE_RULES[purpose];
        if (!rule) throw errors.validation([{ in: 'body', field: 'purpose', message: 'Unsupported purpose.' }]);
        if (!rule.roles.includes(actor.role)) throw errors.forbidden('Your role cannot upload files for this purpose.');

        const ext = path.extname(String(originalName ?? '')).slice(1).toLowerCase();
        if (!ext || !FILE_TYPES[ext] || !allowedExts.has(ext) || !rule.exts.includes(ext)) {
          throw errors.fileTypeNotAllowed(`Allowed types for "${purpose}": ${rule.exts.filter((e) => allowedExts.has(e)).join(', ')}.`);
        }
        const st = await fs.stat(tmpPath);
        if (st.size === 0) throw errors.validation([{ in: 'body', field: 'file', message: 'File is empty.' }]);
        if (st.size > config.upload.maxSizeBytes) throw errors.fileTooLarge();

        // Kiểm tra NỘI DUNG thật (magic bytes), không tin đuôi tên hay Content-Type client gửi.
        const { fileTypeFromFile } = await loadFileType();
        const detected = await fileTypeFromFile(tmpPath);
        if (!detected || !FILE_TYPES[ext].detected.includes(detected.ext)) {
          throw errors.fileTypeNotAllowed('File content does not match its extension.');
        }

        const sha256 = await sha256OfFile(tmpPath);
        const storageKey = storage.newKey(ext);
        await storage.moveIn(tmpPath, storageKey);
        tmpPath = null; // đã chuyển đi, không cần xóa ở finally

        let file;
        try {
          file = await fileRepo.create({
            uploadedBy: actor.userId, storageKey, originalName: sanitizeDisplayName(originalName, ext),
            mimeType: FILE_TYPES[ext].mime, // MIME lấy từ bảng của hệ thống, không từ client
            extension: ext, sizeBytes: st.size, sha256, purpose, accessLevel: 'private',
          });
        } catch (err) {
          await storage.remove(storageKey).catch(() => {}); // DB lỗi thì không để lại tệp mồ côi
          throw err;
        }
        await auditRepo.record({
          actorId: actor.userId, action: 'file.upload', entityType: 'file', entityId: file.fileId,
          details: { purpose, extension: ext, sizeBytes: st.size }, requestId,
        });
        return toPublicFile(file);
      } finally {
        await discard(tmpPath);
      }
    },

    async get(actor, fileId) { return toPublicFile(await authorizedFile(actor, fileId)); },

    // Admin thấy mọi tệp; người khác chỉ thấy tệp do chính mình tải lên.
    async list(actor, query) {
      const { rows, total } = await fileRepo.list({ ...query, uploaderId: actor.role === 'admin' ? null : actor.userId });
      return { items: rows.map(toPublicFile), pagination: buildPagination(query, total) };
    },

    // Dùng cho endpoint tải có Bearer: trả bản ghi để controller phát nội dung.
    async forDownload(actor, fileId) { return authorizedFile(actor, fileId); },

    // Cấp URL có chữ ký sống ngắn cho thẻ <audio>/<video>/<a>. Quyền được kiểm tra ngay lúc cấp VÀ lúc dùng.
    async createAccessUrl(actor, fileId) {
      const file = await authorizedFile(actor, fileId);
      const ttl = config.upload.urlTtlSeconds;
      const token = signFileUrlToken({ fileId: file.fileId, userId: actor.userId }, config.auth, ttl);
      return {
        url: `/api/v1/files/${file.fileId}/content?token=${encodeURIComponent(token)}`,
        expiresInSeconds: ttl, expiresAt: new Date(now().getTime() + ttl * 1000).toISOString(),
      };
    },

    // Phát nội dung bằng token: xác minh chữ ký, đối chiếu fileId, kiểm tra LẠI tài khoản còn hoạt động và quyền hiện tại.
    async forToken(token, fileId) {
      let claims;
      try { claims = verifyFileUrlToken(token ?? '', config.auth); } catch { throw errors.unauthenticated('File link is invalid or expired.'); }
      if (claims.fileId !== fileId) throw errors.unauthenticated('File link is invalid or expired.');
      const user = await userRepo.findById(claims.userId);
      if (!user || user.status !== 'active') throw errors.unauthenticated('File link is invalid or expired.');
      return authorizedFile({ userId: user.userId, role: user.roleCode }, fileId);
    },

    /**
     * Xóa tệp: chỉ người tải lên hoặc Admin; tệp đang được bài học/đề thi/bài nộp tham chiếu thì KHÔNG xóa (409).
     * Xóa mềm trong DB (giữ dấu vết) và xóa nội dung trên đĩa.
     */
    async remove(actor, fileId, requestId) {
      const file = await loadFile(fileId);
      if (actor.role !== 'admin' && file.uploadedBy !== actor.userId) throw errors.forbidden();
      if ((await fileRepo.referenceCount(fileId)) > 0) throw errors.conflict('File is still in use and cannot be deleted.', 'FILE_IN_USE');
      await fileRepo.markDeleted(fileId);
      await storage.remove(file.storageKey).catch((err) => logger.warn('file_blob_delete_failed', { fileId, error: err.message }));
      await auditRepo.record({ actorId: actor.userId, action: 'file.delete', entityType: 'file', entityId: fileId, details: { purpose: file.purpose }, requestId });
    },
  };
}

module.exports = { createFileService, toPublicFile };
