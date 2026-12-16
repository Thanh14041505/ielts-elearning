'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

function createQuestionBankController({ questionBankService: s }) {
  return {
    skills: h(async (req, res) => res.json({ data: await s.listSkills() })),
    topics: h(async (req, res) => res.json({ data: await s.listTopics() })),
    createTopic: h(async (req, res) => res.status(201).json({ data: await s.createTopic(req.auth, req.body, req.id) })),

    createGroup: h(async (req, res) => res.status(201).json({ data: await s.createGroup(req.auth, req.body, req.id) })),
    listGroups: h(async (req, res) => { const { items, pagination } = await s.listGroups(req.auth, req.query); res.json({ data: items, pagination }); }),
    getGroup: h(async (req, res) => res.json({ data: await s.getGroup(req.auth, req.params.groupId) })),
    replaceGroupQuestions: h(async (req, res) => res.json({ data: await s.replaceGroupQuestions(req.auth, req.params.groupId, req.body, req.id) })),
    updateGroup: h(async (req, res) => res.json({ data: await s.updateGroup(req.auth, req.params.groupId, req.body, req.id) })),

    createQuestion: h(async (req, res) => res.status(201).json({ data: await s.createQuestion(req.auth, req.body, req.id) })),
    listQuestions: h(async (req, res) => { const { items, pagination } = await s.listQuestions(req.auth, req.query); res.json({ data: items, pagination }); }),
    getQuestion: h(async (req, res) => res.json({ data: await s.getQuestion(req.auth, req.params.questionId) })),
    updateQuestion: h(async (req, res) => res.json({ data: await s.updateQuestion(req.auth, req.params.questionId, req.body, req.id) })),
  };
}

module.exports = { createQuestionBankController };
