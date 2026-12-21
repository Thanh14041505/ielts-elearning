'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const skillCode = z.enum(['listening', 'reading', 'writing', 'speaking']);
const questionType = z.enum(['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select']);
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

// fileId: tệp đã tải lên bằng POST /files với purpose "import". status: trạng thái cho câu/nhóm MỚI tạo
// (mặc định published để dùng ngay vì chưa có API xuất bản hàng loạt; cập nhật câu đã có KHÔNG đổi status).
const importQuestions = {
  body: z.object({ fileId: z.number().int().positive(), status: z.enum(['draft', 'published']).default('published'), dryRun: z.boolean().default(false) }).strict(),
};
// Import học viên (chỉ Admin). dryRun: chạy thử, không ghi gì. responseFormat: 'xlsx' trả luôn tệp kết quả (kèm mật khẩu tạm) để tải về.
const importStudents = {
  body: z.object({ fileId: z.number().int().positive(), dryRun: z.boolean().default(false), responseFormat: z.enum(['json', 'xlsx']).default('json') }).strict(),
};
const jobList = { query: z.object({ ...paginationQuery, type: z.enum(['questions', 'students']).optional() }) };
const jobGet = { params: idParam('jobId') };
const questionExport = {
  query: z.object({
    skillCode: skillCode.optional(), type: questionType.optional(), difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    topicId: z.coerce.number().int().positive().optional(), groupId: z.coerce.number().int().positive().optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(), mine: bool.optional(),
  }).strict(),
};
const classResults = { params: idParam('classId') };

const studentTemplate = { query: z.object({ format: z.enum(['legacy', 'input']).optional() }) };

module.exports = { studentTemplate, importQuestions, importStudents, jobList, jobGet, questionExport, classResults };
