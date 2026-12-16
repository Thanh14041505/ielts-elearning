'use strict';
const { errors } = require('../utils/errors');
const { buildPagination } = require('../utils/pagination');
const { floorToSecond } = require('../modules/attempt/ordering');
const { toThreadItem, toThreadDetail, toReply } = require('../modules/discussion/discussionView');

/**
 * Thảo luận lớp (M11). Quy tắc đã chốt (PRD 13.4), tóm tắt:
 *
 *  ĐỌC     : Admin, Manager, giáo viên CỦA lớp, học viên đang ghi danh (đúng quy tắc xem lớp: `access.assertCanViewClass`).
 *  VIẾT    : Admin, giáo viên của lớp, học viên ghi danh. Manager chỉ XEM (như mọi nơi khác trong hệ thống).
 *  SỬA nội dung bài : CHỈ tác giả (kể cả khi tác giả là giáo viên), khi bài còn `open`. Admin/giáo viên không sửa lời người khác:
 *            họ kiểm duyệt bằng cách ẨN/ĐÓNG, để không ai "đặt lời vào miệng" người khác.
 *  KIỂM DUYỆT (đóng/ẩn/mở lại bài, ẩn/hiện trả lời) : Admin + giáo viên của lớp ("moderator").
 *  XÓA MỀM : tác giả hoặc moderator. Chỉ đổi `status` sang hidden, không xóa dòng. Tác giả KHÔNG tự khôi phục được
 *            (nếu được, tác giả sẽ "gỡ ẩn" bài mà moderator đã ẩn).
 *  KHÔNG LỘ SỰ TỒN TẠI: người không xem được lớp, hoặc học viên với bài/trả lời đã ẩn => 404 (không phải 403).
 *  Lớp `archived`: không viết thêm (409 CLASS_ARCHIVED); kiểm duyệt/xóa mềm vẫn được. Bài không còn `open`: không trả lời (409 THREAD_NOT_OPEN).
 */
function createDiscussionService({ discussionRepo, classRepo, access, auditRepo, now = () => new Date() }) {
  // Mọi mốc lưu đều cắt về giây (MySQL làm tròn mili-giây, sẽ lệch với bản giả lập nếu không cắt).
  const stamp = () => floorToSecond(now());

  async function loadClass(classId) {
    const cls = await classRepo.findById(classId);
    if (!cls) throw errors.notFound('Class not found.');
    return cls;
  }
  const isModerator = async (actor, cls) => actor.role === 'admin' || (actor.role === 'teacher' && classRepo.isTeacherOfClass(actor.userId, cls.classId));

  // Ghi bài/trả lời/sửa: Manager chỉ xem; lớp đã lưu trữ thì đóng băng.
  function assertCanWrite(actor, cls) {
    if (!['admin', 'teacher', 'student'].includes(actor.role)) throw errors.forbidden();
    if (cls.status === 'archived') throw errors.conflict('This class is archived; discussions are read-only.', 'CLASS_ARCHIVED');
  }

  /**
   * Nạp bài + kiểm tra quyền xem. Lỗi quyền xem bị đổi thành 404 để người ngoài lớp không dò được bài nào tồn tại.
   * Học viên không thấy bài đã ẩn (kể cả bài do chính họ xóa).
   */
  async function loadThread(actor, threadId) {
    const thread = await discussionRepo.findThread(threadId);
    if (!thread) throw errors.notFound('Thread not found.');
    const cls = await classRepo.findById(thread.classId);
    try { await access.assertCanViewClass(actor, cls); } catch (e) { throw e.status === 403 ? errors.notFound('Thread not found.') : e; }
    const moderator = await isModerator(actor, cls);
    const seesHidden = moderator || actor.role === 'manager';
    if (thread.status === 'hidden' && !seesHidden) throw errors.notFound('Thread not found.');
    return { thread, cls, moderator, seesHidden };
  }

  // Cờ quyền cho FE ẩn/hiện nút. CHỈ để tiện giao diện; server kiểm quyền lại ở mọi request.
  function permissionsOf(actor, { thread, cls, moderator }) {
    const author = thread.authorId === actor.userId;
    const writable = ['admin', 'teacher', 'student'].includes(actor.role) && cls.status !== 'archived';
    return {
      canReply: writable && thread.status === 'open',
      canEdit: author && writable && thread.status === 'open',
      canDelete: (author || moderator) && thread.status !== 'hidden',
      canModerate: moderator,
    };
  }
  const detailOf = (actor, ctx) => toThreadDetail(ctx.thread, permissionsOf(actor, ctx));

  return {
    async list(actor, classId, query) {
      const cls = await loadClass(classId);
      await access.assertCanViewClass(actor, cls);
      const seesHidden = (await isModerator(actor, cls)) || actor.role === 'manager';
      const { rows, total } = await discussionRepo.listThreads({
        classId, includeHidden: seesHidden, status: query.status, keyword: query.q, authorId: query.mine ? actor.userId : undefined, page: query.page, pageSize: query.pageSize,
      });
      return { items: rows.map(toThreadItem), pagination: buildPagination(query, total) };
    },

    async create(actor, classId, { title, body }, requestId) {
      const cls = await loadClass(classId);
      await access.assertCanViewClass(actor, cls);
      assertCanWrite(actor, cls);
      const threadId = await discussionRepo.createThread({ classId, authorId: actor.userId, title, body, createdAt: stamp() });
      await auditRepo.record({ actorId: actor.userId, action: 'discussion.thread.create', entityType: 'discussion_thread', entityId: threadId, details: { classId }, requestId });
      return detailOf(actor, await loadThread(actor, threadId));
    },

    // Chi tiết bài + trả lời (cũ nhất trước, phân trang theo TRẢ LỜI). Học viên không thấy trả lời đã ẩn.
    async get(actor, threadId, query) {
      const ctx = await loadThread(actor, threadId);
      const { rows, total } = await discussionRepo.listReplies({ threadId, includeHidden: ctx.seesHidden, page: query.page, pageSize: query.pageSize });
      const replies = rows.map((r) => toReply(r, r.status === 'visible' && (r.authorId === actor.userId || ctx.moderator)));
      return { data: { ...detailOf(actor, ctx), replies }, pagination: buildPagination(query, total) };
    },

    /**
     * PATCH một bài. Hai nhóm field với hai quyền khác nhau; kiểm tra HẾT quyền trước khi ghi bất cứ thứ gì,
     * để một request nửa được nửa không không bao giờ để lại trạng thái dở dang.
     */
    async update(actor, threadId, patch, requestId) {
      const ctx = await loadThread(actor, threadId);
      const { thread, cls, moderator } = ctx;
      const hasContent = patch.title !== undefined || patch.body !== undefined;
      const hasStatus = patch.status !== undefined;
      if (hasContent) {
        if (thread.authorId !== actor.userId) throw errors.forbidden('Only the author can edit this thread.');
        assertCanWrite(actor, cls);
        if (thread.status !== 'open') throw errors.conflict('Only open threads can be edited.', 'THREAD_NOT_OPEN');
      }
      if (hasStatus && !moderator) throw errors.forbidden('Only the class teacher or an admin can moderate threads.');

      if (hasContent) {
        const ok = await discussionRepo.updateThreadContent({ threadId, title: patch.title, body: patch.body, updatedAt: stamp() });
        if (!ok) throw errors.conflict('Only open threads can be edited.', 'THREAD_NOT_OPEN'); // bài vừa bị đóng/ẩn giữa chừng
      }
      if (hasStatus && patch.status !== thread.status) {
        await discussionRepo.setThreadStatus(threadId, patch.status);
        await auditRepo.record({ actorId: actor.userId, action: 'discussion.thread.set_status', entityType: 'discussion_thread', entityId: threadId, details: { classId: thread.classId, from: thread.status, to: patch.status }, requestId });
      }
      return detailOf(actor, await loadThread(actor, threadId));
    },

    // Xóa mềm một bài (tác giả hoặc moderator). Idempotent với moderator; tác giả đã xóa rồi thì bài là 404 với họ.
    async remove(actor, threadId, requestId) {
      const { thread, moderator } = await loadThread(actor, threadId);
      if (thread.authorId !== actor.userId && !moderator) throw errors.forbidden('Only the author or the class teacher can delete this thread.');
      if (thread.status !== 'hidden') {
        await discussionRepo.setThreadStatus(threadId, 'hidden');
        await auditRepo.record({ actorId: actor.userId, action: 'discussion.thread.hide', entityType: 'discussion_thread', entityId: threadId, details: { classId: thread.classId, from: thread.status, by: moderator ? 'moderator' : 'author' }, requestId });
      }
    },

    async addReply(actor, threadId, { body }, requestId) {
      const { thread, cls } = await loadThread(actor, threadId);
      assertCanWrite(actor, cls);
      if (thread.status !== 'open') throw errors.conflict('This thread is not open for replies.', 'THREAD_NOT_OPEN');
      // Chốt chặn nguyên tử ở repository: nếu bài bị đóng/ẩn ngay sau lần đọc ở trên thì chèn không xảy ra (trả null).
      const replyId = await discussionRepo.addReply({ threadId, authorId: actor.userId, body, createdAt: stamp() });
      if (replyId === null) throw errors.conflict('This thread is not open for replies.', 'THREAD_NOT_OPEN');
      await auditRepo.record({ actorId: actor.userId, action: 'discussion.reply.create', entityType: 'discussion_reply', entityId: replyId, details: { threadId, classId: thread.classId }, requestId });
      return toReply(await discussionRepo.findReply(replyId), true);
    },

    // Ẩn/hiện một trả lời: chỉ moderator.
    async setReplyStatus(actor, threadId, replyId, status, requestId) {
      const { thread, moderator } = await loadThread(actor, threadId);
      if (!moderator) throw errors.forbidden('Only the class teacher or an admin can moderate replies.');
      const reply = await discussionRepo.findReply(replyId);
      if (!reply || reply.threadId !== threadId) throw errors.notFound('Reply not found.');
      if (reply.status !== status) {
        await discussionRepo.setReplyStatus(replyId, status);
        await auditRepo.record({ actorId: actor.userId, action: 'discussion.reply.set_status', entityType: 'discussion_reply', entityId: replyId, details: { threadId, classId: thread.classId, from: reply.status, to: status }, requestId });
      }
      return toReply(await discussionRepo.findReply(replyId), status === 'visible');
    },

    // Xóa mềm một trả lời (tác giả hoặc moderator). Học viên không thấy trả lời đã ẩn nên với họ nó là 404.
    async removeReply(actor, threadId, replyId, requestId) {
      const { thread, moderator, seesHidden } = await loadThread(actor, threadId);
      const reply = await discussionRepo.findReply(replyId);
      if (!reply || reply.threadId !== threadId || (reply.status === 'hidden' && !seesHidden)) throw errors.notFound('Reply not found.');
      if (reply.authorId !== actor.userId && !moderator) throw errors.forbidden('Only the author or the class teacher can delete this reply.');
      if (reply.status !== 'hidden') {
        await discussionRepo.setReplyStatus(replyId, 'hidden');
        await auditRepo.record({ actorId: actor.userId, action: 'discussion.reply.hide', entityType: 'discussion_reply', entityId: replyId, details: { threadId, classId: thread.classId, by: moderator ? 'moderator' : 'author' }, requestId });
      }
    },
  };
}

module.exports = { createDiscussionService };
