'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const contentDisposition = require('content-disposition');

/**
 * Lưu tệp trên đĩa cục bộ. Toàn bộ logic nghiệp vụ chỉ nói chuyện với "giao diện" này
 * (newKey / moveIn / remove / exists / serve), nên sau này thay bằng object storage (S3...)
 * chỉ cần viết một adapter mới có cùng các hàm, không đụng tới logic đánh giá/bài học.
 *
 * Bố cục: <root>/files/YYYY/MM/<uuid>.<ext>   (tên do HỆ THỐNG sinh; tên client chỉ lưu để hiển thị)
 *         <root>/_tmp/                         (tệp đang tải lên, chưa kiểm tra)
 */
function createLocalStorage({ rootDir }) {
  const root = path.resolve(rootDir);
  const tmpDir = path.join(root, '_tmp');

  /**
   * Đổi storage_key thành đường dẫn tuyệt đối VÀ chắc chắn nó nằm trong thư mục gốc.
   * Dù key do hệ thống sinh, vẫn kiểm tra lại vì key đọc từ DB (có thể bị sửa/seed sai) —
   * "../../etc/passwd" hay đường dẫn tuyệt đối đều bị từ chối.
   */
  function resolveKey(key) {
    if (typeof key !== 'string' || key === '' || key.includes('\0') || path.isAbsolute(key)) throw new Error('Invalid storage key');
    const abs = path.resolve(root, key);
    if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('Storage key escapes root');
    if (abs.startsWith(tmpDir + path.sep)) throw new Error('Storage key points into temp area');
    return abs;
  }

  return {
    root,
    tmpDir,

    async init() { await fs.mkdir(tmpDir, { recursive: true }); },

    newKey(ext) {
      const d = new Date();
      const ym = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      return `files/${ym}/${crypto.randomUUID()}.${ext}`;
    },

    // Chuyển tệp tạm vào vị trí chính thức. rename() nguyên tử khi cùng ổ đĩa; khác ổ thì sao chép rồi xóa.
    async moveIn(tmpPath, key) {
      const dest = resolveKey(key);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      try {
        await fs.rename(tmpPath, dest);
      } catch (err) {
        if (err.code !== 'EXDEV') throw err;
        await fs.copyFile(tmpPath, dest);
        await fs.unlink(tmpPath);
      }
    },

    /**
     * Đọc TOÀN BỘ nội dung một tệp vào bộ nhớ (dùng cho tệp nhỏ cần phân tích như bảng import .xlsx). Từ chối tệp lớn hơn `maxBytes`
     * (kiểm tra bằng stat TRƯỚC khi đọc) để một tệp bất ngờ không làm tràn RAM. Trả null nếu tệp không còn trên đĩa.
     */
    async read(key, { maxBytes }) {
      const abs = resolveKey(key);
      let st;
      try { st = await fs.stat(abs); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
      if (st.size > maxBytes) throw new Error('File is larger than the allowed read size');
      return fs.readFile(abs);
    },

    async remove(key) {
      try { await fs.unlink(resolveKey(key)); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    },

    async exists(key) {
      try { await fs.access(resolveKey(key)); return true; } catch { return false; }
    },

    /**
     * Gửi nội dung tệp. Dùng res.sendFile nên có sẵn ETag và HTTP Range (206): trình phát audio/video
     * cần Range để tua. Adapter object storage có thể thay bằng redirect tới URL ký sẵn.
     */
    serve(res, key, { filename, contentType, inline, extraHeaders = {} }, done) {
      const abs = resolveKey(key);
      res.set({
        'Content-Type': contentType,
        'Content-Disposition': contentDisposition(filename, { type: inline ? 'inline' : 'attachment' }),
        // Chặn trình duyệt tự đoán loại nội dung và chặn mọi script nếu tệp lỡ được mở trực tiếp.
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'private, no-cache',
        ...extraHeaders,
      });
      res.sendFile(abs, { dotfiles: 'deny', cacheControl: false, acceptRanges: true, headers: {} }, done);
    },

    // Xóa tệp tạm bị bỏ quên (tải lên dở dang, tiến trình bị dừng giữa chừng).
    async cleanupTemp(maxAgeMs = 24 * 3600 * 1000) {
      let removed = 0;
      let entries = [];
      try { entries = await fs.readdir(tmpDir); } catch { return 0; }
      for (const name of entries) {
        const p = path.join(tmpDir, name);
        try {
          const st = await fs.stat(p);
          if (st.isFile() && Date.now() - st.mtimeMs > maxAgeMs) { await fs.unlink(p); removed += 1; }
        } catch { /* bỏ qua tệp biến mất giữa chừng */ }
      }
      return removed;
    },
  };
}

module.exports = { createLocalStorage };
