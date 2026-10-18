'use strict';
const { errors } = require('../utils/errors');
const { toPublicLesson, toPublicResource } = require('../utils/dto');

function createLessonService({ courseRepo, lessonRepo, auditRepo, access }) {
  const isStudent = (actor) => actor.role === 'student';

  async function loadCourse(courseId) {
    const course = await courseRepo.findById(courseId);
    if (!course) throw errors.notFound('Course not found.');
    return course;
  }
  async function loadLesson(lessonId) {
    const lesson = await lessonRepo.findById(lessonId);
    if (!lesson) throw errors.notFound('Lesson not found.');
    return lesson;
  }
  const audit = (actor, action, lessonId, details, requestId) =>
    auditRepo.record({ actorId: actor.userId, action, entityType: 'lesson', entityId: lessonId, details, requestId });

  return {
    // Danh sách bài học của khóa học. Học viên chỉ thấy bài đã publish; staff thấy cả bài nháp.
    // Không phân trang vì một khóa học có số bài giới hạn (khác các danh sách lớn khác).
    async listByCourse(actor, courseId) {
      const course = await loadCourse(courseId);
      await access.assertCanViewCourse(actor, course);
      const lessons = await lessonRepo.listByCourse(courseId, { onlyPublished: isStudent(actor) });
      return lessons.map((l) => toPublicLesson(l));
    },

    async get(actor, lessonId) {
      const lesson = await loadLesson(lessonId);
      const course = await loadCourse(lesson.courseId);
      await access.assertCanViewCourse(actor, course);
      // Bài nháp/lưu trữ: học viên nhận 404 (không tiết lộ là có tồn tại).
      if (isStudent(actor) && lesson.status !== 'published') throw errors.notFound('Lesson not found.');
      return toPublicLesson(lesson, { withContent: true, resources: await lessonRepo.listResources(lessonId) });
    },

    async create(actor, courseId, input, requestId) {
      const course = await loadCourse(courseId);
      await access.assertCanManageCourseContent(actor, courseId);
      if (course.status === 'archived') throw errors.conflict('Cannot add lessons to an archived course.');
      const position = input.position ?? (await lessonRepo.nextPosition(courseId));
      const lesson = await lessonRepo.create({ ...input, courseId, position, createdBy: actor.userId });
      await audit(actor, 'lesson.create', lesson.lessonId, { courseId }, requestId);
      return toPublicLesson(lesson, { withContent: true, resources: [] });
    },

    async update(actor, lessonId, input, requestId) {
      const lesson = await loadLesson(lessonId);
      await access.assertCanManageCourseContent(actor, lesson.courseId);
      const updated = await lessonRepo.update(lessonId, input);
      await audit(actor, 'lesson.update', lessonId, { fields: Object.keys(input) }, requestId);
      return toPublicLesson(updated, { withContent: true, resources: await lessonRepo.listResources(lessonId) });
    },

    async addResource(actor, lessonId, input, requestId) {
      const lesson = await loadLesson(lessonId);
      await access.assertCanManageCourseContent(actor, lesson.courseId);
      const resource = await lessonRepo.addResource({
        lessonId, resourceType: input.type, title: input.title, externalUrl: input.externalUrl,
        position: await lessonRepo.nextResourcePosition(lessonId),
      });
      await audit(actor, 'lesson.add_resource', lessonId, { resourceId: resource.resourceId, type: input.type }, requestId);
      return toPublicResource(resource);
    },

    async deleteResource(actor, lessonId, resourceId, requestId) {
      const lesson = await loadLesson(lessonId);
      await access.assertCanManageCourseContent(actor, lesson.courseId);
      if (!(await lessonRepo.deleteResource(lessonId, resourceId))) throw errors.notFound('Resource not found.');
      await audit(actor, 'lesson.delete_resource', lessonId, { resourceId }, requestId);
    },
  };
}

module.exports = { createLessonService };
