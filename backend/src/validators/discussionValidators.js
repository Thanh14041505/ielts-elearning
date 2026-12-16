'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

// Văn bản thuần: cắt khoảng trắng hai đầu, không cho rỗng. Giới hạn theo KÝ TỰ để người dùng tiếng Việt không bị tính theo byte.
const title = z.string().trim().min(1, 'Tiêu đề không được để trống').max(200);
const threadBody = z.string().trim().min(1, 'Nội dung không được để trống').max(5000);
const replyBody = z.string().trim().min(1, 'Nội dung không được để trống').max(3000);

const threadStatus = z.enum(['open', 'closed', 'hidden']);
const replyStatus = z.enum(['visible', 'hidden']);
const threadId = z.coerce.number().int().positive();
const replyId = z.coerce.number().int().positive();

// q = từ khóa tìm trong tiêu đề + nội dung; mine=true = chỉ bài do chính người gọi đăng. Lọc ở BE để phân trang/tổng số luôn đúng
// (trước đây FE lọc trên trang hiện tại nên sang trang khác là sai). Từ khóa rỗng sau khi cắt khoảng trắng = không lọc.
const boolQuery = z.enum(['true', 'false']).transform((v) => v === 'true');
const list = {
  params: idParam('classId'),
  query: z.object({
    ...paginationQuery, status: threadStatus.optional(),
    q: z.string().trim().max(100).transform((v) => (v === '' ? undefined : v)).optional(), mine: boolQuery.optional(),
  }),
};
const create = { params: idParam('classId'), body: z.object({ title, body: threadBody }).strict() };
// Trả lời phân trang mặc định 20/trang, tối đa 100 (dùng chung paginationQuery).
const get = { params: idParam('threadId'), query: z.object({ ...paginationQuery }) };
const update = {
  params: idParam('threadId'),
  body: z.object({ title: title.optional(), body: threadBody.optional(), status: threadStatus.optional() }).strict()
    .refine((b) => Object.keys(b).length > 0, 'Cần ít nhất một field để cập nhật'),
};
const remove = { params: idParam('threadId') };
const reply = { params: idParam('threadId'), body: z.object({ body: replyBody }).strict() };
const replyParams = z.object({ threadId, replyId });
const replyUpdate = { params: replyParams, body: z.object({ status: replyStatus }).strict() };
const replyRemove = { params: replyParams };

module.exports = { list, create, get, update, remove, reply, replyUpdate, replyRemove };
