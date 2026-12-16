'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const skillCode = z.enum(['listening', 'reading', 'writing', 'speaking']);
// Nhận cả 7 dạng của PRD để dạng chưa hỗ trợ trả thông báo rõ ràng ("not supported yet") thay vì lỗi enum mơ hồ.
const questionType = z.enum(['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select']);
const difficulty = z.enum(['easy', 'medium', 'hard']);
const status = z.enum(['draft', 'published', 'archived']);
const text = (max) => z.string().trim().max(max);
// content/answerKey là object JSON bất kỳ ở tầng HTTP; cấu trúc chi tiết do schema theo dạng câu hỏi kiểm tra ở service.
const jsonObject = z.record(z.string(), z.unknown());
const atLeastOne = (b) => Object.keys(b).length > 0;
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const skillsAndTopics = {
  topicCreate: { body: z.object({ name: text(120).min(1), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Chỉ gồm chữ thường, số và "-"').max(120).optional(), description: text(500).optional() }).strict() },
};

// Câu con khi tạo nhóm trọn bộ: giống tạo câu thường nhưng KHÔNG có skillCode (lấy theo nhóm), groupId (là nhóm đang tạo)
// và groupPosition (theo thứ tự mảng, từ 1). `status` mặc định theo nhóm.
const groupChildQuestion = z.object({
  type: questionType, difficulty: difficulty.default('medium'), topicId: z.number().int().positive().optional(),
  content: jsonObject, answerKey: jsonObject.nullable().optional(), explanation: text(5000).optional(),
  points: z.number().positive().max(100).optional(), status: status.optional(),
}).strict();
const groupCreate = {
  body: z.object({
    skillCode, title: text(200).min(1), instructions: text(5000).optional(), passageText: text(100000).optional(),
    topicId: z.number().int().positive().optional(), audioFileId: z.number().int().positive().optional(),
    status: status.default('draft'),
    // Tùy chọn: tạo luôn các câu con trong MỘT transaction (một lỗi thì không tạo gì).
    questions: z.array(groupChildQuestion).max(60).optional(),
  }).strict(),
};
const groupList = {
  query: z.object({ ...paginationQuery, skillCode: skillCode.optional(), topicId: z.coerce.number().int().positive().optional(), status: status.optional(), q: text(100).optional() }),
};
const groupGet = { params: idParam('groupId') };
const groupUpdate = {
  params: idParam('groupId'),
  body: z.object({
    title: text(200).min(1).optional(), instructions: text(5000).nullable().optional(), passageText: text(100000).nullable().optional(),
    topicId: z.number().int().positive().nullable().optional(), audioFileId: z.number().int().positive().nullable().optional(), status: status.optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};

const questionCreate = {
  body: z.object({
    skillCode, type: questionType, difficulty: difficulty.default('medium'),
    topicId: z.number().int().positive().optional(), groupId: z.number().int().positive().optional(), groupPosition: z.number().int().min(1).max(500).optional(),
    // answerKey tùy chọn ở tầng HTTP vì câu chấm tay (essay) không có đáp án chuẩn; dạng tự chấm thiếu answerKey vẫn bị từ chối ở schema theo dạng.
    content: jsonObject, answerKey: jsonObject.nullable().optional(), explanation: text(5000).optional(),
    // points KHÔNG có mặc định ở đây: mặc định phụ thuộc dạng câu (tự chấm = 1, essay = 9) nên do service quyết định.
    points: z.number().positive().max(100).optional(), status: status.default('draft'),
  }).strict(),
};
// Thay cả bộ câu con của nhóm (PUT = thay thế): mỗi phần tử là một câu con đầy đủ như lúc tạo nhóm; có `questionId` = giữ và cập nhật
// câu đã có (không đổi `type`), không có = thêm câu mới; câu đang có mà không được liệt kê = bị lưu trữ. Thứ tự mảng = vị trí 1..n.
const groupStructure = {
  params: idParam('groupId'),
  body: z.object({
    questions: z.array(groupChildQuestion.extend({ questionId: z.number().int().positive().optional() }).strict()).min(1).max(60),
  }).strict(),
};
const questionList = {
  query: z.object({
    ...paginationQuery, skillCode: skillCode.optional(), type: questionType.optional(), difficulty: difficulty.optional(),
    topicId: z.coerce.number().int().positive().optional(), groupId: z.coerce.number().int().positive().optional(),
    status: status.optional(), q: text(100).optional(), mine: bool.optional(),
  }),
};
const questionGet = { params: idParam('questionId') };
// skillCode và type KHÔNG đổi được sau khi tạo (.strict() từ chối nếu gửi lên).
const questionUpdate = {
  params: idParam('questionId'),
  body: z.object({
    difficulty: difficulty.optional(), topicId: z.number().int().positive().nullable().optional(),
    groupId: z.number().int().positive().nullable().optional(), groupPosition: z.number().int().min(1).max(500).optional(),
    content: jsonObject.optional(), answerKey: jsonObject.nullable().optional(), explanation: text(5000).nullable().optional(),
    points: z.number().positive().max(100).optional(), status: status.optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};

module.exports = { ...skillsAndTopics, groupCreate, groupList, groupGet, groupUpdate, groupStructure, questionCreate, questionList, questionGet, questionUpdate };
