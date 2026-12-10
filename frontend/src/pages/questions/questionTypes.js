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
  // Chỉ có khi chạy với backend thật (`realOnly`): bản mock không chấm được dạng này nên không hiện trong danh sách chọn dạng.
  // Cấu trúc đúng như backend: content { prompt, responseType: 'multi_choice', selectCount (2-5), options 3-10 }, answerKey { answers: [đúng N giá trị], gradingMethod }.
  multiple_select: {
    name: 'Chọn nhiều đáp án',
    autoGraded: true,
    realOnly: true,
    newContent: () => ({
      prompt: '',
      responseType: 'multi_choice',
      selectCount: 2,
      options: ['A', 'B', 'C', 'D', 'E'].map((value) => ({ value, text: '' })),
    }),
    newAnswerKey: () => ({ answers: [], gradingMethod: 'normalized_exact' }),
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

/** Danh sách dạng để chọn/lọc: bỏ các dạng chỉ có ở backend thật khi đang chạy mock. */
export const typeOptions = (realBackend) => Object.entries(QUESTION_TYPES).filter(([, v]) => realBackend || !v.realOnly);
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

/**
 * BỘ GHÉP NỐI (backend thật): một bài "Match headings" gồm danh sách TIÊU ĐỀ (i, ii, iii…) và N MỤC cần ghép (đoạn A, B, C…).
 * Backend lưu mỗi mục là MỘT câu `matching` (lựa chọn = danh sách tiêu đề, đúng một đáp án) trong một nhóm; form này soạn cả bộ
 * trong một lần lưu (POST /question-groups kèm `questions`, một transaction). Bản mock dùng mô hình `items/options/pairs` riêng.
 */
export const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
export const MATCHING_MAX_HEADINGS = ROMAN.length; // backend cho tối đa 20 lựa chọn
export const newMatchingSet = () => ({
  title: '',
  instructions: 'Match each paragraph with the correct heading.',
  passageText: '',
  headings: ROMAN.slice(0, 5).map((value) => ({ value, text: '' })),
  items: [{ prompt: 'Paragraph A', answer: '' }, { prompt: 'Paragraph B', answer: '' }],
});
