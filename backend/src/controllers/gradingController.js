'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

function createGradingController({ gradingService: s }) {
  return {
    queue: h(async (req, res) => { const { items, pagination } = await s.queue(req.auth, req.query); res.json({ data: items, pagination }); }),
    getAnswer: h(async (req, res) => res.json({ data: await s.getAnswer(req.auth, req.params.answerId) })),
    attachFeedbackFile: h(async (req, res) => res.json({ data: await s.attachFeedbackFile(req.auth, req.params.answerId, req.params.fileId, req.id) })),
    detachFeedbackFile: h(async (req, res) => res.json({ data: await s.detachFeedbackFile(req.auth, req.params.answerId, req.params.fileId, req.id) })),
    setOverallFeedback: h(async (req, res) => res.json({ data: await s.setOverallFeedback(req.auth, req.params.attemptId, req.body, req.id) })),
    grade: h(async (req, res) => res.json({ data: await s.grade(req.auth, req.params.answerId, req.body, req.id) })),
  };
}

module.exports = { createGradingController };
