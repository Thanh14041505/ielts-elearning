'use strict';
/**
 * DTO công khai cho các thực thể học tập. Mỗi hàm là "cửa ra" duy nhất của thực thể đó:
 * chỉ field được liệt kê ở đây mới ra khỏi API (không rò cột nội bộ như created_by, password...).
 */
const { studentUsername, isInternalEmail } = require('./studentIdentity');
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

const toPublicCourse = (c) => ({
  id: c.courseId, code: c.code, title: c.title, description: c.description ?? null,
  levelLabel: c.levelLabel ?? null, status: c.status, publishedAt: iso(c.publishedAt),
  createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt),
});

// canSeeCounts=false (học viên) thì ẩn số lượng học viên của lớp.
const toPublicClass = (c, { canSeeCounts = true, teachers } = {}) => ({
  id: c.classId, courseId: c.courseId, courseTitle: c.courseTitle, code: c.code, name: c.name,
  description: c.description ?? null, scheduleText: c.scheduleText ?? null,
  startDate: c.startDate ?? null, endDate: c.endDate ?? null, capacity: c.capacity ?? null,
  status: c.status,
  ...(canSeeCounts ? { activeStudentCount: c.activeStudentCount } : {}),
  ...(teachers ? { teachers: teachers.map((t) => ({ id: t.userId, fullName: t.fullName })) } : {}),
  createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt),
});

// Tài nguyên là link (externalUrl) HOẶC tệp (file). Muốn tải/phát tệp: POST /files/:id/access-url (hoặc GET /files/:id/download).
const toPublicResource = (r) => ({
  id: r.resourceId, lessonId: r.lessonId, type: r.resourceType, title: r.title,
  externalUrl: r.externalUrl ?? null, fileId: r.fileId ?? null, file: r.file ?? null, position: r.position,
});

// withContent=false cho danh sách (nhẹ, không kèm nội dung đầy đủ).
const toPublicLesson = (l, { withContent = false, resources } = {}) => ({
  id: l.lessonId, courseId: l.courseId, title: l.title, description: l.description ?? null,
  position: l.position, estimatedMinutes: l.estimatedMinutes ?? null, status: l.status,
  ...(withContent ? { content: l.content ?? null } : {}),
  ...(resources ? { resources: resources.map(toPublicResource) } : {}),
  createdAt: iso(l.createdAt), updatedAt: iso(l.updatedAt),
});

const toPublicEnrollment = (e) => ({
  id: e.enrollmentId, classId: e.classId, status: e.status, enrolledAt: iso(e.enrolledAt), completedAt: iso(e.completedAt),
  student: { id: e.studentId, fullName: e.studentName, email: e.studentEmail, username: studentUsername(e.studentId), hasContactEmail: !isInternalEmail(e.studentEmail) },
});

const percent = (done, total) => (total > 0 ? Math.round((done / total) * 1000) / 10 : 0);

const toLessonProgress = (p) => ({
  status: p?.status ?? 'not_started', lastPositionSeconds: p?.lastPositionSeconds ?? 0,
  startedAt: iso(p?.startedAt), completedAt: iso(p?.completedAt),
});

module.exports = {
  toPublicCourse, toPublicClass, toPublicResource, toPublicLesson, toPublicEnrollment, toLessonProgress, percent, iso,
};
