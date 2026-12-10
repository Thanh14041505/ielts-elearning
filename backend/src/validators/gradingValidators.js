'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

// Hàng đợi: mặc định bài CHỜ CHẤM; status=graded để xem lại bài đã chấm (kiểm tra/chấm lại).
const queue = {
  query: z.object({
    ...paginationQuery, status: z.enum(['pending', 'graded']).default('pending'),
    classId: z.coerce.number().int().positive().optional(), assessmentId: z.coerce.number().int().positive().optional(),
  }),
};
const getAnswer = { params: idParam('answerId') };
// rubricScores chỉ cần là object ở tầng HTTP: kiểm tra từng tiêu chí (đủ/thừa, 0-9, bước 0,5) do rubric trong SNAPSHOT của đề quyết định ở service.
const grade = {
  params: idParam('answerId'),
  body: z.object({ rubricScores: z.record(z.string(), z.unknown()), feedback: z.string().max(5000).optional() }).strict(),
};

// Nhận xét chung cho cả lượt. null hoặc chuỗi rỗng = xóa nhận xét.
const overallFeedback = {
  params: idParam('attemptId'),
  body: z.object({ overallFeedback: z.string().max(2000).nullable() }).strict(),
};

const feedbackFile = { params: z.object({ answerId: z.coerce.number().int().positive(), fileId: z.coerce.number().int().positive() }) };

module.exports = { queue, getAnswer, grade, feedbackFile, overallFeedback };
