'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/discussionValidators');

// Thao tác trên MỘT bài/trả lời. Danh sách và tạo bài nằm ở classRoutes (/classes/:classId/discussions).
// Route chặn thô theo vai trò (Manager chỉ đọc); quyền theo lớp/tác giả do discussionService kiểm tra lại.
module.exports = ({ discussionController, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  const writers = authorize('admin', 'teacher', 'student');
  r.get('/:threadId', validate(v.get), discussionController.get);
  r.patch('/:threadId', writers, validate(v.update), discussionController.update);
  r.delete('/:threadId', writers, validate(v.remove), discussionController.remove);
  r.post('/:threadId/replies', writers, validate(v.reply), discussionController.reply);
  r.patch('/:threadId/replies/:replyId', writers, validate(v.replyUpdate), discussionController.replyUpdate);
  r.delete('/:threadId/replies/:replyId', writers, validate(v.replyRemove), discussionController.replyRemove);
  return r;
};
