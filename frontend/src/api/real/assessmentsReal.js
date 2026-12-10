/**
 * Đề thi / bài tập: nối `assessmentsApi` của FE với backend thật (/assessments).
 *
 * Khác biệt đã xử lý:
 *  - FE gửi CẢ CÂY phần/câu hỏi trong một request. BE nhận cả cây trong MỘT transaction: tạo đề = POST /assessments kèm `sections`;
 *    sửa cấu trúc đề nháp = PUT /assessments/:id/structure (hoặc được cây mới, hoặc giữ nguyên cây cũ; không để lại đề dở).
 *    Đề đã công bố không đổi được cấu trúc (đúng PRD).
 *  - Tên field: FE `assessmentType` = BE `type`; BE chỉ nhận `skillCode` ở phần; BE không cho đặt điểm riêng từng câu
 *    (điểm lấy từ câu trong ngân hàng), nên `points` FE gửi lên bị bỏ qua.
 *  - Danh sách BE đã kèm `sectionCount`/`questionCount`/`totalPoints` nên không cần gọi chi tiết từng đề.
 */
import { api } from '../client';
import { compact, MANUAL_TYPES, unwrap } from './common';

/** BE -> FE: đổi tên field và dựng `question` tóm tắt cho từng câu như builder đang đọc. */
export function toFeAssessment(a) {
  if (!a) return a;
  const sections = a.sections?.map((s) => ({
    ...s,
    questions: s.questions?.map((q) => ({
      ...q,
      question: { id: q.questionId, skill: s.skill, difficulty: null, topicName: null, status: q.questionStatus, content: q.content },
      contentSnapshot: q.content,
    })),
  }));
  const qs = sections?.flatMap((s) => s.questions || []) || [];
  return {
    ...a,
    assessmentType: a.type,
    sections,
    sectionCount: a.sections?.length ?? a.sectionCount ?? 0,
    manualGradedCount: qs.filter((q) => MANUAL_TYPES.includes(q.type)).length,
  };
}

const META_DRAFT = ['title', 'description', 'instructions', 'timeLimitMinutes', 'opensAt', 'closesAt', 'maxAttempts', 'releasePolicy', 'randomizeQuestions', 'shuffleOptions'];
// Sau khi công bố BE chỉ cho đổi các field này (phần còn lại đã đóng băng).
const META_PUBLISHED = ['title', 'description', 'instructions', 'opensAt', 'closesAt', 'releasePolicy', 'resultsReleased'];

async function getRaw(id) {
  return unwrap(api.get(`/assessments/${id}`));
}

/** Cây phần/câu của FE -> cây BE (`questionIds`); điểm từng câu do BE lấy từ ngân hàng câu hỏi nên `points` FE gửi bị bỏ qua. */
function toBeSections(sections = []) {
  return sections.map((s) => compact({
    skillCode: s.skill, title: (s.title || '').trim() || s.skill, instructions: s.instructions || undefined,
    timeLimitMinutes: s.timeLimitMinutes ? Number(s.timeLimitMinutes) : undefined,
    questionIds: (s.questions || []).map((q) => Number(q.questionId)),
  }));
}

function pick(body, keys) {
  return compact(Object.fromEntries(keys.filter((k) => k in body).map((k) => [k, body[k]])));
}

/** Với field cho phép null khi sửa (xóa giá trị): '' hoặc null => null. */
function nullable(body, keys) {
  return Object.fromEntries(keys.filter((k) => k in body).map((k) => [k, body[k] === '' || body[k] === undefined ? null : body[k]]));
}

export const assessmentsReal = {
  async list({ page = 1, pageSize = 20, q, assessmentType, classId, status } = {}) {
    const res = await api.get('/assessments', { page, pageSize, q, type: assessmentType, classId, status });
    return { data: res.data.map(toFeAssessment), pagination: res.pagination };
  },

  async get(id) {
    return toFeAssessment(await getRaw(id));
  },

  async create(body) {
    const meta = compact({
      type: body.assessmentType, title: body.title, description: body.description, instructions: body.instructions,
      isPublicPractice: !!body.isPublicPractice,
      classId: body.isPublicPractice ? undefined : (body.classId ? Number(body.classId) : undefined),
      timeLimitMinutes: body.timeLimitMinutes ? Number(body.timeLimitMinutes) : undefined,
      opensAt: body.opensAt, closesAt: body.closesAt,
      maxAttempts: body.maxAttempts ? Number(body.maxAttempts) : undefined, releasePolicy: body.releasePolicy,
      randomizeQuestions: !!body.randomizeQuestions, shuffleOptions: !!body.shuffleOptions,
    });
    const sections = toBeSections(body.sections);
    const created = await unwrap(api.post('/assessments', sections.length ? { ...meta, sections } : meta));
    return toFeAssessment(created);
  },

  async update(id, body) {
    const cur = await getRaw(id);
    const draft = cur.status === 'draft';
    const metaBody = { ...body, type: body.assessmentType ?? body.type };
    const patch = {
      ...pick(metaBody, draft ? [...META_DRAFT, 'type'] : META_PUBLISHED),
      ...nullable(metaBody, ['description', 'instructions', 'timeLimitMinutes', 'opensAt', 'closesAt'].filter((k) => (draft ? META_DRAFT : META_PUBLISHED).includes(k))),
    };
    if (draft) {
      ['maxAttempts', 'timeLimitMinutes'].forEach((k) => { if (patch[k] != null) patch[k] = Number(patch[k]); });
    }
    if (Object.keys(patch).length) await api.patch(`/assessments/${id}`, patch);
    if (draft && Array.isArray(body.sections)) await api.put(`/assessments/${id}/structure`, { sections: toBeSections(body.sections) });
    return assessmentsReal.get(id);
  },

  async publish(id) {
    await api.post(`/assessments/${id}/publish`);
    return assessmentsReal.get(id);
  },

  async archive(id) {
    await api.patch(`/assessments/${id}`, { status: 'archived' });
    return assessmentsReal.get(id);
  },
};
