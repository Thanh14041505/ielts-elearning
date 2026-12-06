'use strict';
/**
 * Dọn tệp MỒ CÔI (R7 / M14): tệp đã tải lên nhưng không còn gắn vào đâu (tải lên rồi bỏ, tệp .xlsx import đã xử lý xong...).
 *
 * Vì sao cần: tệp tải lên mà chưa gắn vào bài học/bài nộp vẫn nằm trong kho (PRD mục 15), lâu dần chiếm đĩa; bài nộp Speaking lại là
 * dữ liệu riêng tư (giọng nói) nên không nên giữ thứ không cần.
 * An toàn: (1) chỉ xóa tệp cũ hơn `olderThanDays` (mặc định 7) để không xóa tệp người dùng VỪA tải lên và sắp gắn;
 * (2) KHÔNG bao giờ xóa tệp còn được bài học/nhóm câu hỏi/bài nộp tham chiếu; (3) dryRun là mặc định của lệnh dòng lệnh.
 * Thứ tự xóa: xóa nội dung trong storage TRƯỚC rồi mới đánh dấu 'deleted' trong DB; nếu giữa chừng lỗi thì dòng DB vẫn còn nên lần chạy sau
 * dọn tiếp được (storage.remove bỏ qua tệp đã mất), không bao giờ có tệp mất nội dung mà DB vẫn báo 'ready' và được coi là còn tham chiếu.
 */
const DAY_MS = 86_400_000;

async function cleanupOrphanFiles({ fileRepo, storage, now = () => new Date(), olderThanDays = 7, dryRun = true, limit = 1000 }) {
  if (!Number.isFinite(olderThanDays) || olderThanDays < 1) throw new Error('olderThanDays must be at least 1.');
  const before = new Date(now().getTime() - olderThanDays * DAY_MS);
  const orphans = await fileRepo.listOrphans({ before, limit });
  const bytes = orphans.reduce((n, f) => n + f.sizeBytes, 0);
  if (dryRun) return { dryRun: true, found: orphans.length, deleted: 0, bytes, files: orphans.map((f) => ({ id: f.fileId, purpose: f.purpose, sizeBytes: f.sizeBytes, createdAt: f.createdAt })) };
  let deleted = 0; let freed = 0;
  for (const f of orphans) {
    await storage.remove(f.storageKey);
    await fileRepo.markDeleted(f.fileId);
    deleted += 1; freed += f.sizeBytes;
  }
  return { dryRun: false, found: orphans.length, deleted, bytes: freed, hasMore: orphans.length === limit };
}

module.exports = { cleanupOrphanFiles };
