/**
 * API GIẢ cho ngân hàng câu hỏi — dùng tạm khi backend chưa có /questions.
 *
 * - Hình dạng request/response giống backend thật (envelope `{ data, pagination }`, lỗi ApiError 422...).
 * - Dữ liệu lưu trong localStorage của trình duyệt (chỉ máy bạn thấy), xóa bằng `resetMockQuestions()`.
 * - Khi backend xong: đặt VITE_USE_MOCK_QUESTIONS=false trong .env, KHÔNG cần sửa các page.
 * - Đề xuất contract gửi backend: docs/FE_PROPOSAL_QUESTIONS.md
 */
import { ApiError } from '../client';
import { QUESTION_TYPES } from '../../pages/questions/questionTypes';

// Khớp sql/03_seed_reference_data.sql (topic_id theo thứ tự insert).
export const MOCK_TOPICS = [
  { id: 1, slug: 'education', name: 'Education' },
  { id: 2, slug: 'work-career', name: 'Work and Career' },
  { id: 3, slug: 'environment', name: 'Environment' },
  { id: 4, slug: 'technology', name: 'Technology' },
  { id: 5, slug: 'health', name: 'Health' },
  { id: 6, slug: 'society-culture', name: 'Society and Culture' },
  { id: 7, slug: 'travel-transport', name: 'Travel and Transport' },
  { id: 8, slug: 'science', name: 'Science' },
  { id: 9, slug: 'media-communication', name: 'Media and Communication' },
];

const KEY = 'mock.questions.v1';
const now = () => new Date().toISOString();
const author = { id: 1, fullName: 'System Admin' };

const SEED = [
  {
    skill: 'listening', topicId: 1, questionType: 'multiple_choice', difficulty: 'easy', points: 1, status: 'published',
    content: {
      prompt: 'What is the main purpose of the announcement?',
      options: [
        { id: 'A', text: 'To announce a schedule change' },
        { id: 'B', text: 'To request payment' },
        { id: 'C', text: 'To introduce a new teacher' },
        { id: 'D', text: 'To cancel a course' },
      ],
      allowMultiple: false,
    },
    answerKey: { acceptedOptionIds: ['A'] },
    explanation: 'The speaker says the Monday class will move to Wednesday.',
  },
  {
    skill: 'listening', topicId: 7, questionType: 'fill_blank', difficulty: 'medium', points: 2, status: 'published',
    content: { prompt: 'The tour bus leaves at [1] from the [2] entrance.', blanks: [{ id: '1' }, { id: '2' }] },
    answerKey: { blanks: { 1: ['7.30', '7:30', 'half past seven'], 2: ['north'] }, caseSensitive: false },
    explanation: null,
  },
  {
    skill: 'reading', topicId: 3, questionType: 'true_false_not_given', difficulty: 'medium', points: 1, status: 'published',
    content: { statement: 'Plastic recycling rates have doubled in the last decade.', variant: 'TFNG' },
    answerKey: { answer: 'NOT_GIVEN' },
    explanation: 'The passage mentions recycling but gives no figures for the decade.',
  },
  {
    skill: 'reading', topicId: 8, questionType: 'matching', difficulty: 'hard', points: 3, status: 'draft',
    content: {
      prompt: 'Match each scientist with their discovery.',
      items: [{ id: '1', text: 'Marie Curie' }, { id: '2', text: 'Alexander Fleming' }, { id: '3', text: 'Gregor Mendel' }],
      options: [{ id: 'A', text: 'Penicillin' }, { id: 'B', text: 'Radioactivity' }, { id: 'C', text: 'Laws of inheritance' }, { id: 'D', text: 'Vaccination' }],
    },
    answerKey: { pairs: { 1: 'B', 2: 'A', 3: 'C' } },
    explanation: null,
  },
  {
    skill: 'reading', topicId: 4, questionType: 'short_answer', difficulty: 'medium', points: 1, status: 'published',
    content: { prompt: 'What device did the inventor first test the battery in?', maxWords: 2 },
    answerKey: { accepted: ['a radio', 'radio'], caseSensitive: false },
    explanation: null,
  },
  {
    skill: 'writing', topicId: 1, questionType: 'essay', difficulty: 'hard', points: 9, status: 'published',
    content: {
      prompt: 'Some people believe that university education should be free for everyone. To what extent do you agree or disagree?',
      minWords: 250,
    },
    answerKey: null,
    rubric: QUESTION_TYPES.essay.newRubric(),
    explanation: null,
  },
  {
    skill: 'speaking', topicId: 5, questionType: 'file_submission', difficulty: 'medium', points: 9, status: 'draft',
    content: { prompt: 'Describe a healthy habit you have. You should say what it is, when you started it, and why it is important to you.', allowedTypes: ['mp3', 'wav', 'webm'], maxFiles: 1 },
    answerKey: null,
    rubric: QUESTION_TYPES.file_submission.newRubric(),
    explanation: null,
  },
];

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* localStorage bị chặn: dùng dữ liệu mẫu trong bộ nhớ */
  }
  const t = now();
  return SEED.map((q, i) => ({ rubric: null, ...q, id: i + 1, createdBy: author, createdAt: t, updatedAt: t }));
}

let db = load();
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* bỏ qua */
  }
}

export function resetMockQuestions() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* bỏ qua */
  }
  db = load();
}

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 150));
const withTopic = (q) => ({ ...q, topicName: MOCK_TOPICS.find((t) => t.id === q.topicId)?.name ?? null });
const notFound = () => new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Question not found.' });

// ---------- Validate giống backend (422 + details theo field) ----------
function validate(q) {
  const errs = [];
  const add = (field, message) => errs.push({ in: 'body', field, message });
  const c = q.content || {};
  const k = q.answerKey || {};
  const blank = (s) => !s || !String(s).trim();

  if (!QUESTION_TYPES[q.questionType]) add('questionType', 'Dạng câu hỏi không hợp lệ');
  if (!['listening', 'reading', 'writing', 'speaking'].includes(q.skill)) add('skill', 'Chọn kỹ năng');
  if (!(q.points >= 0)) add('points', 'Điểm phải ≥ 0');

  switch (q.questionType) {
    case 'multiple_choice':
      if (blank(c.prompt)) add('content.prompt', 'Nhập câu hỏi');
      if ((c.options || []).length < 2) add('content.options', 'Cần ít nhất 2 lựa chọn');
      if ((c.options || []).some((o) => blank(o.text))) add('content.options', 'Không để trống lựa chọn');
      if (!k.acceptedOptionIds?.length) add('answerKey', 'Chọn ít nhất một đáp án đúng');
      if (!c.allowMultiple && k.acceptedOptionIds?.length > 1) add('answerKey', 'Chỉ được một đáp án đúng (hoặc bật "nhiều đáp án")');
      break;
    case 'fill_blank': {
      if (blank(c.prompt)) add('content.prompt', 'Nhập đề có chỗ trống');
      const ids = [...String(c.prompt || '').matchAll(/\[(\d+)\]/g)].map((m) => m[1]);
      if (!ids.length) add('content.prompt', 'Đánh dấu chỗ trống bằng [1], [2]...');
      ids.forEach((id) => { if (!k.blanks?.[id]?.length) add(`answerKey.blanks.${id}`, `Nhập đáp án cho chỗ trống [${id}]`); });
      break;
    }
    case 'true_false_not_given':
      if (blank(c.statement)) add('content.statement', 'Nhập nhận định');
      if (!['TRUE', 'FALSE', 'NOT_GIVEN'].includes(k.answer)) add('answerKey', 'Chọn đáp án');
      break;
    case 'matching':
      if ((c.items || []).some((i) => blank(i.text)) || !(c.items || []).length) add('content.items', 'Nhập đủ các mục cần ghép');
      if ((c.options || []).some((o) => blank(o.text)) || (c.options || []).length < 2) add('content.options', 'Nhập đủ các lựa chọn');
      if ((c.items || []).some((i) => !k.pairs?.[i.id])) add('answerKey', 'Chọn đáp án cho mọi mục');
      break;
    case 'short_answer':
      if (blank(c.prompt)) add('content.prompt', 'Nhập câu hỏi');
      if (!k.accepted?.length) add('answerKey', 'Nhập ít nhất một đáp án chấp nhận');
      break;
    case 'essay':
    case 'file_submission':
      if (blank(c.prompt)) add('content.prompt', 'Nhập đề bài');
      if (!q.rubric?.criteria?.length) add('rubric', 'Cần ít nhất một tiêu chí chấm');
      break;
    default:
  }
  if (errs.length) throw new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'Please check the submitted fields.', details: errs });
}

// Chỉ nhận các field được phép (giống .strict() phía backend).
const FIELDS = ['skill', 'topicId', 'questionType', 'difficulty', 'content', 'answerKey', 'rubric', 'explanation', 'points', 'status'];
const pick = (b) => Object.fromEntries(Object.entries(b).filter(([k]) => FIELDS.includes(k)));

export const questionsMock = {
  async list({ page = 1, pageSize = 20, q, skill, topicId, difficulty, questionType, status } = {}) {
    const term = (q || '').trim().toLowerCase();
    const rows = db
      .filter((x) => (!skill || x.skill === skill)
        && (!topicId || x.topicId === Number(topicId))
        && (!difficulty || x.difficulty === difficulty)
        && (!questionType || x.questionType === questionType)
        && (status ? x.status === status : x.status !== 'archived')
        && (!term || JSON.stringify(x.content).toLowerCase().includes(term)))
      .sort((a, b) => b.id - a.id);
    const start = (page - 1) * pageSize;
    return delay({
      data: rows.slice(start, start + pageSize).map(withTopic),
      pagination: { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) },
    });
  },

  async get(id) {
    const q = db.find((x) => x.id === Number(id));
    if (!q) throw notFound();
    return delay(withTopic(q));
  },

  async create(body) {
    const q = { difficulty: 'medium', points: 1, status: 'draft', rubric: null, explanation: null, topicId: null, ...pick(body) };
    validate(q);
    const t = now();
    const row = { ...q, id: Math.max(0, ...db.map((x) => x.id)) + 1, createdBy: author, createdAt: t, updatedAt: t };
    db.push(row);
    save();
    return delay(withTopic(row));
  },

  async update(id, body) {
    const i = db.findIndex((x) => x.id === Number(id));
    if (i < 0) throw notFound();
    // Không cho đổi dạng câu hỏi sau khi tạo (đề đã dùng câu này sẽ lệch).
    const next = { ...db[i], ...pick(body), questionType: db[i].questionType, updatedAt: now() };
    validate(next);
    db[i] = next;
    save();
    return delay(withTopic(next));
  },

  async setStatus(id, status) {
    const i = db.findIndex((x) => x.id === Number(id));
    if (i < 0) throw notFound();
    if (status === 'published') validate(db[i]);
    db[i] = { ...db[i], status, updatedAt: now() };
    save();
    return delay(withTopic(db[i]));
  },

  async topics() {
    return delay(MOCK_TOPICS);
  },

  /**
   * Nhập nhiều câu một lần (PRD QB-05). Server KIỂM TRA LẠI từng dòng (không tin kết quả kiểm tra phía FE),
   * nhập các dòng hợp lệ và trả lỗi theo số dòng. rows = [{ line, payload }].
   */
  async importRows(rows, { status = 'draft' } = {}) {
    const created = [];
    const failed = [];
    const t = now();
    for (const { line, payload } of rows) {
      const q = { difficulty: 'medium', points: 1, rubric: null, explanation: null, topicId: null, ...pick(payload), status };
      try {
        validate(q);
        const row = { ...q, id: Math.max(0, ...db.map((x) => x.id)) + 1, createdBy: author, createdAt: t, updatedAt: t };
        db.push(row);
        created.push({ line, id: row.id });
      } catch (e) {
        failed.push({ line, errors: e.details?.map((d) => d.message) || [e.message] });
      }
    }
    save();
    return delay({ createdCount: created.length, created, failed });
  },
};
