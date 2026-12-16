'use strict';
/**
 * Repository thảo luận lớp (M11). Dùng 2 bảng có sẵn `discussion_threads`, `discussion_replies` (KHÔNG đổi schema).
 *
 * Trạng thái (cột `status`):
 *  - bài: open (đang mở) | closed (đóng, không trả lời thêm) | hidden (ẩn: kiểm duyệt HOẶC chính tác giả xóa mềm);
 *  - trả lời: visible | hidden.
 * Không có xóa cứng: mọi "xóa" là chuyển sang hidden, dữ liệu vẫn còn để truy vết/khôi phục.
 *
 * ĐỒNG THỜI: chỗ duy nhất có thể "đua" là trả lời vào bài vừa bị đóng/ẩn. Vì vậy chèn trả lời là MỘT câu
 * INSERT ... SELECT ... WHERE status = 'open' (kiểm tra và ghi nguyên tử, không có khoảng hở giữa "đọc" và "ghi"),
 * thay vì "SELECT rồi INSERT" ở service. Tương tự khi tác giả sửa nội dung: điều kiện status = 'open' nằm ngay trong UPDATE.
 */
const mapThread = (r) => r && ({
  threadId: Number(r.thread_id), classId: Number(r.class_id), authorId: Number(r.author_id), authorName: r.full_name, authorRole: r.role_code,
  title: r.title, body: r.body, preview: r.preview, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  replyCount: Number(r.reply_count), lastActivityAt: r.last_activity,
});
const mapReply = (r) => r && ({
  replyId: Number(r.reply_id), threadId: Number(r.thread_id), authorId: Number(r.author_id), authorName: r.full_name, authorRole: r.role_code,
  body: r.body, status: r.status, createdAt: r.created_at,
});

// Phần SELECT dùng chung: kèm tác giả, số trả lời HIỂN THỊ và mốc hoạt động gần nhất (bài hoặc trả lời hiển thị mới nhất).
const THREAD_SELECT = `SELECT t.thread_id, t.class_id, t.author_id, t.title, t.body, LEFT(t.body, 200) AS preview, t.status, t.created_at, t.updated_at,
    u.full_name, r.code AS role_code,
    (SELECT COUNT(*) FROM discussion_replies x WHERE x.thread_id = t.thread_id AND x.status = 'visible') AS reply_count,
    COALESCE((SELECT MAX(x.created_at) FROM discussion_replies x WHERE x.thread_id = t.thread_id AND x.status = 'visible'), t.created_at) AS last_activity
  FROM discussion_threads t JOIN users u ON u.user_id = t.author_id JOIN roles r ON r.role_id = u.role_id`;

function createDiscussionRepository(pool) {
  return {
    async findThread(threadId) {
      const [rows] = await pool.execute(`${THREAD_SELECT} WHERE t.thread_id = ?`, [threadId]);
      return mapThread(rows[0]);
    },

    /**
     * Danh sách bài của một lớp, mới hoạt động nhất trước (hòa thì id lớn hơn trước để thứ tự ổn định).
     * includeHidden=false (học viên): không bao giờ trả bài hidden, kể cả khi lọc status=hidden (khi đó rỗng).
     */
    async listThreads({ classId, includeHidden, status, keyword, authorId, page, pageSize }) {
      const where = ['t.class_id = ?']; const params = [classId];
      if (!includeHidden) where.push("t.status <> 'hidden'");
      if (status) { where.push('t.status = ?'); params.push(status); }
      if (authorId) { where.push('t.author_id = ?'); params.push(authorId); }
      if (keyword) {
        // Thoát % _ \ để từ khóa người dùng gõ là chữ thường, không thành ký tự đại diện. `\` là ký tự thoát mặc định
        // của LIKE ở cả MySQL 8 lẫn MariaDB nên không cần ESCAPE (tránh khác biệt giữa hai hệ).
        const like = `%${keyword.replace(/[\\%_]/g, '\\$&')}%`;
        where.push('(t.title LIKE ? OR t.body LIKE ?)'); params.push(like, like);
      }
      const clause = where.join(' AND ');
      const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM discussion_threads t WHERE ${clause}`, params);
      const [rows] = await pool.query(`${THREAD_SELECT} WHERE ${clause} ORDER BY last_activity DESC, t.thread_id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapThread), total: Number(total) };
    },

    async createThread({ classId, authorId, title, body, createdAt }) {
      const [res] = await pool.execute(
        'INSERT INTO discussion_threads (class_id, author_id, title, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, \'open\', ?, ?)',
        [classId, authorId, title, body, createdAt, createdAt]);
      return Number(res.insertId);
    },

    // Tác giả sửa nội dung: chỉ khi bài còn `open` (điều kiện nằm trong UPDATE nên nguyên tử). Trả true nếu đã sửa.
    async updateThreadContent({ threadId, title, body, updatedAt }) {
      const sets = []; const params = [];
      if (title !== undefined) { sets.push('title = ?'); params.push(title); }
      if (body !== undefined) { sets.push('body = ?'); params.push(body); }
      const [res] = await pool.execute(`UPDATE discussion_threads SET ${sets.join(', ')}, updated_at = ? WHERE thread_id = ? AND status = 'open'`, [...params, updatedAt, threadId]);
      return res.affectedRows === 1;
    },

    // Đổi trạng thái (kiểm duyệt/xóa mềm). `updated_at = updated_at` để việc kiểm duyệt KHÔNG giả làm "tác giả vừa sửa bài".
    async setThreadStatus(threadId, status) {
      await pool.execute('UPDATE discussion_threads SET status = ?, updated_at = updated_at WHERE thread_id = ?', [status, threadId]);
    },

    // Trả lời của một bài, cũ nhất trước (đọc như một cuộc trò chuyện). includeHidden=false: chỉ trả lời hiển thị.
    async listReplies({ threadId, includeHidden, page, pageSize }) {
      const clause = includeHidden ? 'x.thread_id = ?' : "x.thread_id = ? AND x.status = 'visible'";
      const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM discussion_replies x WHERE ${clause}`, [threadId]);
      const [rows] = await pool.query(
        `SELECT x.reply_id, x.thread_id, x.author_id, x.body, x.status, x.created_at, u.full_name, r.code AS role_code
           FROM discussion_replies x JOIN users u ON u.user_id = x.author_id JOIN roles r ON r.role_id = u.role_id
          WHERE ${clause} ORDER BY x.created_at, x.reply_id LIMIT ? OFFSET ?`, [threadId, pageSize, (page - 1) * pageSize]);
      return { rows: rows.map(mapReply), total: Number(total) };
    },

    async findReply(replyId) {
      const [rows] = await pool.execute(
        `SELECT x.reply_id, x.thread_id, x.author_id, x.body, x.status, x.created_at, u.full_name, r.code AS role_code
           FROM discussion_replies x JOIN users u ON u.user_id = x.author_id JOIN roles r ON r.role_id = u.role_id WHERE x.reply_id = ?`, [replyId]);
      return mapReply(rows[0]);
    },

    // Chèn trả lời CHỈ KHI bài đang `open` (nguyên tử). Trả id, hoặc null nếu bài đã đóng/ẩn/không còn.
    async addReply({ threadId, authorId, body, createdAt }) {
      const [res] = await pool.execute(
        `INSERT INTO discussion_replies (thread_id, author_id, body, status, created_at)
           SELECT t.thread_id, ?, ?, 'visible', ? FROM discussion_threads t WHERE t.thread_id = ? AND t.status = 'open'`,
        [authorId, body, createdAt, threadId]);
      return res.affectedRows === 1 ? Number(res.insertId) : null;
    },

    async setReplyStatus(replyId, status) {
      await pool.execute('UPDATE discussion_replies SET status = ? WHERE reply_id = ?', [status, replyId]);
    },
  };
}

module.exports = { createDiscussionRepository };
