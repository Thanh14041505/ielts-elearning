'use strict';
const { z } = require('zod');

/**
 * Schema theo TỪNG dạng câu hỏi cho content_json / answer_key_json.
 * Thiết kế dựa trên bộ dữ liệu demo (question_bank_demo.json): hiện hỗ trợ 3 dạng có dữ liệu thật là
 *   multiple_choice, true_false_not_given, fill_blank.
 * Các dạng còn lại (matching, short_answer, essay, file_submission) CHƯA có schema và bị từ chối rõ ràng,
 * để không có dạng nào được lưu mà chưa ai quyết định cấu trúc đáp án của nó.
 *
 * Quy ước JSON bên trong dùng camelCase (đồng nhất với API). Nguồn demo dùng snake_case nên có bước chuyển đổi
 * ở demoImport.js.
 *
 * Các schema đều .strict(): field lạ bị từ chối. Nhờ vậy content_json an toàn để trả nguyên cho học viên
 * (không thể lẫn đáp án vào đó); đáp án CHỈ nằm trong answer_key_json.
 */
const SUPPORTED_TYPES = ['multiple_choice', 'true_false_not_given', 'fill_blank'];

// Hai bộ lựa chọn hợp lệ cho dạng "đúng/sai/không có thông tin" của IELTS (Reading dùng TRUE/FALSE, một số đề dùng YES/NO).
const TFNG_OPTION_SETS = [['TRUE', 'FALSE', 'NOT GIVEN'], ['YES', 'NO', 'NOT GIVEN']];

const prompt = z.string().trim().min(1).max(4000);
const option = z.object({ value: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(1000) }).strict();
const gradingMethod = z.literal('normalized_exact');
const answerText = z.string().trim().min(1).max(200);

const contentSchemas = {
  multiple_choice: z.object({ prompt, responseType: z.literal('single_choice'), options: z.array(option).min(2).max(8) }).strict(),
  true_false_not_given: z.object({ prompt, responseType: z.literal('single_choice'), options: z.array(option).length(3) }).strict(),
  fill_blank: z.object({
    prompt, responseType: z.literal('text'), maxWords: z.number().int().min(1).max(10), placeholder: z.string().trim().max(200).optional(),
  }).strict(),
};

const choiceKey = z.object({ answer: answerText, acceptedAnswers: z.array(answerText).min(1).max(8), gradingMethod }).strict();
const answerKeySchemas = {
  multiple_choice: choiceKey,
  true_false_not_given: choiceKey,
  fill_blank: z.object({
    answer: answerText, acceptedAnswers: z.array(answerText).min(1).max(20), maxWords: z.number().int().min(1).max(10), gradingMethod,
  }).strict(),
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
  const a = answerKeySchemas[type].safeParse(answerKey);
  if (!c.success) issues.push(...zodIssues('content', c.error));
  if (!a.success) issues.push(...zodIssues('answerKey', a.error));
  if (issues.length) return { ok: false, issues };

  const ct = c.data; const ak = a.data;
  const add = (path, message) => issues.push({ path, message });

  if (type === 'multiple_choice' || type === 'true_false_not_given') {
    const values = ct.options.map((o) => o.value);
    if (new Set(values.map(normalize)).size !== values.length) add('content.options', 'Option values must be unique.');
    if (type === 'true_false_not_given') {
      const ok = TFNG_OPTION_SETS.some((set) => set.length === values.length && set.every((v) => values.includes(v)));
      if (!ok) add('content.options', `Options must be exactly one of: ${TFNG_OPTION_SETS.map((s) => s.join('/')).join(' or ')}.`);
    }
    for (const v of ak.acceptedAnswers) if (!values.includes(v)) add('answerKey.acceptedAnswers', `Accepted answer "${v}" is not one of the options.`);
    if (!values.includes(ak.answer)) add('answerKey.answer', `Answer "${ak.answer}" is not one of the options.`);
  } else {
    if (ak.maxWords !== ct.maxWords) add('answerKey.maxWords', 'maxWords must equal content.maxWords.');
    for (const v of ak.acceptedAnswers) {
      if (countWords(v) > ct.maxWords) add('answerKey.acceptedAnswers', `Accepted answer "${v}" has more than ${ct.maxWords} word(s).`);
    }
  }
  if (!ak.acceptedAnswers.map(normalize).includes(normalize(ak.answer))) add('answerKey.acceptedAnswers', 'acceptedAnswers must include the main answer.');
  if (new Set(ak.acceptedAnswers.map(normalize)).size !== ak.acceptedAnswers.length) add('answerKey.acceptedAnswers', 'acceptedAnswers contains duplicates.');

  return issues.length ? { ok: false, issues } : { ok: true, content: ct, answerKey: ak };
}

module.exports = { SUPPORTED_TYPES, TFNG_OPTION_SETS, validateQuestionPayload, normalize, countWords };
