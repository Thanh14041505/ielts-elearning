'use strict';
/**
 * Chuyển dữ liệu thảo luận (M11) thành JSON công khai. Đây là "cửa ra" DUY NHẤT của thực thể thảo luận:
 * chỉ field được liệt kê ở đây mới ra khỏi API (không lộ email tác giả, không lộ cột nội bộ).
 *
 * Nội dung bài/trả lời là VĂN BẢN THUẦN (quyết định PRD 13.4): server lưu và trả đúng như người dùng gõ, KHÔNG lọc HTML.
 * Vì vậy FE bắt buộc hiển thị bằng cách escape (React mặc định đã escape; đừng dùng dangerouslySetInnerHTML).
 */
const { iso } = require('../../utils/dto');

const PREVIEW_LENGTH = 200;
// Cắt theo KÝ TỰ (code point) chứ không theo đơn vị UTF-16, để không chẻ đôi emoji/ký tự ngoài BMP; khớp LEFT() của MySQL.
const previewOf = (body) => Array.from(body).slice(0, PREVIEW_LENGTH).join('');

const toAuthor = (r) => ({ id: r.authorId, fullName: r.authorName, role: r.authorRole });

// Một dòng trong danh sách bài của lớp (không kèm toàn bộ nội dung, chỉ `preview`).
const toThreadItem = (t) => ({
  id: t.threadId, classId: t.classId, title: t.title, preview: t.preview ?? previewOf(t.body), status: t.status, author: toAuthor(t),
  replyCount: t.replyCount, lastActivityAt: iso(t.lastActivityAt), createdAt: iso(t.createdAt), updatedAt: iso(t.updatedAt),
});

// Chi tiết một bài: đầy đủ nội dung + cờ quyền để FE ẩn/hiện nút (CHỈ để tiện giao diện, server vẫn kiểm quyền ở mọi request).
const toThreadDetail = (t, permissions) => ({
  id: t.threadId, classId: t.classId, title: t.title, body: t.body, status: t.status, author: toAuthor(t),
  replyCount: t.replyCount, lastActivityAt: iso(t.lastActivityAt), createdAt: iso(t.createdAt), updatedAt: iso(t.updatedAt), permissions,
});

const toReply = (r, canDelete) => ({
  id: r.replyId, threadId: r.threadId, body: r.body, status: r.status, author: toAuthor(r), createdAt: iso(r.createdAt), canDelete,
});

module.exports = { PREVIEW_LENGTH, previewOf, toThreadItem, toThreadDetail, toReply };
