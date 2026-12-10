/**
 * Ngân hàng câu hỏi: nối `questionsApi` của FE với backend thật (/questions, /topics).
 *
 * Khác biệt đã xử lý (đối chiếu backend/src/validators/questionBankValidators.js + modules/questionBank/questionSchemas.js):
 *  - Tạo mới: BE nhận `skillCode` (FE dùng `skill`); `skillCode`/`type` KHÔNG sửa được sau khi tạo (schema .strict()).
 *  - essay/file_submission: BE tự gắn rubric theo dạng (4 tiêu chí IELTS) và KHÔNG nhận `rubric`/`answerKey` từ client.
 *    BE cần thêm `content.responseType` ('long_text' | 'file'); FE dùng `allowedTypes`, BE dùng `allowedExtensions`.
 *  - `matching`: BE lưu MỖI MỤC là một câu (docs/FE_HANDOFF_ATTEMPT.md mục 9.1), khác mô hình "một câu nhiều mục" của mock. Form soạn bộ ghép nối
 *    gọi `createMatchingSet` (POST /question-groups kèm `questions`, một transaction). Từng mục đã có sửa như trắc nghiệm qua `update`.
 *    Tạo `matching` lẻ theo mô hình mock (items/options/pairs) vẫn bị từ chối rõ ràng.
 *  - `multiple_select`: nội dung/đáp án đúng như BE (`selectCount`, `answers`), đi thẳng qua create/update.
 *  - Import hàng loạt: FE đã đọc Excel/CSV ở trình duyệt nên ở đây tạo từng câu qua POST /questions (BE kiểm tra lại từng dòng).
 *    BE còn có luồng import nguyên tệp .xlsx (POST /files + POST /questions/import), chưa dùng ở FE.
 */
import { api, ApiError } from '../client';
import { compact, notSupported, unwrap } from './common';

const WRITABLE = ['multiple_choice', 'true_false_not_given', 'fill_blank', 'short_answer', 'essay', 'file_submission', 'multiple_select'];
const FILE_RESPONSE = 'file';

let topicCache = null;
async function topicsMap() {
  if (!topicCache) {
    topicCache = unwrap(api.get('/topics')).catch((e) => { topicCache = null; throw e; });
  }
  return new Map((await topicCache).map((t) => [t.id, t.name]));
}

/** BE -> FE: thêm tên chủ đề, đổi rubric/nội dung về hình dạng mà form soạn câu hỏi đọc. */
function toFe(q, topics) {
  const out = { ...q, topicName: q.topicId != null ? topics.get(q.topicId) ?? null : null };
  if (q.rubric?.criteria) {
    out.rubric = { criteria: q.rubric.criteria.map((c) => ({ name: c.label, maxScore: q.rubric.scale?.max ?? 9 })) };
  }
  if (q.type === 'file_submission' && q.content) {
    out.content = { ...q.content, allowedTypes: q.content.allowedExtensions };
  }
  return out;
}

/** FE -> BE: nội dung câu hỏi. */
function toBeContent(type, content = {}) {
  const c = { ...content };
  if (type === 'essay') c.responseType = 'long_text';
  if (type === 'file_submission') {
    c.responseType = FILE_RESPONSE;
    c.allowedExtensions = c.allowedExtensions || c.allowedTypes;
    delete c.allowedTypes;
  }
  return c;
}

function assertWritable(type, content) {
  // matching theo mô hình mock (có `items`) không ghi được; matching của BE (một mục, lựa chọn là tiêu đề) thì ghi như trắc nghiệm.
  const legacyMatching = type === 'matching' && content?.items;
  if (!(WRITABLE.includes(type) || (type === 'matching' && !legacyMatching))) {
    throw notSupported(`Dạng câu hỏi "${type}" chưa dùng được với backend thật từ giao diện này (xem docs/FE_BE_INTEGRATION.md mục "Còn thiếu").`, 'type');
  }
}

function toBeCreate(p) {
  assertWritable(p.type, p.content);
  return compact({
    skillCode: p.skill, type: p.type, difficulty: p.difficulty, topicId: p.topicId ?? undefined,
    content: toBeContent(p.type, p.content),
    // Câu chấm tay không có đáp án chuẩn: BE từ chối nếu gửi answerKey có giá trị.
    answerKey: ['essay', 'file_submission'].includes(p.type) ? undefined : p.answerKey,
    explanation: p.explanation, points: p.points === '' ? undefined : p.points, status: p.status,
  });
}

function toBeUpdate(p, type) {
  assertWritable(type, p.content);
  const body = {
    difficulty: p.difficulty, topicId: p.topicId ?? null, content: toBeContent(type, p.content),
    explanation: p.explanation ?? null, points: p.points, status: p.status,
  };
  if (!['essay', 'file_submission'].includes(type)) body.answerKey = p.answerKey;
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

export const questionsReal = {
  async list({ page = 1, pageSize = 20, q, skill, topicId, difficulty, type, status } = {}) {
    const [res, topics] = await Promise.all([
      api.get('/questions', { page, pageSize, q, skillCode: skill, topicId, difficulty, type, status }),
      topicsMap(),
    ]);
    return { data: res.data.map((x) => toFe(x, topics)), pagination: res.pagination };
  },

  async get(id) {
    const [q, topics] = await Promise.all([unwrap(api.get(`/questions/${id}`)), topicsMap()]);
    return toFe(q, topics);
  },

  async create(payload) {
    const [q, topics] = await Promise.all([unwrap(api.post('/questions', toBeCreate(payload))), topicsMap()]);
    return toFe(q, topics);
  },

  async update(id, payload) {
    // Dạng câu hỏi không đổi được sau khi tạo: lấy từ bản đang lưu (FE cũng không cho đổi dạng khi sửa).
    const current = await unwrap(api.get(`/questions/${id}`));
    const [q, topics] = await Promise.all([unwrap(api.patch(`/questions/${id}`, toBeUpdate(payload, current.type))), topicsMap()]);
    return toFe(q, topics);
  },

  /**
   * Tạo một BỘ ghép tiêu đề: một nhóm + N câu `matching` (mỗi mục một câu, lựa chọn là danh sách tiêu đề) trong một transaction.
   * `headings` = [{ value: 'i', text }], `items` = [{ prompt, answer }] với answer là `value` của tiêu đề đúng.
   */
  async createMatchingSet({ skill, topicId, difficulty, points, explanation, status, title, instructions, passageText, headings, items }) {
    const options = headings.map((h) => ({ value: h.value, text: h.text.trim() }));
    const body = compact({
      skillCode: skill, title: title.trim(), instructions: instructions?.trim(), passageText: passageText?.trim(), topicId: topicId ?? undefined, status,
      questions: items.map((it) => compact({
        type: 'matching', difficulty, explanation, points: Number.isFinite(points) && points > 0 ? points : undefined,
        content: { prompt: it.prompt.trim(), responseType: 'single_choice', options },
        answerKey: { answer: it.answer, acceptedAnswers: [it.answer], gradingMethod: 'normalized_exact' },
      })),
    });
    const g = await unwrap(api.post('/question-groups', body));
    return { groupId: g.id, questionIds: g.questions.map((q) => q.id) };
  },

  async setStatus(id, status) {
    const [q, topics] = await Promise.all([unwrap(api.patch(`/questions/${id}`, { status })), topicsMap()]);
    return toFe(q, topics);
  },

  async topics() {
    const list = await unwrap(api.get('/topics'));
    return list;
  },

  /** rows = [{ line, payload }]. Tạo từng câu; câu lỗi được trả kèm số dòng để người dùng sửa tệp. */
  async importRows(rows, { status = 'draft' } = {}) {
    const created = [];
    const failed = [];
    for (const { line, payload } of rows) {
      try {
        const q = await questionsReal.create({ ...payload, status });
        created.push({ line, id: q.id });
      } catch (e) {
        const msgs = e instanceof ApiError && e.details.length ? e.details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)) : [e.message];
        failed.push({ line, errors: msgs });
      }
    }
    return { createdCount: created.length, created, failed };
  },
};

