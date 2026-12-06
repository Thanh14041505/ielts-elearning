'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const start = { params: idParam('assessmentId') };
const get = { params: idParam('attemptId') };
const submit = { params: idParam('attemptId') };
// answer: chuỗi (giá trị lựa chọn hoặc nội dung điền) hoặc null để bỏ chọn/xóa. Kiểm tra theo từng dạng câu hỏi ở service (dựa trên snapshot).
const saveAnswer = {
  params: z.object({ attemptId: z.coerce.number().int().positive(), assessmentQuestionId: z.coerce.number().int().positive() }),
  // 20000 ký tự là trần cho câu essay; giới hạn thật theo từng dạng (câu chọn/điền ngắn hơn nhiều) do service kiểm tra theo snapshot.
  // Chọn nhiều đáp án (M9d) gửi MẢNG giá trị lựa chọn (tối đa 5 phần tử theo schema câu hỏi, ở đây chặn trần 10 để payload nhỏ); service kiểm tra theo dạng câu.
  body: z.object({ answer: z.union([z.string().max(20000), z.array(z.string().max(100)).max(10), z.null()]) }).strict(),
};

const result = { params: idParam('attemptId') };
// Gắn/gỡ tệp ghi âm vào câu file_submission (M9c): cả ba id nằm trên đường dẫn, không có body.
const fileOp = { params: z.object({ attemptId: z.coerce.number().int().positive(), assessmentQuestionId: z.coerce.number().int().positive(), fileId: z.coerce.number().int().positive() }) };
const listMine = { query: z.object({ ...paginationQuery, assessmentId: z.coerce.number().int().positive().optional() }) };

module.exports = { start, get, submit, saveAnswer, result, listMine, fileOp };
