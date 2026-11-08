'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const purpose = z.enum(['lesson_resource', 'listening_audio', 'feedback', 'import', 'submission']);

const upload = { body: z.object({ purpose }) }; // field text đi kèm tệp trong multipart
const list = { query: z.object({ ...paginationQuery, purpose: purpose.optional() }) };
const byId = { params: idParam('fileId') };
// Token nằm trong query của URL có chữ ký.
const content = { params: idParam('fileId'), query: z.object({ token: z.string().min(20).max(2000) }) };

module.exports = { upload, list, byId, content };
