'use strict';
const { z } = require('zod');
const { isChoiceType, isTextType, isMultiSelectType, isManualType } = require('./questionTypes');
const { defaultRubricFor } = require('../grading/rubrics');

/**
 * Schema theo TỪNG dạng câu hỏi cho content_json / answer_key_json.
 * Ba dạng đầu (multiple_choice, true_false_not_given, fill_blank) thiết kế dựa trên bộ dữ liệu demo (question_bank_demo.json).
 * M9a thêm hai dạng tự chấm theo quyết định của người dùng (xem docs/QUESTION_BANK_DESIGN.md):
 *   - matching: mỗi mục cần ghép là MỘT câu riêng, có danh sách tiêu đề (options) và đúng một đáp án. Thực chất là trắc nghiệm
 *     một đáp án nhưng danh sách lựa chọn dài hơn (có thể dùng một tiêu đề cho nhiều mục, có tiêu đề gây nhiễu) và KHÔNG bị trộn.
 *   - short_answer: giống hệt fill_blank về cấu trúc và cách chấm; khác ở chỗ câu hỏi đứng riêng, không có ô trống `______`.
 * M9b thêm dạng essay (Writing, giáo viên chấm theo rubric): học viên gõ bài ngay trong hệ thống; `minWords` đặt theo từng câu
 *   (gợi ý Task 1 = 150, Task 2 = 250) và CHỈ là hướng dẫn (không chặn nộp, vì IELTS trừ điểm chứ không cấm bài ngắn);
 *   KHÔNG có answerKey (không có đáp án chuẩn); rubric 4 tiêu chí IELTS được server gắn tự động (xem grading/rubrics.js).
 * M9c thêm dạng file_submission (Speaking, giáo viên chấm theo rubric): học viên nộp tệp ghi âm/video đã tải lên (mp3, wav, mp4, webm).
 *   `maxFiles` mặc định 1 (tối đa 3); `allowedExtensions` mặc định cả 4 loại; `maxDurationSeconds` CHỈ là hướng dẫn hiển thị
 *   (server không đo được độ dài ghi âm vì không có ffprobe, nên chặn bằng dung lượng tệp); KHÔNG có answerKey; rubric 4 tiêu chí IELTS Speaking.
 * M9d thêm dạng multiple_select (chọn nhiều đáp án, IELTS "Choose TWO/THREE letters"): `content.selectCount` = số đáp án phải chọn (N),
 *   `answerKey.answers` = đúng N giá trị đúng (không có acceptedAnswers: thứ tự không quan trọng, không có "cách viết khác").
 *   Tự chấm có ĐIỂM MỘT PHẦN: mỗi đáp án đúng được points/N, đáp án sai không bị trừ nhưng không được chọn quá N.
 * Mọi dạng đã biết đều có schema; dạng lạ vẫn bị từ chối rõ ràng, để không có dạng nào được lưu mà chưa ai quyết định cấu trúc đáp án của nó.
 *
 * Quy ước JSON bên trong dùng camelCase (đồng nhất với API). Nguồn demo dùng snake_case nên có bước chuyển đổi
 * ở demoImport.js.
 *
 * Các schema đều .strict(): field lạ bị từ chối. Nhờ vậy content_json an toàn để trả nguyên cho học viên
 * (không thể lẫn đáp án vào đó); đáp án CHỈ nằm trong answer_key_json.
 */
// Thứ tự giữ nguyên 3 dạng cũ rồi mới tới dạng mới (test và tài liệu liệt kê theo thứ tự này).
const SUPPORTED_TYPES = ['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select'];

// Hai bộ lựa chọn hợp lệ cho dạng "đúng/sai/không có thông tin" của IELTS (Reading dùng TRUE/FALSE, một số đề dùng YES/NO).
const TFNG_OPTION_SETS = [['TRUE', 'FALSE', 'NOT GIVEN'], ['YES', 'NO', 'NOT GIVEN']];

const prompt = z.string().trim().min(1).max(4000);
const option = z.object({ value: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(1000) }).strict();
const gradingMethod = z.literal('normalized_exact');
const answerText = z.string().trim().min(1).max(200);

// Nội dung của dạng "gõ chữ" dùng chung cho fill_blank và short_answer (hai dạng khác nhau ở cách trình bày, không khác ở dữ liệu).
const textContent = z.object({
  prompt, responseType: z.literal('text'), maxWords: z.number().int().min(1).max(10), placeholder: z.string().trim().max(200).optional(),
}).strict();

// Loại tệp được phép cho bài Speaking (khớp quy tắc upload `submission` của hệ thống: tệp âm thanh/video).
const SUBMISSION_EXTENSIONS = ['mp3', 'wav', 'mp4', 'webm'];

const contentSchemas = {
  multiple_choice: z.object({ prompt, responseType: z.literal('single_choice'), options: z.array(option).min(2).max(8) }).strict(),
  true_false_not_given: z.object({ prompt, responseType: z.literal('single_choice'), options: z.array(option).length(3) }).strict(),
  fill_blank: textContent,
  // matching: tối đa 20 lựa chọn (danh sách tiêu đề IELTS thường 6-10 mục kèm vài tiêu đề gây nhiễu), nhiều hơn mức trắc nghiệm thường (8).
  matching: z.object({ prompt, responseType: z.literal('single_choice'), options: z.array(option).min(2).max(20) }).strict(),
  short_answer: textContent,
  // multiple_select: 3-10 lựa chọn, chọn N trong đó (N từ 2 đến 5 và phải ít hơn số lựa chọn; kiểm tra chéo ở validateQuestionPayload).
  multiple_select: z.object({
    prompt, responseType: z.literal('multi_choice'), options: z.array(option).min(3).max(10), selectCount: z.number().int().min(2).max(5),
  }).strict(),
  // essay: `responseType: 'long_text'` báo cho FE dùng ô soạn thảo nhiều dòng. maxWords (nếu có) chỉ là hướng dẫn hiển thị.
  essay: z.object({
    prompt: z.string().trim().min(1).max(8000), responseType: z.literal('long_text'),
    minWords: z.number().int().min(1).max(2000), maxWords: z.number().int().min(1).max(5000).optional(), placeholder: z.string().trim().max(200).optional(),
  }).strict(),
  // file_submission: câu trả lời là tệp ghi âm/video. Giá trị mặc định được điền ngay lúc kiểm tra nên nội dung lưu trong DB luôn đầy đủ (không phải suy ra lúc đọc).
  file_submission: z.object({
    prompt: z.string().trim().min(1).max(8000), responseType: z.literal('file'),
    maxFiles: z.number().int().min(1).max(3).default(1),
    allowedExtensions: z.array(z.enum(SUBMISSION_EXTENSIONS)).min(1).max(SUBMISSION_EXTENSIONS.length).default([...SUBMISSION_EXTENSIONS]),
    maxDurationSeconds: z.number().int().min(10).max(3600).optional(), placeholder: z.string().trim().max(200).optional(),
  }).strict(),
};

const choiceKey = z.object({ answer: answerText, acceptedAnswers: z.array(answerText).min(1).max(8), gradingMethod }).strict();
const textKey = z.object({
  answer: answerText, acceptedAnswers: z.array(answerText).min(1).max(20), maxWords: z.number().int().min(1).max(10), gradingMethod,
}).strict();
const answerKeySchemas = {
  multiple_choice: choiceKey,
  true_false_not_given: choiceKey,
  fill_blank: textKey,
  matching: choiceKey,
  short_answer: textKey,
  // Không có `answer`/`acceptedAnswers`: đáp án là TẬP N giá trị, thứ tự không quan trọng.
  multiple_select: z.object({ answers: z.array(answerText).min(2).max(5), gradingMethod }).strict(),
  // essay không có đáp án chuẩn; việc kiểm tra "phải trống" làm riêng trong validateQuestionPayload.
  essay: z.null(),
  file_submission: z.null(),
};

// Chuẩn hóa để so sánh đáp án: bỏ khoảng trắng thừa, không phân biệt hoa/thường (đúng với grading_method "normalized_exact").
const normalize = (s) => String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const countWords = (s) => String(s).trim().split(/\s+/).filter(Boolean).length;

const zodIssues = (prefix, err) => err.issues.map((i) => ({ path: [prefix, ...i.path].join('.'), message: i.message }));

/**
 * Kiểm tra một câu hỏi: cấu trúc từng phần + tính NHẤT QUÁN giữa nội dung và đáp án
 * (đáp án phải là một trong các lựa chọn, đáp án điền từ không vượt giới hạn số từ...).
 * Trả { ok: true, content, answerKey } (dữ liệu đã chuẩn hóa) hoặc { ok: false, issues: [{ path, message }] }.
 */
function validateQuestionPayload({ type, content, answerKey }) {
  if (!SUPPORTED_TYPES.includes(type)) {
    return { ok: false, issues: [{ path: 'type', message: `Question type "${type}" is not supported yet. Supported: ${SUPPORTED_TYPES.join(', ')}.` }] };
  }
  const issues = [];
  const c = contentSchemas[type].safeParse(content);
  // essay: câu hỏi chấm tay KHÔNG có đáp án chuẩn; coi "không gửi" như null, còn gửi giá trị thật thì từ chối (tránh nhầm lẫn là có chấm tự động).
  const a = isManualType(type) && answerKey === undefined ? { success: true, data: null } : answerKeySchemas[type].safeParse(answerKey);
  if (!c.success) issues.push(...zodIssues('content', c.error));
  if (!a.success) {
    if (isManualType(type)) issues.push({ path: 'answerKey', message: `Type "${type}" is graded by a teacher and must not have an answerKey.` });
    else issues.push(...zodIssues('answerKey', a.error));
  }
  if (issues.length) return { ok: false, issues };

  const ct = c.data; const ak = a.data;
  if (isManualType(type)) {
    if (type === 'essay' && ct.maxWords !== undefined && ct.maxWords < ct.minWords) return { ok: false, issues: [{ path: 'content.maxWords', message: 'maxWords must not be less than minWords.' }] };
    if (type === 'file_submission' && new Set(ct.allowedExtensions).size !== ct.allowedExtensions.length) return { ok: false, issues: [{ path: 'content.allowedExtensions', message: 'allowedExtensions must be unique.' }] };
    // Rubric do SERVER gắn (người dùng không tự đặt) để mọi câu cùng dạng dùng cùng bộ tiêu chí IELTS và chấm nhất quán.
    // (Dạng chấm tay khác nhau có rubric khác nhau: essay = Writing, file_submission = Speaking; xem grading/rubrics.js.)
    return { ok: true, content: ct, answerKey: null, rubric: defaultRubricFor(type) };
  }
  const add = (path, message) => issues.push({ path, message });

  // multiple_select (M9d): tập đáp án đúng gồm đúng N giá trị khác nhau, đều nằm trong danh sách lựa chọn, và N < số lựa chọn.
  if (isMultiSelectType(type)) {
    const values = ct.options.map((o) => o.value);
    if (new Set(values.map(normalize)).size !== values.length) add('content.options', 'Option values must be unique.');
    if (ct.selectCount >= values.length) add('content.selectCount', 'selectCount must be less than the number of options.');
    if (ak.answers.length !== ct.selectCount) add('answerKey.answers', `answers must contain exactly selectCount (${ct.selectCount}) values.`);
    if (new Set(ak.answers).size !== ak.answers.length) add('answerKey.answers', 'answers contains duplicates.');
    for (const v of ak.answers) if (!values.includes(v)) add('answerKey.answers', `Answer "${v}" is not one of the options.`);
    return issues.length ? { ok: false, issues } : { ok: true, content: ct, answerKey: ak, rubric: null };
  }

  // Họ "chọn đáp án" (gồm matching): các giá trị lựa chọn phải duy nhất và đáp án phải nằm trong danh sách.
  if (isChoiceType(type)) {
    const values = ct.options.map((o) => o.value);
    if (new Set(values.map(normalize)).size !== values.length) add('content.options', 'Option values must be unique.');
    if (type === 'true_false_not_given') {
      const ok = TFNG_OPTION_SETS.some((set) => set.length === values.length && set.every((v) => values.includes(v)));
      if (!ok) add('content.options', `Options must be exactly one of: ${TFNG_OPTION_SETS.map((s) => s.join('/')).join(' or ')}.`);
    }
    for (const v of ak.acceptedAnswers) if (!values.includes(v)) add('answerKey.acceptedAnswers', `Accepted answer "${v}" is not one of the options.`);
    if (!values.includes(ak.answer)) add('answerKey.answer', `Answer "${ak.answer}" is not one of the options.`);
  } else if (isTextType(type)) {
    // Họ "gõ chữ" (fill_blank, short_answer): giới hạn số từ của đáp án khớp với giới hạn hiển thị cho học viên.
    if (ak.maxWords !== ct.maxWords) add('answerKey.maxWords', 'maxWords must equal content.maxWords.');
    for (const v of ak.acceptedAnswers) {
      if (countWords(v) > ct.maxWords) add('answerKey.acceptedAnswers', `Accepted answer "${v}" has more than ${ct.maxWords} word(s).`);
    }
  }
  if (!ak.acceptedAnswers.map(normalize).includes(normalize(ak.answer))) add('answerKey.acceptedAnswers', 'acceptedAnswers must include the main answer.');
  if (new Set(ak.acceptedAnswers.map(normalize)).size !== ak.acceptedAnswers.length) add('answerKey.acceptedAnswers', 'acceptedAnswers contains duplicates.');

  return issues.length ? { ok: false, issues } : { ok: true, content: ct, answerKey: ak, rubric: null };
}

module.exports = { SUPPORTED_TYPES, TFNG_OPTION_SETS, validateQuestionPayload, normalize, countWords };
