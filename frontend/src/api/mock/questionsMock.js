/**
 * API GIẢ cho ngân hàng câu hỏi — dùng tạm khi backend chưa có /questions.
 *
 * - Hình dạng request/response giống backend thật (envelope `{ data, pagination }`, lỗi ApiError 422...).
 * - Dữ liệu lưu trong localStorage của trình duyệt (chỉ máy bạn thấy), xóa bằng `resetMockQuestions()`.
 * - Khi backend xong: đặt VITE_USE_MOCK_QUESTIONS=false trong .env, KHÔNG cần sửa các page.
 * - Đề xuất contract gửi backend: docs/FE_PROPOSAL_QUESTIONS.md
 */
import { ApiError } from '../client';
import { QUESTION_TYPES, TFNG_SETS, choiceKey, countWords, tfngOptions } from '../../pages/questions/questionTypes';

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

const KEY = 'mock.questions.v2';
const now = () => new Date().toISOString();
const author = { id: 1, fullName: 'System Admin' };

const SEED = [
  {
    skill: 'listening', topicId: 1, type: 'multiple_choice', difficulty: 'easy', points: 1, status: 'published',
    content: {
      prompt: 'What is the main purpose of the announcement?',
      responseType: 'single_choice',
      options: [
        { value: 'A', text: 'To announce a schedule change' },
        { value: 'B', text: 'To request payment' },
        { value: 'C', text: 'To introduce a new teacher' },
        { value: 'D', text: 'To cancel a course' },
      ],
    },
    answerKey: choiceKey('A'),
    explanation: 'The speaker says the Monday class will move to Wednesday.',
  },
  {
    skill: 'listening', topicId: 7, type: 'fill_blank', difficulty: 'medium', points: 1, status: 'published',
    content: { prompt: 'The tour bus leaves from the ______ entrance.', responseType: 'text', maxWords: 1, placeholder: 'One word' },
    answerKey: { answer: 'north', acceptedAnswers: ['north'], maxWords: 1, gradingMethod: 'normalized_exact' },
    explanation: null,
  },
  {
    skill: 'reading', topicId: 3, type: 'true_false_not_given', difficulty: 'medium', points: 1, status: 'published',
    content: { prompt: 'Plastic recycling rates have doubled in the last decade.', responseType: 'single_choice', options: tfngOptions('TFNG') },
    answerKey: choiceKey('NOT GIVEN'),
    explanation: 'The passage mentions recycling but gives no figures for the decade.',
  },
  {
    skill: 'reading', topicId: 8, type: 'matching', difficulty: 'hard', points: 3, status: 'draft',
    content: {
      prompt: 'Match each scientist with their discovery.',
      items: [{ id: '1', text: 'Marie Curie' }, { id: '2', text: 'Alexander Fleming' }, { id: '3', text: 'Gregor Mendel' }],
      options: [{ id: 'A', text: 'Penicillin' }, { id: 'B', text: 'Radioactivity' }, { id: 'C', text: 'Laws of inheritance' }, { id: 'D', text: 'Vaccination' }],
    },
    answerKey: { pairs: { 1: 'B', 2: 'A', 3: 'C' } },
    explanation: null,
  },
  {
    skill: 'reading', topicId: 4, type: 'short_answer', difficulty: 'medium', points: 1, status: 'published',
    content: { prompt: 'What device did the inventor first test the battery in?', responseType: 'text', maxWords: 2 },
    answerKey: { answer: 'a radio', acceptedAnswers: ['a radio', 'radio'], maxWords: 2, gradingMethod: 'normalized_exact' },
    explanation: null,
  },
  {
    skill: 'writing', topicId: 1, type: 'essay', difficulty: 'hard', points: 9, status: 'published',
    content: {
      prompt: 'Some people believe that university education should be free for everyone. To what extent do you agree or disagree?',
      minWords: 250,
    },
    answerKey: null,
    rubric: QUESTION_TYPES.essay.newRubric(),
    explanation: null,
  },
  {
    skill: 'speaking', topicId: 5, type: 'file_submission', difficulty: 'medium', points: 9, status: 'draft',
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
// 3 dạng multiple_choice / true_false_not_given / fill_blank kiểm tra theo đúng questionSchemas.js của backend:
// đáp án phải là một lựa chọn, acceptedAnswers chứa answer và không trùng, fill_blank không vượt maxWords...
const norm = (s) => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

function checkAnswerList(k, add) {
  const list = k.acceptedAnswers || [];
  if (!String(k.answer || '').trim()) add('answerKey.answer', 'Chọn / nhập đáp án đúng');
  else if (!list.map(norm).includes(norm(k.answer))) add('answerKey.acceptedAnswers', 'Danh sách đáp án chấp nhận phải gồm đáp án chính');
  if (new Set(list.map(norm)).size !== list.length) add('answerKey.acceptedAnswers', 'Đáp án chấp nhận bị trùng');
  if (k.gradingMethod !== 'normalized_exact') add('answerKey.gradingMethod', 'gradingMethod phải là normalized_exact');
}

function validate(q) {
  const errs = [];
  const add = (field, message) => errs.push({ in: 'body', field, message });
  const c = q.content || {};
  const k = q.answerKey || {};
  const blank = (s) => !s || !String(s).trim();

  if (!QUESTION_TYPES[q.type] || QUESTION_TYPES[q.type].realOnly) add('type', 'Dạng câu hỏi không hợp lệ');
  if (!['listening', 'reading', 'writing', 'speaking'].includes(q.skill)) add('skill', 'Chọn kỹ năng');
  if (!(q.points >= 0)) add('points', 'Điểm phải ≥ 0');

  switch (q.type) {
    case 'multiple_choice':
    case 'true_false_not_given': {
      const values = (c.options || []).map((o) => o.value);
      if (blank(c.prompt)) add('content.prompt', q.type === 'multiple_choice' ? 'Nhập câu hỏi' : 'Nhập nhận định');
      if (c.responseType !== 'single_choice') add('content.responseType', 'responseType phải là single_choice');
      if (q.type === 'multiple_choice') {
        if (values.length < 2 || values.length > 8) add('content.options', 'Cần 2–8 lựa chọn');
        if ((c.options || []).some((o) => blank(o.text) || blank(o.value))) add('content.options', 'Không để trống lựa chọn');
      } else if (!Object.values(TFNG_SETS).some((set) => set.length === values.length && set.every((v) => values.includes(v)))) {
        add('content.options', 'Lựa chọn phải là TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN');
      }
      if (new Set(values.map(norm)).size !== values.length) add('content.options', 'Giá trị lựa chọn bị trùng');
      checkAnswerList(k, add);
      if (k.answer && !values.includes(k.answer)) add('answerKey.answer', 'Đáp án phải là một trong các lựa chọn');
      (k.acceptedAnswers || []).forEach((v) => { if (!values.includes(v)) add('answerKey.acceptedAnswers', `"${v}" không phải một lựa chọn`); });
      break;
    }
    case 'fill_blank':
    case 'short_answer': {
      if (blank(c.prompt)) add('content.prompt', q.type === 'fill_blank' ? 'Nhập đề có chỗ trống ______' : 'Nhập câu hỏi');
      if (c.responseType !== 'text') add('content.responseType', 'responseType phải là text');
      if (!(Number.isInteger(c.maxWords) && c.maxWords >= 1 && c.maxWords <= 10)) add('content.maxWords', 'Số từ tối đa từ 1 đến 10');
      if (k.maxWords !== c.maxWords) add('answerKey.maxWords', 'maxWords của đáp án phải bằng của đề');
      checkAnswerList(k, add);
      (k.acceptedAnswers || []).forEach((v) => {
        if (countWords(v) > c.maxWords) add('answerKey.acceptedAnswers', `Đáp án "${v}" dài hơn ${c.maxWords} từ`);
      });
      break;
    }
    case 'matching':
      if ((c.items || []).some((i) => blank(i.text)) || !(c.items || []).length) add('content.items', 'Nhập đủ các mục cần ghép');
      if ((c.options || []).some((o) => blank(o.text)) || (c.options || []).length < 2) add('content.options', 'Nhập đủ các lựa chọn');
      if ((c.items || []).some((i) => !k.pairs?.[i.id])) add('answerKey', 'Chọn đáp án cho mọi mục');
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
const FIELDS = ['skill', 'topicId', 'type', 'difficulty', 'content', 'answerKey', 'rubric', 'explanation', 'points', 'status'];
const pick = (b) => Object.fromEntries(Object.entries(b).filter(([k]) => FIELDS.includes(k)));

export const questionsMock = {
  async list({ page = 1, pageSize = 20, q, skill, topicId, difficulty, type, status } = {}) {
    const term = (q || '').trim().toLowerCase();
    const rows = db
      .filter((x) => (!skill || x.skill === skill)
        && (!topicId || x.topicId === Number(topicId))
        && (!difficulty || x.difficulty === difficulty)
        && (!type || x.type === type)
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
    const next = { ...db[i], ...pick(body), type: db[i].type, updatedAt: now() };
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
