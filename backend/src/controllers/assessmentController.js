'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

function createAssessmentController({ assessmentService: s }) {
  return {
    list: h(async (req, res) => { const { items, pagination } = await s.list(req.auth, req.query); res.json({ data: items, pagination }); }),
    get: h(async (req, res) => res.json({ data: await s.get(req.auth, req.params.assessmentId) })),
    create: h(async (req, res) => res.status(201).json({ data: await s.create(req.auth, req.body, req.id) })),
    update: h(async (req, res) => res.json({ data: await s.update(req.auth, req.params.assessmentId, req.body, req.id) })),
    replaceStructure: h(async (req, res) => res.json({ data: await s.replaceStructure(req.auth, req.params.assessmentId, req.body, req.id) })),

    addSection: h(async (req, res) => res.status(201).json({ data: await s.addSection(req.auth, req.params.assessmentId, req.body, req.id) })),
    updateSection: h(async (req, res) => res.json({ data: await s.updateSection(req.auth, req.params.assessmentId, req.params.sectionId, req.body, req.id) })),
    deleteSection: h(async (req, res) => { await s.deleteSection(req.auth, req.params.assessmentId, req.params.sectionId, req.id); res.status(204).end(); }),

    reorderSections: h(async (req, res) => res.json({ data: await s.reorderSections(req.auth, req.params.assessmentId, req.body, req.id) })),
    reorderQuestions: h(async (req, res) => res.json({ data: await s.reorderQuestions(req.auth, req.params.assessmentId, req.params.sectionId, req.body, req.id) })),
    addQuestions: h(async (req, res) => res.status(201).json({ data: await s.addQuestions(req.auth, req.params.assessmentId, req.params.sectionId, req.body, req.id) })),
    removeQuestion: h(async (req, res) => res.json({ data: await s.removeQuestion(req.auth, req.params.assessmentId, req.params.assessmentQuestionId, req.id) })),
    generate: h(async (req, res) => res.status(201).json({ data: await s.generate(req.auth, req.params.assessmentId, req.body, req.id) })),

    examTickets: h(async (req, res) => {
      const { pagination, ...data } = await s.examTickets(req.auth, req.params.assessmentId, req.query);
      res.set('Cache-Control', 'private, no-store').json({ data, pagination });
    }),
    publish: h(async (req, res) => res.json({ data: await s.publish(req.auth, req.params.assessmentId, req.id) })),
    duplicate: h(async (req, res) => res.status(201).json({ data: await s.duplicate(req.auth, req.params.assessmentId, req.id) })),
  };
}

module.exports = { createAssessmentController };
