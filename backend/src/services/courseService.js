'use strict';
const { errors } = require('../utils/errors');
const { toPublicCourse } = require('../utils/dto');
const { buildPagination } = require('../utils/pagination');

function createCourseService({ courseRepo, auditRepo, access, now = () => new Date() }) {
  return {
    async list(actor, query) {
      const { rows, total } = await courseRepo.list({ ...query, scope: access.scopeFor(actor) });
      return { items: rows.map(toPublicCourse), pagination: buildPagination(query, total) };
    },

    async get(actor, courseId) {
      const course = await courseRepo.findById(courseId);
      if (!course) throw errors.notFound('Course not found.');
      await access.assertCanViewCourse(actor, course);
      return toPublicCourse(course);
    },

    // Route đã giới hạn cho Admin; service vẫn là nơi ghi audit.
    async create(actor, input, requestId) {
      const course = await courseRepo.create({
        ...input, createdBy: actor.userId, publishedAt: input.status === 'published' ? now() : null,
      });
      await auditRepo.record({ actorId: actor.userId, action: 'course.create', entityType: 'course', entityId: course.courseId, details: { code: course.code }, requestId });
      return toPublicCourse(course);
    },

    async update(actor, courseId, input, requestId) {
      const existing = await courseRepo.findById(courseId);
      if (!existing) throw errors.notFound('Course not found.');
      const fields = { ...input };
      // Ghi nhận thời điểm publish lần đầu; publish lại sau khi ẩn không đổi mốc ban đầu.
      if (input.status === 'published' && !existing.publishedAt) fields.publishedAt = now();
      const updated = await courseRepo.update(courseId, fields);
      await auditRepo.record({
        actorId: actor.userId, action: 'course.update', entityType: 'course', entityId: courseId,
        details: { fields: Object.keys(input), ...(input.status ? { status: { from: existing.status, to: input.status } } : {}) }, requestId,
      });
      return toPublicCourse(updated);
    },
  };
}

module.exports = { createCourseService };
