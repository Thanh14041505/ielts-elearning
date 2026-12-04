'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

function createAttemptController({ attemptService: s }) {
  return {
    // 201 khi tạo lượt mới, 200 khi trả lại lượt đang làm dở (bắt đầu là idempotent).
    start: h(async (req, res) => {
      const { attempt, created } = await s.start(req.auth, req.params.assessmentId, req.id);
      res.status(created ? 201 : 200).json({ data: attempt });
    }),
    get: h(async (req, res) => res.json({ data: await s.get(req.auth, req.params.attemptId) })),
    saveAnswer: h(async (req, res) => res.json({ data: await s.saveAnswer(req.auth, req.params.attemptId, req.params.assessmentQuestionId, req.body.answer) })),
    result: h(async (req, res) => res.json({ data: await s.result(req.auth, req.params.attemptId) })),
    listMine: h(async (req, res) => { const { items, pagination } = await s.listMine(req.auth, req.query); res.json({ data: items, pagination }); }),
    attachFile: h(async (req, res) => res.json({ data: await s.attachFile(req.auth, req.params.attemptId, req.params.assessmentQuestionId, req.params.fileId) })),
    detachFile: h(async (req, res) => res.json({ data: await s.detachFile(req.auth, req.params.attemptId, req.params.assessmentQuestionId, req.params.fileId) })),
    submit: h(async (req, res) => res.json({ data: await s.submit(req.auth, req.params.attemptId, req.id) })),
  };
}

module.exports = { createAttemptController };
