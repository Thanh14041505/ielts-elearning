'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const type = z.enum(['practice', 'assignment', 'mock_test']);
const releasePolicy = z.enum(['after_submit', 'after_grading', 'after_close', 'manual']);
const skillCode = z.enum(['listening', 'reading', 'writing', 'speaking']);
const questionType = z.enum(['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select']);
const difficulty = z.enum(['easy', 'medium', 'hard']);
const text = (max) => z.string().trim().max(max);
// Thời điểm theo ISO 8601 có múi giờ (vd 2026-12-01T09:00:00Z hoặc +07:00); đổi sang Date để server xử lý theo UTC.
const instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const minutes = z.number().int().min(1).max(600);
const atLeastOne = (b) => Object.keys(b).length > 0;
const windowOk = (b) => !(b.opensAt && b.closesAt) || b.closesAt > b.opensAt;

// Một phần của đề kèm danh sách câu hỏi (dùng khi tạo đề trọn gói hoặc thay cấu trúc đề nháp).
const structureSection = z.object({
  skillCode, title: text(200).min(1), instructions: text(10000).optional(), timeLimitMinutes: minutes.optional(),
  questionIds: z.array(z.number().int().positive()).max(100).default([]),
}).strict();
const sectionsArray = z.array(structureSection).max(10);

const create = {
  body: z.object({
    sections: sectionsArray.optional(),
    classId: z.number().int().positive().optional(), isPublicPractice: z.boolean().default(false),
    title: text(200).min(1), description: text(5000).optional(), type, instructions: text(10000).optional(),
    timeLimitMinutes: minutes.optional(), opensAt: instant.optional(), closesAt: instant.optional(),
    maxAttempts: z.number().int().min(1).max(20).default(1), releasePolicy: releasePolicy.default('after_grading'),
    randomizeQuestions: z.boolean().default(false), shuffleOptions: z.boolean().default(false),
  }).strict()
    .refine(windowOk, { message: 'closesAt must be after opensAt', path: ['closesAt'] })
    .refine((b) => (b.isPublicPractice ? b.classId === undefined : b.classId !== undefined), { message: 'Send classId, or set isPublicPractice=true without classId', path: ['classId'] }),
};
const list = {
  query: z.object({ ...paginationQuery, classId: z.coerce.number().int().positive().optional(), status: z.enum(['draft', 'published', 'archived']).optional(), type: type.optional(), q: text(100).optional() }),
};
const get = { params: idParam('assessmentId') };
// status chỉ nhận 'archived'; 'published' đi qua POST /publish.
const update = {
  params: idParam('assessmentId'),
  body: z.object({
    title: text(200).min(1).optional(), description: text(5000).nullable().optional(), type: type.optional(), instructions: text(10000).nullable().optional(),
    timeLimitMinutes: minutes.nullable().optional(), opensAt: instant.nullable().optional(), closesAt: instant.nullable().optional(),
    maxAttempts: z.number().int().min(1).max(20).optional(), releasePolicy: releasePolicy.optional(), resultsReleased: z.boolean().optional(),
    randomizeQuestions: z.boolean().optional(), shuffleOptions: z.boolean().optional(), status: z.literal('archived').optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật').refine(windowOk, { message: 'closesAt must be after opensAt', path: ['closesAt'] }),
};

// Thay TOÀN BỘ cấu trúc (phần + câu) của đề nháp trong một transaction. sections=[] để xóa sạch cấu trúc.
const structure = { params: idParam('assessmentId'), body: z.object({ sections: sectionsArray }).strict() };

const sectionCreate = {
  params: idParam('assessmentId'),
  body: z.object({ skillCode, title: text(200).min(1), instructions: text(10000).optional(), timeLimitMinutes: minutes.optional() }).strict(),
};
const sectionParams = z.object({ assessmentId: z.coerce.number().int().positive(), sectionId: z.coerce.number().int().positive() });
const sectionUpdate = {
  params: sectionParams,
  body: z.object({ title: text(200).min(1).optional(), instructions: text(10000).nullable().optional(), timeLimitMinutes: minutes.nullable().optional() }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};
const sectionDelete = { params: sectionParams };

const addQuestions = { params: sectionParams, body: z.object({ questionIds: z.array(z.number().int().positive()).min(1).max(100) }).strict() };
// Thứ tự mới = danh sách id theo thứ tự muốn có. Kiểm tra "đủ và đúng tập id" làm ở BE (cần dữ liệu hiện tại), ở đây chỉ kiểm hình dạng.
const idList = (field) => z.object({ [field]: z.array(z.number().int().positive()).min(1).max(200) }).strict();
const sectionsOrder = { params: idParam('assessmentId'), body: idList('sectionIds') };
const questionsOrder = { params: sectionParams, body: idList('assessmentQuestionIds') };
const removeQuestion = { params: z.object({ assessmentId: z.coerce.number().int().positive(), assessmentQuestionId: z.coerce.number().int().positive() }) };

// Tạo đề tự động theo tiêu chí. by="group": chọn cả nhóm (đoạn đọc/bài nghe) để không tách rời câu khỏi đoạn; khi đó chỉ nhận topicId.
const generate = {
  params: idParam('assessmentId'),
  body: z.object({
    sectionId: z.number().int().positive(), by: z.enum(['question', 'group']).default('question'), count: z.number().int().min(1).max(100),
    topicId: z.number().int().positive().optional(), difficulty: difficulty.optional(), type: questionType.optional(), groupId: z.number().int().positive().optional(),
    seed: z.number().int().min(0).max(2147483647).optional(),
  }).strict().refine((b) => b.by !== 'group' || (b.difficulty === undefined && b.type === undefined && b.groupId === undefined),
    { message: 'When by="group" only topicId can be used as a filter', path: ['by'] }),
};
const publish = { params: idParam('assessmentId') };

module.exports = { create, list, get, update, structure, sectionCreate, sectionUpdate, sectionDelete, sectionsOrder, questionsOrder, addQuestions, removeQuestion, generate, publish };
