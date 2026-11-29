'use strict';
const { errors } = require('../utils/errors');

/**
 * TẬP TRUNG toàn bộ quy tắc "ai được làm gì với tài nguyên nào" ở một chỗ.
 * Mọi service học tập gọi các hàm assert* này thay vì tự viết điều kiện, để:
 *  - không bỏ sót kiểm tra ở một endpoint nào đó;
 *  - quy tắc có thể đọc và test như một bảng quyền duy nhất.
 *
 * Tóm tắt (khớp PRD v1.1 mục 3):
 *  - Admin: toàn quyền.
 *  - Manager: chỉ XEM mọi lớp/khóa học/tiến độ, không sửa nội dung.
 *  - Teacher: chỉ lớp/khóa học thuộc lớp mình được phân công (và lớp chưa archived).
 *  - Student: chỉ lớp mình đang ghi danh (active/completed), khóa học đã publish, bài học đã publish.
 */
function createAccessPolicy({ classRepo, enrollmentRepo }) {
  const seesAll = (actor) => actor.role === 'admin' || actor.role === 'manager';

  return {
    seesAll,

    // Phạm vi truy vấn danh sách, được truyền xuống repository để lọc ngay trong SQL.
    scopeFor(actor) {
      if (seesAll(actor)) return { type: 'all' };
      if (actor.role === 'teacher') return { type: 'teacher', userId: actor.userId };
      return { type: 'student', userId: actor.userId };
    },

    // Xem lớp: Admin/Manager mọi lớp; Teacher lớp được phân công; Student lớp đang ghi danh.
    async assertCanViewClass(actor, cls) {
      if (seesAll(actor)) return;
      if (cls.status === 'archived') throw errors.forbidden();
      if (actor.role === 'teacher' && (await classRepo.isTeacherOfClass(actor.userId, cls.classId))) return;
      if (actor.role === 'student' && cls.courseStatus === 'published'
        && (await enrollmentRepo.hasViewingEnrollment(cls.classId, actor.userId))) return;
      throw errors.forbidden();
    },

    // Xem dữ liệu HỌC VIÊN của lớp (danh sách ghi danh, tiến độ cả lớp): chỉ staff, không phải học viên.
    async assertCanViewClassRoster(actor, cls) {
      if (actor.role === 'student') throw errors.forbidden();
      await this.assertCanViewClass(actor, cls);
    },

    // Xem khóa học: Student cần khóa học đã publish và có ghi danh; Teacher cần được phân công một lớp của khóa học.
    async assertCanViewCourse(actor, course) {
      if (seesAll(actor)) return;
      if (course.status === 'archived') throw errors.forbidden();
      if (actor.role === 'teacher' && (await classRepo.teachesCourse(actor.userId, course.courseId))) return;
      if (actor.role === 'student' && course.status === 'published'
        && (await enrollmentRepo.viewingEnrollmentsForCourse(actor.userId, course.courseId)).length > 0) return;
      throw errors.forbidden();
    },

    // Sửa bài học/tài nguyên của khóa học: Admin hoặc giáo viên dạy một lớp của khóa học đó. Manager KHÔNG được.
    async assertCanManageCourseContent(actor, courseId) {
      if (actor.role === 'admin') return;
      if (actor.role === 'teacher' && (await classRepo.teachesCourse(actor.userId, courseId))) return;
      throw errors.forbidden();
    },
  };
}

module.exports = { createAccessPolicy };
