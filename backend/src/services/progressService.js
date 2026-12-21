'use strict';
const { studentUsername } = require('../utils/studentIdentity');
const { errors } = require('../utils/errors');
const { toLessonProgress, percent, iso } = require('../utils/dto');

const toSummary = (s) => ({
  enrollmentId: s.enrollmentId, classId: s.classId, className: s.className, courseId: s.courseId, courseTitle: s.courseTitle,
  totalLessons: s.totalLessons, completedLessons: s.completedLessons,
  percent: percent(s.completedLessons, s.totalLessons), lastActivityAt: iso(s.lastActivityAt),
});

function createProgressService({ courseRepo, lessonRepo, classRepo, enrollmentRepo, progressRepo, access, now = () => new Date() }) {
  return {
    /**
     * Học viên cập nhật tiến độ một bài học.
     * Tiến độ gắn với GHI DANH (lớp), nên phải xác định đúng ghi danh nào:
     *  - chỉ có 1 lớp của khóa học này: dùng luôn;
     *  - đăng ký nhiều lớp cùng khóa học: bắt buộc gửi classId để không ghi nhầm lớp.
     * Server tự đặt mốc thời gian; client không gửi startedAt/completedAt.
     */
    async updateLessonProgress(actor, lessonId, { status, lastPositionSeconds, classId }) {
      const lesson = await lessonRepo.findById(lessonId);
      const course = lesson ? await courseRepo.findById(lesson.courseId) : null;
      // Bài/khóa chưa publish: học viên nhận 404 như thể không tồn tại.
      if (!lesson || lesson.status !== 'published' || course.status !== 'published') throw errors.notFound('Lesson not found.');

      const enrollments = await enrollmentRepo.viewingEnrollmentsForCourse(actor.userId, lesson.courseId);
      if (enrollments.length === 0) throw errors.forbidden('You are not enrolled in a class of this course.');

      let enrollment;
      if (classId !== undefined) {
        enrollment = enrollments.find((e) => e.classId === classId);
        if (!enrollment) throw errors.forbidden('You are not enrolled in that class.');
      } else if (enrollments.length === 1) {
        [enrollment] = enrollments;
      } else {
        throw errors.validation([{ in: 'body', field: 'classId', message: 'classId is required because you are enrolled in several classes of this course.' }]);
      }

      const row = await progressRepo.upsert({
        enrollmentId: enrollment.enrollmentId, lessonId, status, lastPositionSeconds: lastPositionSeconds ?? null, now: now(),
      });
      return { lessonId, classId: enrollment.classId, ...toLessonProgress(row) };
    },

    // Tổng quan tiến độ của chính học viên ở mọi lớp đang học.
    async myProgress(actor) {
      return (await progressRepo.summariesForStudent(actor.userId)).map(toSummary);
    },

    // Chi tiết từng bài trong một lớp của chính học viên.
    async myClassProgress(actor, classId) {
      const cls = await classRepo.findById(classId);
      if (!cls) throw errors.notFound('Class not found.');
      const summary = (await progressRepo.summariesForStudent(actor.userId)).find((s) => s.classId === classId);
      if (!summary) throw errors.forbidden('You are not enrolled in this class.');
      const lessons = await progressRepo.lessonProgressForEnrollment(summary.enrollmentId, summary.courseId);
      return {
        ...toSummary(summary),
        lessons: lessons.map((l) => ({
          lessonId: l.lessonId, title: l.title, position: l.position, status: l.status,
          lastPositionSeconds: l.lastPositionSeconds, completedAt: iso(l.completedAt),
        })),
      };
    },

    // Tiến độ cả lớp: Admin/Manager/giáo viên của lớp (PROGRESS-03/04).
    async classProgress(actor, classId) {
      const cls = await classRepo.findById(classId);
      if (!cls) throw errors.notFound('Class not found.');
      await access.assertCanViewClassRoster(actor, cls);
      const rows = await progressRepo.summariesForClass(classId);
      const students = rows.map((s) => ({
        enrollmentId: s.enrollmentId, student: { id: s.studentId, fullName: s.studentName, username: studentUsername(s.studentId) },
        totalLessons: s.totalLessons, completedLessons: s.completedLessons,
        percent: percent(s.completedLessons, s.totalLessons), lastActivityAt: iso(s.lastActivityAt),
      }));
      const average = students.length ? Math.round((students.reduce((a, s) => a + s.percent, 0) / students.length) * 10) / 10 : 0;
      return { classId, studentCount: students.length, averagePercent: average, students };
    },
  };
}

module.exports = { createProgressService };
