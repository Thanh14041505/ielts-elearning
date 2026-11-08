'use strict';
const { errors } = require('../utils/errors');
const { toPublicLesson, toPublicResource } = require('../utils/dto');
const { FILE_TYPES, RESOURCE_KIND } = require('../utils/fileTypes');

function createLessonService({ courseRepo, lessonRepo, fileRepo, auditRepo, access }) {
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
      let file = null;
      if (input.fileId !== undefined) {
        file = await fileRepo.findById(input.fileId);
        if (!file || file.status !== 'ready') {
          throw errors.validation([{ in: 'body', field: 'fileId', message: 'File does not exist.' }]);
        }
        // Chỉ được gắn tệp CỦA MÌNH (Admin gắn được mọi tệp). Nếu không, giáo viên có thể gắn tệp nộp bài của học viên
        // (hoặc tệp của giáo viên khác) vào bài học rồi tự làm lộ nó cho cả lớp.
        if (actor.role !== 'admin' && file.uploadedBy !== actor.userId) throw errors.forbidden('You can only attach files you uploaded.');
        if (file.purpose !== 'lesson_resource') {
          throw errors.validation([{ in: 'body', field: 'fileId', message: 'Only files uploaded with purpose "lesson_resource" can be attached to a lesson.' }]);
        }
        if (RESOURCE_KIND[input.type] !== FILE_TYPES[file.extension]?.kind) {
          throw errors.validation([{ in: 'body', field: 'type', message: `Resource type "${input.type}" does not match the file (${file.extension}).` }]);
        }
      }
      const resource = await lessonRepo.addResource({
        lessonId, resourceType: input.type, title: input.title, externalUrl: input.externalUrl, fileId: input.fileId,
        position: await lessonRepo.nextResourcePosition(lessonId),
      });
      // Tệp gắn vào bài học thì thành viên lớp được phép xem: nâng từ 'private' lên 'class'
      // (quyền thực tế vẫn do fileService kiểm tra theo khóa học/ghi danh/bài đã publish).
      if (file && file.accessLevel === 'private') await fileRepo.setAccessLevel(file.fileId, 'class');
      await audit(actor, 'lesson.add_resource', lessonId, { resourceId: resource.resourceId, type: input.type, fileId: input.fileId ?? null }, requestId);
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
