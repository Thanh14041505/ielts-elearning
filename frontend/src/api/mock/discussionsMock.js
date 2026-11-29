/**
 * API GIẢ cho Hỏi đáp trong lớp (PRD COMM-01, COMM-02; API_CONTRACT mục 7). Tắt bằng VITE_USE_MOCK_DISCUSSIONS=false.
 * Bảng tương ứng trong SQL: discussion_threads (status open|closed|hidden), discussion_replies (status visible|hidden).
 *
 * Quy tắc mô phỏng (backend thật phải kiểm tra phía server):
 *  - COMM-02: chỉ thành viên lớp mới xem/đăng — học viên đã ghi danh, giáo viên được phân công;
 *    Admin và Cán bộ quản lý xem được mọi lớp. Phạm vi lớp lấy từ API THẬT /classes (đã lọc theo quyền).
 *  - Đăng câu hỏi / trả lời: học viên, giáo viên của lớp, Admin. Cán bộ quản lý chỉ xem.
 *  - Chủ đề đã đóng: không trả lời thêm được (đến khi mở lại).
 *  - Đóng / mở lại: người hỏi, giáo viên của lớp, Admin.
 *  - Ẩn / hiện (kiểm duyệt) chủ đề và câu trả lời: giáo viên của lớp, Admin. Nội dung bị ẩn học viên không thấy.
 */
import { api, ApiError } from '../client';
import { getMockActor } from './attemptsMock';

const KEY = 'mock.discussions.v1';
const err = (status, code, message, details) => new ApiError({ status, code, message, details });
const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
const now = () => new Date().toISOString();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* bỏ qua */
  }
  return [];
}
let db = load();
let seq = { t: Math.max(0, ...db.map((t) => t.id)), r: Math.max(0, ...db.flatMap((t) => t.replies.map((r) => r.id))) };
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* bỏ qua */
  }
}

function actor() {
  const me = getMockActor();
  if (!me) throw err(401, 'UNAUTHENTICATED', 'Not signed in.');
  return me;
}
const isModerator = (me) => ['admin', 'teacher'].includes(me.role);
const canPost = (me) => ['admin', 'teacher', 'student'].includes(me.role);

/** Lớp người dùng được truy cập: API thật /classes đã lọc (học viên: lớp đã ghi danh; GV: lớp phụ trách). */
async function visibleClasses() {
  const out = [];
  for (let page = 1; ; page += 1) {
    const res = await api.get('/classes', { page, pageSize: 100 });
    out.push(...res.data);
    if (page >= (res.pagination?.totalPages || 1)) return new Map(out.map((c) => [c.id, c]));
  }
}

async function requireClass(classId) {
  const classes = await visibleClasses();
  const c = classes.get(Number(classId));
  if (!c) throw err(403, 'FORBIDDEN', 'Bạn không thuộc lớp này.');
  return c;
}

async function loadThread(threadId) {
  const me = actor();
  const t = db.find((x) => x.id === Number(threadId));
  if (!t) throw err(404, 'NOT_FOUND', 'Không tìm thấy chủ đề.');
  const c = await requireClass(t.classId);
  // Chủ đề bị ẩn: chỉ người kiểm duyệt (và Manager theo dõi) thấy.
  if (t.status === 'hidden' && me.role === 'student') throw err(404, 'NOT_FOUND', 'Không tìm thấy chủ đề.');
  return { me, t, c };
}

function validate(fields) {
  const details = [];
  for (const [field, value, min, max, label] of fields) {
    const v = (value ?? '').trim();
    if (v.length < min) details.push({ in: 'body', field, message: min <= 1 ? `${label} không được để trống` : `${label} tối thiểu ${min} ký tự` });
    else if (v.length > max) details.push({ in: 'body', field, message: `${label} tối đa ${max} ký tự` });
  }
  if (details.length) throw err(422, 'VALIDATION_ERROR', 'Please check the submitted fields.', details);
}

const person = (me) => ({ id: me.id, fullName: me.fullName, role: me.role });

function summary(t, c, me) {
  const visible = t.replies.filter((r) => r.status === 'visible');
  return {
    id: t.id, classId: t.classId, className: c?.name ?? null, classCode: c?.code ?? null,
    title: t.title, status: t.status, author: t.author,
    replyCount: visible.length,
    teacherReplied: visible.some((r) => ['teacher', 'admin'].includes(r.author.role)),
    createdAt: t.createdAt, lastActivityAt: t.lastActivityAt,
    isMine: t.author.id === me.id,
  };
}

function detail(t, c, me) {
  const mod = isModerator(me) || me.role === 'manager';
  return {
    ...summary(t, c, me),
    body: t.body,
    replies: t.replies.filter((r) => mod || r.status === 'visible'),
    permissions: {
      reply: canPost(me) && t.status === 'open',
      close: t.status !== 'hidden' && (isModerator(me) || t.author.id === me.id),
      moderate: isModerator(me),
    },
  };
}

export const discussionsMock = {
  /**
   * Danh sách chủ đề trong các lớp của tôi. query = { classId?, status?: 'open'|'closed'|'hidden', q?, mine?, page?, pageSize? }
   * (Đề xuất BE: GET /discussions; còn GET /classes/:classId/discussions là trường hợp có classId.)
   */
  async list({ classId, status, q, mine, page = 1, pageSize = 20 } = {}) {
    const me = actor();
    const classes = await visibleClasses();
    const kw = (q || '').trim().toLowerCase();
    let rows = db.filter((t) => classes.has(t.classId)
      && (!classId || t.classId === Number(classId))
      && (status ? t.status === status : t.status !== 'hidden')
      && (me.role !== 'student' || t.status !== 'hidden')
      && (!mine || t.author.id === me.id)
      && (!kw || `${t.title} ${t.body}`.toLowerCase().includes(kw)));
    rows = rows.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt)).map((t) => summary(t, classes.get(t.classId), me));
    const p = Number(page);
    const size = Number(pageSize);
    return delay({
      data: rows.slice((p - 1) * size, p * size),
      pagination: { page: p, pageSize: size, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / size)) },
    });
  },

  async get(threadId) {
    const { me, t, c } = await loadThread(threadId);
    return delay(detail(t, c, me));
  },

  /** POST /classes/:classId/discussions  body = { title, body } */
  async create(classId, { title, body }) {
    const me = actor();
    if (!canPost(me)) throw err(403, 'FORBIDDEN', 'Cán bộ quản lý chỉ xem hỏi đáp.');
    await requireClass(classId);
    validate([['title', title, 5, 200, 'Tiêu đề'], ['body', body, 1, 5000, 'Nội dung']]);
    const t = {
      id: ++seq.t, classId: Number(classId), author: person(me), title: title.trim(), body: body.trim(),
      status: 'open', createdAt: now(), lastActivityAt: now(), replies: [],
    };
    db.push(t);
    save();
    return discussionsMock.get(t.id);
  },

  /** POST /discussions/:threadId/replies  body = { body } */
  async reply(threadId, { body }) {
    const { me, t, c } = await loadThread(threadId);
    if (!canPost(me)) throw err(403, 'FORBIDDEN', 'Cán bộ quản lý chỉ xem hỏi đáp.');
    if (t.status !== 'open') throw err(409, 'CONFLICT', 'Chủ đề đã đóng, không thể trả lời thêm.');
    validate([['body', body, 1, 5000, 'Nội dung trả lời']]);
    t.replies.push({ id: ++seq.r, author: person(me), body: body.trim(), status: 'visible', createdAt: now() });
    t.lastActivityAt = now();
    save();
    return delay(detail(t, c, me));
  },

  /** PATCH /discussions/:threadId  body = { status: 'open'|'closed'|'hidden' } */
  async setStatus(threadId, status) {
    const { me, t, c } = await loadThread(threadId);
    if (!['open', 'closed', 'hidden'].includes(status)) throw err(422, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ.', [{ in: 'body', field: 'status', message: 'open | closed | hidden' }]);
    const hiding = status === 'hidden' || t.status === 'hidden';
    if (hiding ? !isModerator(me) : !(isModerator(me) || t.author.id === me.id)) {
      throw err(403, 'FORBIDDEN', hiding ? 'Chỉ giáo viên của lớp hoặc Admin được ẩn/hiện chủ đề.' : 'Chỉ người hỏi hoặc giáo viên được đóng/mở chủ đề.');
    }
    t.status = status;
    save();
    return delay(detail(t, c, me));
  },

  /** PATCH /discussion-replies/:replyId  body = { status: 'visible'|'hidden' } */
  async setReplyStatus(threadId, replyId, status) {
    const { me, t, c } = await loadThread(threadId);
    if (!isModerator(me)) throw err(403, 'FORBIDDEN', 'Chỉ giáo viên của lớp hoặc Admin được ẩn câu trả lời.');
    const r = t.replies.find((x) => x.id === Number(replyId));
    if (!r) throw err(404, 'NOT_FOUND', 'Không tìm thấy câu trả lời.');
    r.status = status === 'hidden' ? 'hidden' : 'visible';
    save();
    return delay(detail(t, c, me));
  },
};
