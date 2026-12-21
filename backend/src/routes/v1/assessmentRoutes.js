'use strict';
const express = require('express');
const { validate } = require('../../middleware/validate');
const { authorize } = require('../../middleware/authorize');
const v = require('../../validators/assessmentValidators');
const { paginationQuery } = require('../../utils/pagination');
const { z } = require('zod');
const av = require('../../validators/attemptValidators');

/**
 * Đề thi. Đọc: mọi vai trò nhưng service trả MẶT NHÌN khác nhau (học viên chỉ thấy thông tin đề, không có câu hỏi/đáp án).
 * Ghi: chỉ Admin và Giáo viên (giáo viên chỉ với lớp mình dạy, kiểm tra ở service). Manager chỉ đọc.
 */
module.exports = ({ assessmentController: c, attemptController: ac, analyticsController: an, authenticate }) => {
  const r = express.Router();
  r.use(authenticate);
  const write = authorize('admin', 'teacher');

  r.get('/', validate(v.list), c.list);
  r.post('/', write, validate(v.create), c.create);
  r.get('/:assessmentId', validate(v.get), c.get);
  r.patch('/:assessmentId', write, validate(v.update), c.update);
  r.put('/:assessmentId/structure', write, validate(v.structure), c.replaceStructure);

  r.post('/:assessmentId/sections', write, validate(v.sectionCreate), c.addSection);
  r.patch('/:assessmentId/sections/:sectionId', write, validate(v.sectionUpdate), c.updateSection);
  r.delete('/:assessmentId/sections/:sectionId', write, validate(v.sectionDelete), c.deleteSection);
  r.put('/:assessmentId/sections/order', write, validate(v.sectionsOrder), c.reorderSections);
  r.put('/:assessmentId/sections/:sectionId/questions/order', write, validate(v.questionsOrder), c.reorderQuestions);
  r.post('/:assessmentId/sections/:sectionId/questions', write, validate(v.addQuestions), c.addQuestions);
  r.delete('/:assessmentId/questions/:assessmentQuestionId', write, validate(v.removeQuestion), c.removeQuestion);

  // Bảng kết quả từng học viên của đề (lượt tốt nhất, trạng thái): Admin/Manager/giáo viên của lớp.
  r.get('/:assessmentId/exam-tickets', authorize('admin'),
    validate({ ...v.get, query: z.object(paginationQuery).strict() }), c.examTickets);
  r.get('/:assessmentId/results', authorize('admin', 'manager', 'teacher'), validate(v.get), an.assessmentResults);

  r.post('/:assessmentId/generate', write, validate(v.generate), c.generate);
  r.post('/:assessmentId/publish', write, validate(v.publish), c.publish);
  r.post('/:assessmentId/duplicate', write, validate(v.get), c.duplicate);

  // Bắt đầu làm bài (M7): chỉ học viên; idempotent (trả lại lượt đang làm dở).
  r.post('/:assessmentId/attempts', authorize('student'), validate(av.start), ac.start);
  return r;
};
