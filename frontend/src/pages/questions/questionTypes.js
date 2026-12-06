/**
 * Định nghĩa các dạng câu hỏi IELTS (khớp ENUM question_type trong sql/02_schema.sql).
 * `content` = phần học viên được thấy; `answerKey` = đáp án nội bộ (KHÔNG gửi cho học viên);
 * `rubric` = tiêu chí chấm tay cho bài viết/nộp file.
 */
export const SKILLS = [
  { code: 'listening', name: 'Listening' },
  { code: 'reading', name: 'Reading' },
  { code: 'writing', name: 'Writing' },
  { code: 'speaking', name: 'Speaking' },
];

export const DIFFICULTIES = [
  { code: 'easy', name: 'Dễ' },
  { code: 'medium', name: 'Trung bình' },
  { code: 'hard', name: 'Khó' },
];

/** Giá trị lựa chọn hợp lệ cho dạng True/False/Not Given — khớp TFNG_OPTION_SETS của backend. */
export const TFNG_SETS = {
  TFNG: ['TRUE', 'FALSE', 'NOT GIVEN'],
  YNNG: ['YES', 'NO', 'NOT GIVEN'],
};
export const tfngOptions = (variant) => TFNG_SETS[variant].map((v) => ({ value: v, text: v }));
export const tfngVariant = (content) => (content?.options?.some((o) => o.value === 'YES') ? 'YNNG' : 'TFNG');

/** Đáp án kiểu backend: { answer, acceptedAnswers, gradingMethod } (xem docs/QUESTION_BANK_DESIGN.md). */
export const choiceKey = (answer = '') => ({ answer, acceptedAnswers: answer ? [answer] : [], gradingMethod: 'normalized_exact' });

export const QUESTION_TYPES = {
  // 3 dạng đầu: cấu trúc GIỐNG HỆT backend (backend/src/modules/questionBank/questionSchemas.js).
  multiple_choice: {
    name: 'Trắc nghiệm',
    autoGraded: true,
    backendReady: true,
    newContent: () => ({
      prompt: '',
      responseType: 'single_choice',
      options: ['A', 'B', 'C', 'D'].map((value) => ({ value, text: '' })),
    }),
    newAnswerKey: () => choiceKey(),
  },
  fill_blank: {
    name: 'Điền vào chỗ trống',
    autoGraded: true,
    backendReady: true,
    // Mỗi câu MỘT chỗ trống, đánh dấu bằng ______ trong đề. maxWords: "không quá N từ".
    newContent: () => ({ prompt: '', responseType: 'text', maxWords: 1 }),
    newAnswerKey: () => ({ ...choiceKey(), maxWords: 1 }),
  },
  true_false_not_given: {
    name: 'True / False / Not Given',
    autoGraded: true,
    backendReady: true,
    newContent: () => ({ prompt: '', responseType: 'single_choice', options: tfngOptions('TFNG') }),
    newAnswerKey: () => choiceKey(),
  },
  matching: {
    name: 'Ghép nối',
    autoGraded: true,
    newContent: () => ({
      prompt: '',
      items: [{ id: '1', text: '' }, { id: '2', text: '' }],
      options: [{ id: 'A', text: '' }, { id: 'B', text: '' }, { id: 'C', text: '' }],
    }),
    newAnswerKey: () => ({ pairs: {} }),
  },
  short_answer: {
    name: 'Trả lời ngắn',
    autoGraded: true,
    // Chưa chốt với backend: FE đề xuất dùng chung cấu trúc với fill_blank (không có ô trống trong đề).
    newContent: () => ({ prompt: '', responseType: 'text', maxWords: 3 }),
    newAnswerKey: () => ({ ...choiceKey(), maxWords: 3 }),
  },
  essay: {
    name: 'Viết bài (essay)',
    autoGraded: false,
    newContent: () => ({ prompt: '', minWords: 250 }),
    newAnswerKey: () => null,
    newRubric: () => ({
      criteria: [
        { name: 'Task Response', maxScore: 9 },
        { name: 'Coherence and Cohesion', maxScore: 9 },
        { name: 'Lexical Resource', maxScore: 9 },
        { name: 'Grammatical Range and Accuracy', maxScore: 9 },
      ],
    }),
  },
  file_submission: {
    name: 'Nộp tệp (ghi âm / bài làm)',
    autoGraded: false,
    newContent: () => ({ prompt: '', allowedTypes: ['mp3', 'wav', 'webm'], maxFiles: 1 }),
    newAnswerKey: () => null,
    newRubric: () => ({
      criteria: [
        { name: 'Fluency and Coherence', maxScore: 9 },
        { name: 'Lexical Resource', maxScore: 9 },
        { name: 'Grammatical Range and Accuracy', maxScore: 9 },
        { name: 'Pronunciation', maxScore: 9 },
      ],
    }),
  },
};

export const typeName = (t) => QUESTION_TYPES[t]?.name || t;
export const skillName = (s) => SKILLS.find((x) => x.code === s)?.name || s;
export const difficultyName = (d) => DIFFICULTIES.find((x) => x.code === d)?.name || d;

/** Tóm tắt ngắn nội dung câu hỏi để hiện trong bảng. */
export function questionSummary(q) {
  return q.content?.prompt || '(chưa có nội dung)';
}

/** Chỗ trống trong đề điền từ: một dãy từ 3 dấu gạch dưới trở lên. */
export const BLANK_RE = /_{3,}/;

/** Đếm từ, giống countWords của backend. */
export const countWords = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;
