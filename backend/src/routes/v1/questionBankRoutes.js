'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/questionBankValidators');

/**
 * Ngân hàng câu hỏi: dữ liệu chứa ĐÁP ÁN nên học viên bị chặn hoàn toàn ở đây.
 * Đọc: Admin, Manager (chỉ xem), Teacher. Ghi: Admin, Teacher (Teacher chỉ sửa mục của mình, kiểm tra ở service).
 */
module.exports = ({ questionBankController: c, authenticate }) => {
  const r = express.Router();
  // Router này được mount ở gốc /api/v1, nên KHÔNG dùng r.use(authenticate): làm vậy sẽ khiến mọi đường dẫn lạ
  // trả 401 thay vì 404. authenticate được gắn riêng cho từng route.
  const read = [authenticate, authorize('admin', 'manager', 'teacher')];
  const write = [authenticate, authorize('admin', 'teacher')];

  r.get('/skills', ...read, c.skills);
  r.get('/topics', ...read, c.topics);
  r.post('/topics', ...write, validate(v.topicCreate), c.createTopic);

  r.get('/question-groups', ...read, validate(v.groupList), c.listGroups);
  r.post('/question-groups', ...write, validate(v.groupCreate), c.createGroup);
  r.get('/question-groups/:groupId', ...read, validate(v.groupGet), c.getGroup);
  r.patch('/question-groups/:groupId', ...write, validate(v.groupUpdate), c.updateGroup);
  r.put('/question-groups/:groupId/structure', ...write, validate(v.groupStructure), c.replaceGroupQuestions);

  r.get('/questions', ...read, validate(v.questionList), c.listQuestions);
  r.post('/questions', ...write, validate(v.questionCreate), c.createQuestion);
  r.get('/questions/:questionId', ...read, validate(v.questionGet), c.getQuestion);
  r.patch('/questions/:questionId', ...write, validate(v.questionUpdate), c.updateQuestion);
  return r;
};
