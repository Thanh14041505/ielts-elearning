'use strict';
const { errors } = require('../utils/errors');
const { toPublicClass } = require('../utils/dto');
const { buildPagination } = require('../utils/pagination');

function createClassService({ classRepo, courseRepo, userRepo, auditRepo, access }) {
  const audit = (actor, action, entityId, details, requestId) =>
    auditRepo.record({ actorId: actor.userId, action, entityType: 'class', entityId, details, requestId });

  // Học viên không được thấy sĩ số lớp.
  const view = (actor, cls, extra) => toPublicClass(cls, { canSeeCounts: actor.role !== 'student', ...extra });

  async function loadClass(classId) {
    const cls = await classRepo.findById(classId);
    if (!cls) throw errors.notFound('Class not found.');
    return cls;
  }

  return {
    async list(actor, query) {
      const { rows, total } = await classRepo.list({ ...query, scope: access.scopeFor(actor) });
      return { items: rows.map((c) => view(actor, c)), pagination: buildPagination(query, total) };
    },

    async get(actor, classId) {
      const cls = await loadClass(classId);
      await access.assertCanViewClass(actor, cls);
      return view(actor, cls, { teachers: await classRepo.listTeachers(classId) });
    },

    async create(actor, input, requestId) {
      const course = await courseRepo.findById(input.courseId);
      if (!course) throw errors.validation([{ in: 'body', field: 'courseId', message: 'Course does not exist.' }]);
      if (course.status === 'archived') throw errors.conflict('Cannot create a class for an archived course.');
      const cls = await classRepo.create({ ...input, createdBy: actor.userId });
      await audit(actor, 'class.create', cls.classId, { code: cls.code, courseId: cls.courseId }, requestId);
      return view(actor, cls);
    },

    async update(actor, classId, input, requestId) {
      const existing = await loadClass(classId);
      // Kiểm tra khoảng ngày trên giá trị SAU khi gộp với dữ liệu cũ (PATCH có thể chỉ gửi một phía).
      const start = 'startDate' in input ? input.startDate : existing.startDate;
      const end = 'endDate' in input ? input.endDate : existing.endDate;
      if (start && end && end < start) {
        throw errors.validation([{ in: 'body', field: 'endDate', message: 'endDate must not be before startDate.' }]);
      }
      // Không hạ sĩ số xuống dưới số học viên đang học (sẽ làm dữ liệu mâu thuẫn).
      if (input.capacity != null && input.capacity < existing.activeStudentCount) {
        throw errors.conflict(`Capacity cannot be lower than the current number of active students (${existing.activeStudentCount}).`, 'CLASS_CAPACITY_TOO_LOW');
      }
      const updated = await classRepo.update(classId, input);
      await audit(actor, 'class.update', classId, { fields: Object.keys(input) }, requestId);
      return view(actor, updated, { teachers: await classRepo.listTeachers(classId) });
    },

    async assignTeacher(actor, classId, teacherId, requestId) {
      const cls = await loadClass(classId);
      if (cls.status === 'archived') throw errors.conflict('Cannot assign teachers to an archived class.');
      const teacher = await userRepo.findById(teacherId);
      // Chỉ tài khoản vai trò teacher và đang hoạt động mới được phân công (DB không tự kiểm tra điều này).
      if (!teacher || teacher.roleCode !== 'teacher' || teacher.status !== 'active') {
        throw errors.validation([{ in: 'body', field: 'teacherId', message: 'User must be an active teacher account.' }]);
      }
      await classRepo.addTeacher(classId, teacherId, actor.userId);
      await audit(actor, 'class.assign_teacher', classId, { teacherId }, requestId);
      return { teachers: (await classRepo.listTeachers(classId)).map((t) => ({ id: t.userId, fullName: t.fullName })) };
    },

    async removeTeacher(actor, classId, teacherId, requestId) {
      await loadClass(classId);
      if (!(await classRepo.removeTeacher(classId, teacherId))) throw errors.notFound('Teacher is not assigned to this class.');
      await audit(actor, 'class.remove_teacher', classId, { teacherId }, requestId);
    },
  };
}

module.exports = { createClassService };
