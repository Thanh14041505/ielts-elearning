'use strict';
const { asyncHandler: h } = require('../utils/asyncHandler');

// Các controller của nhóm "học tập". Chỉ ánh xạ HTTP <-> service, không chứa logic nghiệp vụ.
// req.auth = { userId, role } do middleware authenticate gắn; req.id là request ID để ghi audit.

function createCourseController({ courseService }) {
  return {
    list: h(async (req, res) => { const { items, pagination } = await courseService.list(req.auth, req.query); res.json({ data: items, pagination }); }),
    get: h(async (req, res) => res.json({ data: await courseService.get(req.auth, req.params.courseId) })),
    create: h(async (req, res) => res.status(201).json({ data: await courseService.create(req.auth, req.body, req.id) })),
    update: h(async (req, res) => res.json({ data: await courseService.update(req.auth, req.params.courseId, req.body, req.id) })),
  };
}

function createClassController({ classService, enrollmentService, progressService }) {
  return {
    list: h(async (req, res) => { const { items, pagination } = await classService.list(req.auth, req.query); res.json({ data: items, pagination }); }),
    get: h(async (req, res) => res.json({ data: await classService.get(req.auth, req.params.classId) })),
    create: h(async (req, res) => res.status(201).json({ data: await classService.create(req.auth, req.body, req.id) })),
    update: h(async (req, res) => res.json({ data: await classService.update(req.auth, req.params.classId, req.body, req.id) })),
    assignTeacher: h(async (req, res) => res.status(201).json({ data: await classService.assignTeacher(req.auth, req.params.classId, req.body.teacherId, req.id) })),
    removeTeacher: h(async (req, res) => { await classService.removeTeacher(req.auth, req.params.classId, req.params.teacherId, req.id); res.status(204).end(); }),

    listEnrollments: h(async (req, res) => {
      const { items, pagination } = await enrollmentService.list(req.auth, req.params.classId, req.query);
      res.json({ data: items, pagination });
    }),
    enroll: h(async (req, res) => res.status(201).json({ data: await enrollmentService.enroll(req.auth, req.params.classId, req.body.studentId, req.id) })),
    setEnrollmentStatus: h(async (req, res) => res.json({
      data: await enrollmentService.setStatus(req.auth, req.params.classId, req.params.enrollmentId, req.body.status, req.id),
    })),

    progress: h(async (req, res) => res.json({ data: await progressService.classProgress(req.auth, req.params.classId) })),
  };
}

function createLessonController({ lessonService, progressService }) {
  return {
    listByCourse: h(async (req, res) => res.json({ data: await lessonService.listByCourse(req.auth, req.params.courseId) })),
    create: h(async (req, res) => res.status(201).json({ data: await lessonService.create(req.auth, req.params.courseId, req.body, req.id) })),
    get: h(async (req, res) => res.json({ data: await lessonService.get(req.auth, req.params.lessonId) })),
    update: h(async (req, res) => res.json({ data: await lessonService.update(req.auth, req.params.lessonId, req.body, req.id) })),
    addResource: h(async (req, res) => res.status(201).json({ data: await lessonService.addResource(req.auth, req.params.lessonId, req.body, req.id) })),
    deleteResource: h(async (req, res) => { await lessonService.deleteResource(req.auth, req.params.lessonId, req.params.resourceId, req.id); res.status(204).end(); }),
    updateProgress: h(async (req, res) => res.json({ data: await progressService.updateLessonProgress(req.auth, req.params.lessonId, req.body) })),
  };
}

function createMeController({ progressService }) {
  return {
    progress: h(async (req, res) => res.json({ data: await progressService.myProgress(req.auth) })),
    classProgress: h(async (req, res) => res.json({ data: await progressService.myClassProgress(req.auth, req.params.classId) })),
  };
}

module.exports = { createCourseController, createClassController, createLessonController, createMeController };
