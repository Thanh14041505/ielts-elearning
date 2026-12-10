/**
 * Hỏi đáp trong lớp: nối `discussionsApi` của FE với backend thật.
 *
 * Khác biệt đã xử lý:
 *  - BE chỉ có danh sách THEO LỚP (GET /classes/:id/discussions). Trang FE có chế độ "mọi lớp của tôi" nên khi không có
 *    classId ta gọi từng lớp (API /classes đã lọc theo quyền) rồi gộp, lọc từ khóa ("q") và "của tôi" ngay ở FE, sắp theo hoạt động mới nhất.
 *  - Sửa trạng thái trả lời: BE là PATCH /discussions/:threadId/replies/:replyId (FE mock đề xuất /discussion-replies/:id).
 *  - Quyền: BE trả `permissions.{canReply,canModerate}`; FE đọc `{reply, close, moderate}`. Đóng/mở/ẩn đều thuộc người kiểm duyệt.
 *  - `className/classCode` lấy từ /classes/:id (BE không kèm trong bài).
 */
import { api } from '../client';
import { allPages, unwrap } from './common';
import { getActor } from './actor';

const classCache = new Map();
async function classInfo(classId) {
  if (!classCache.has(classId)) {
    classCache.set(classId, unwrap(api.get(`/classes/${classId}`)).catch(() => ({ id: classId, name: null, code: null })));
  }
  return classCache.get(classId);
}

function decorate(t, c) {
  const me = getActor();
  return { ...t, className: c?.name ?? null, classCode: c?.code ?? null, isMine: me ? t.author?.id === me.id : false };
}

async function detail(threadId) {
  const res = await api.get(`/discussions/${threadId}`, { pageSize: 100 });
  const t = res.data;
  const c = await classInfo(t.classId);
  const p = t.permissions || {};
  return {
    ...decorate(t, c),
    teacherReplied: (t.replies || []).some((r) => r.status === 'visible' && ['teacher', 'admin'].includes(r.author.role)),
    permissions: { reply: !!p.canReply, close: !!p.canModerate, moderate: !!p.canModerate },
  };
}

export const discussionsReal = {
  async list({ classId, status, q, mine, page = 1, pageSize = 20 } = {}) {
    const classes = classId ? [await classInfo(Number(classId))] : await allPages('/classes');
    const perClass = await Promise.all(classes.map(async (c) => {
      const rows = await allPages(`/classes/${c.id}/discussions`, status ? { status } : {}).catch(() => []);
      return rows.map((t) => decorate(t, c));
    }));
    const kw = (q || '').trim().toLowerCase();
    const me = getActor();
    const rows = perClass.flat()
      .filter((t) => (status ? true : t.status !== 'hidden'))
      .filter((t) => (!mine || t.author.id === me?.id))
      .filter((t) => !kw || `${t.title} ${t.preview || ''}`.toLowerCase().includes(kw))
      .sort((a, b) => String(b.lastActivityAt).localeCompare(String(a.lastActivityAt)));
    const p = Number(page);
    const size = Number(pageSize);
    return {
      data: rows.slice((p - 1) * size, p * size),
      pagination: { page: p, pageSize: size, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / size)) },
    };
  },

  get: detail,

  async create(classId, { title, body }) {
    const t = await unwrap(api.post(`/classes/${classId}/discussions`, { title, body }));
    return detail(t.id);
  },

  async reply(threadId, { body }) {
    await api.post(`/discussions/${threadId}/replies`, { body });
    return detail(threadId);
  },

  async setStatus(threadId, status) {
    await api.patch(`/discussions/${threadId}`, { status });
    return detail(threadId);
  },

  async setReplyStatus(threadId, replyId, status) {
    await api.patch(`/discussions/${threadId}/replies/${replyId}`, { status });
    return detail(threadId);
  },
};
