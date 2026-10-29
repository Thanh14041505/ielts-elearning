/**
 * API GIẢ cho đề thi / bài tập (bảng assessments, assessment_sections, assessment_questions).
 * Cùng nguyên tắc với questionsMock: hình dạng giống backend, lưu localStorage, tắt bằng
 * VITE_USE_MOCK_ASSESSMENTS=false. Đề xuất contract: docs/FE_PROPOSAL_QUESTIONS.md (phần 2).
 *
 * Quy tắc nghiệp vụ mô phỏng theo PRD:
 *  - Nháp: sửa thoải mái cả cấu trúc phần/câu hỏi.
 *  - Công bố (ASSESS-04): kiểm tra hợp lệ rồi ĐÓNG BĂNG — chép nội dung/đáp án/rubric của từng câu
 *    vào snapshot. Sửa câu gốc trong ngân hàng sau đó không làm đổi đề đã giao.
 *  - Đã công bố: chỉ sửa được tiêu đề, mô tả, hướng dẫn, thời gian mở/đóng, chính sách công bố kết quả.
 */
import { ApiError } from '../client';
import { questionsMock } from './questionsMock';

const KEY = 'mock.assessments.v1';
const now = () => new Date().toISOString();
const author = { id: 1, fullName: 'System Admin' };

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
let seq = { a: Math.max(0, ...db.map((x) => x.id)), s: 0, q: 0 };
db.forEach((a) => a.sections.forEach((s) => {
  seq.s = Math.max(seq.s, s.id);
  s.questions.forEach((q) => { seq.q = Math.max(seq.q, q.id); });
}));
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* bỏ qua */
  }
}

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 150));
const notFound = () => new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Assessment not found.' });
const conflict = (message) => new ApiError({ status: 409, code: 'CONFLICT', message });
const invalid = (details) => new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'Please check the submitted fields.', details });

// Số liệu tổng hợp trả kèm (giống một cột tính toán phía backend).
function withStats(a) {
  const qs = a.sections.flatMap((s) => s.questions);
  return {
    ...a,
    questionCount: qs.length,
    totalPoints: Math.round(qs.reduce((t, q) => t + Number(q.points || 0), 0) * 100) / 100,
    manualGradedCount: qs.filter((q) => ['essay', 'file_submission'].includes(q.questionType)).length,
  };
}

const META = ['title', 'description', 'instructions', 'opensAt', 'closesAt', 'releasePolicy'];
const DRAFT_ONLY = ['classId', 'assessmentType', 'timeLimitMinutes', 'maxAttempts', 'randomizeQuestions', 'shuffleOptions', 'isPublicPractice'];

function validateMeta(a) {
  const d = [];
  const add = (field, message) => d.push({ in: 'body', field, message });
  if (!a.title?.trim()) add('title', 'Nhập tên đề');
  if (!['practice', 'assignment', 'mock_test'].includes(a.assessmentType)) add('assessmentType', 'Chọn loại');
  if (!a.classId && !a.isPublicPractice) add('classId', 'Chọn lớp (hoặc đặt là luyện tập công khai)');
  if (a.timeLimitMinutes != null && !(a.timeLimitMinutes >= 1)) add('timeLimitMinutes', 'Thời gian phải ≥ 1 phút');
  if (!(a.maxAttempts >= 1)) add('maxAttempts', 'Số lần làm phải ≥ 1');
  if (a.opensAt && a.closesAt && new Date(a.closesAt) <= new Date(a.opensAt)) add('closesAt', 'Thời gian đóng phải sau thời gian mở');
  return d;
}

/** Nhận cây phần/câu hỏi từ client, gán id mới cho phần/câu mới, lấy questionType từ ngân hàng. */
async function normalizeSections(sections = []) {
  const out = [];
  for (const [si, s] of sections.entries()) {
    const questions = [];
    for (const [qi, q] of (s.questions || []).entries()) {
      const src = await questionsMock.get(q.questionId).catch(() => null);
      if (!src) throw invalid([{ in: 'body', field: `sections.${si}.questions.${qi}`, message: `Câu hỏi #${q.questionId} không tồn tại` }]);
      questions.push({
        id: q.id || ++seq.q, questionId: src.id, position: qi, questionType: src.questionType,
        points: q.points != null && q.points !== '' ? Number(q.points) : src.points,
        question: { id: src.id, skill: src.skill, difficulty: src.difficulty, topicName: src.topicName, status: src.status, content: src.content },
      });
    }
    out.push({
      id: s.id || ++seq.s, skill: s.skill, title: s.title || '', instructions: s.instructions || '', position: si,
      timeLimitMinutes: s.timeLimitMinutes ? Number(s.timeLimitMinutes) : null, questions,
    });
  }
  return out;
}

export const assessmentsMock = {
  async list({ page = 1, pageSize = 20, q, assessmentType, classId, status } = {}) {
    const term = (q || '').trim().toLowerCase();
    const rows = db
      .filter((a) => (!assessmentType || a.assessmentType === assessmentType)
        && (!classId || a.classId === Number(classId))
        && (status ? a.status === status : a.status !== 'archived')
        && (!term || a.title.toLowerCase().includes(term)))
      .sort((a, b) => b.id - a.id);
    const start = (page - 1) * pageSize;
    return delay({
      data: rows.slice(start, start + pageSize).map(withStats).map(({ sections, ...rest }) => ({ ...rest, sectionCount: sections.length })),
      pagination: { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) },
    });
  },

  async get(id) {
    const a = db.find((x) => x.id === Number(id));
    if (!a) throw notFound();
    return delay(withStats(a));
  },

  async create(body) {
    const a = {
      classId: null, description: '', instructions: '', timeLimitMinutes: null, opensAt: null, closesAt: null,
      maxAttempts: 1, releasePolicy: 'after_grading', resultsReleased: false, randomizeQuestions: false,
      shuffleOptions: false, isPublicPractice: false, ...body, status: 'draft', publishedAt: null,
    };
    const errs = validateMeta(a);
    if (errs.length) throw invalid(errs);
    a.sections = await normalizeSections(body.sections);
    const t = now();
    const row = { ...a, id: ++seq.a, createdBy: author, createdAt: t, updatedAt: t };
    db.push(row);
    save();
    return delay(withStats(row));
  },

  async update(id, body) {
    const i = db.findIndex((x) => x.id === Number(id));
    if (i < 0) throw notFound();
    const cur = db[i];
    if (cur.status !== 'draft') {
      const blocked = [...DRAFT_ONLY, 'sections'].filter((k) => k in body && JSON.stringify(body[k]) !== JSON.stringify(cur[k]));
      if (blocked.length) throw conflict(`Đề đã công bố: không sửa được ${blocked.join(', ')}.`);
    }
    const allowed = cur.status === 'draft' ? [...META, ...DRAFT_ONLY] : META;
    const next = { ...cur, ...Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k))), updatedAt: now() };
    const errs = validateMeta(next);
    if (errs.length) throw invalid(errs);
    if (cur.status === 'draft' && body.sections) next.sections = await normalizeSections(body.sections);
    db[i] = next;
    save();
    return delay(withStats(next));
  },

  /** Công bố: kiểm tra đủ điều kiện rồi đóng băng (snapshot) từng câu hỏi. */
  async publish(id) {
    const i = db.findIndex((x) => x.id === Number(id));
    if (i < 0) throw notFound();
    const a = db[i];
    if (a.status !== 'draft') throw conflict('Đề không ở trạng thái nháp.');
    const d = validateMeta(a);
    if (!a.sections.length) d.push({ in: 'body', field: 'sections', message: 'Đề cần ít nhất một phần' });
    a.sections.forEach((s, si) => {
      if (!s.questions.length) d.push({ in: 'body', field: `sections.${si}`, message: `Phần ${si + 1} chưa có câu hỏi` });
    });
    for (const s of a.sections) {
      for (const q of s.questions) {
        const src = await questionsMock.get(q.questionId).catch(() => null);
        if (!src || src.status !== 'published') d.push({ in: 'body', field: 'sections', message: `Câu hỏi #${q.questionId} chưa được công bố trong ngân hàng` });
        else {
          q.contentSnapshot = src.content;
          q.answerKeySnapshot = src.answerKey;
          q.rubricSnapshot = src.rubric;
          q.explanationSnapshot = src.explanation;
          q.question = { ...q.question, content: src.content };
        }
      }
    }
    if (d.length) throw invalid(d);
    db[i] = { ...a, status: 'published', publishedAt: now(), updatedAt: now() };
    save();
    return delay(withStats(db[i]));
  },

  async archive(id) {
    const i = db.findIndex((x) => x.id === Number(id));
    if (i < 0) throw notFound();
    db[i] = { ...db[i], status: 'archived', updatedAt: now() };
    save();
    return delay(withStats(db[i]));
  },
};

export function resetMockAssessments() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* bỏ qua */
  }
  db = [];
}
