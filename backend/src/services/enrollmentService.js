'use strict';
const { errors } = require('../utils/errors');
const { toPublicEnrollment } = require('../utils/dto');
const { buildPagination } = require('../utils/pagination');

function createEnrollmentService({ classRepo, enrollmentRepo, userRepo, auditRepo, access, now = () => new Date() }) {
  async function loadClass(classId) {
    const cls = await classRepo.findById(classId);
    if (!cls) throw errors.notFound('Class not found.');
    return cls;
  }

  return {
    // Danh sách học viên của lớp: Admin/Manager/giáo viên của lớp. Học viên KHÔNG xem được (bảo vệ thông tin cá nhân).
    async list(actor, classId, query) {
      const cls = await loadClass(classId);
      await access.assertCanViewClassRoster(actor, cls);
      const { rows, total } = await enrollmentRepo.listByClass({ classId, ...query });
      return { items: rows.map(toPublicEnrollment), pagination: buildPagination(query, total) };
    },

    async enroll(actor, classId, studentId, requestId) {
      const cls = await loadClass(classId);
      if (cls.status === 'completed' || cls.status === 'archived') {
        throw errors.conflict('Cannot enroll students into a completed or archived class.');
      }
      const student = await userRepo.findById(studentId);
      if (!student || student.roleCode !== 'student' || student.status !== 'active') {
        throw errors.validation([{ in: 'body', field: 'studentId', message: 'User must be an active student account.' }]);
      }
      // Kiểm tra sĩ số nằm trong transaction ở repository (khóa dòng lớp) để chống ghi danh vượt chỗ khi đồng thời.
      const result = await enrollmentRepo.enroll({ classId, studentId, enrolledBy: actor.userId, now: now() });
      if (result === 'already_enrolled') throw errors.conflict('Student is already enrolled in this class.', 'ALREADY_ENROLLED');
      if (result === 'full') throw errors.conflict('Class has reached its capacity.', 'CLASS_FULL');

      await auditRepo.record({ actorId: actor.userId, action: 'enrollment.create', entityType: 'class', entityId: classId, details: { studentId, result }, requestId });
      return toPublicEnrollment(await enrollmentRepo.findByClassAndStudent(classId, studentId));
    },

    // Chỉ cho rút (withdrawn) hoặc hoàn thành (completed). Muốn ghi danh lại: gọi lại POST (kích hoạt lại, có kiểm tra sĩ số).
    async setStatus(actor, classId, enrollmentId, status, requestId) {
      await loadClass(classId);
      const enrollment = await enrollmentRepo.findById(enrollmentId);
      if (!enrollment || enrollment.classId !== classId) throw errors.notFound('Enrollment not found.');
      const updated = await enrollmentRepo.updateStatus(enrollmentId, status, status === 'completed' ? now() : null);
      await auditRepo.record({
        actorId: actor.userId, action: 'enrollment.set_status', entityType: 'class', entityId: classId,
        details: { enrollmentId, from: enrollment.status, to: status }, requestId,
      });
      return toPublicEnrollment(updated);
    },
  };
}

module.exports = { createEnrollmentService };
