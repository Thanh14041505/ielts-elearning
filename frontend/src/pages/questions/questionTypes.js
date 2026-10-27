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

export const QUESTION_TYPES = {
  multiple_choice: {
    name: 'Trắc nghiệm',
    autoGraded: true,
    newContent: () => ({
      prompt: '',
      options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' })),
      allowMultiple: false,
    }),
    newAnswerKey: () => ({ acceptedOptionIds: [] }),
  },
  fill_blank: {
    name: 'Điền vào chỗ trống',
    autoGraded: true,
    // Chỗ trống đánh dấu trong đề bằng [1], [2]...
    newContent: () => ({ prompt: '', blanks: [{ id: '1' }] }),
    newAnswerKey: () => ({ blanks: { 1: [] }, caseSensitive: false }),
  },
  true_false_not_given: {
    name: 'True / False / Not Given',
    autoGraded: true,
    newContent: () => ({ statement: '', variant: 'TFNG' }), // TFNG hoặc YNNG (Yes/No/Not Given)
    newAnswerKey: () => ({ answer: '' }),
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
    newContent: () => ({ prompt: '', maxWords: 3 }),
    newAnswerKey: () => ({ accepted: [], caseSensitive: false }),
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
  const c = q.content || {};
  return c.prompt || c.statement || '(chưa có nội dung)';
}
