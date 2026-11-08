'use strict';
/**
 * Repository giả lập trong bộ nhớ, cùng "giao diện" với repository MySQL thật.
 * Dùng cho unit/API test chạy nhanh không cần MySQL. Ràng buộc ở tầng DB (FK, unique, CHECK)
 * cần được kiểm tra riêng bằng integration test trên MySQL thật (xem README, mục kiểm thử).
 */
const { errors } = require('../../src/utils/errors');

function createMemoryRepos() {
  const state = {
    users: [], tokens: [], loginEvents: [], audits: [],
    courses: [], classes: [], classTeachers: [], enrollments: [], lessons: [], resources: [], progress: [], files: [],
    seq: { user: 0, token: 0, course: 0, class: 0, enrollment: 0, lesson: 0, resource: 0, file: 0 },
  };

  const userRepo = {
    async findByEmail(email) { return clone(state.users.find((u) => u.email === email)); },
    async findById(id) { return clone(state.users.find((u) => u.userId === id)); },
    async createWithRole({ email, passwordHash, fullName, phone, roleCode }) {
      if (state.users.some((u) => u.email === email)) throw errors.conflict('Email is already registered.');
      const user = {
        userId: ++state.seq.user, roleCode, email, passwordHash, fullName, phone: phone ?? null,
        status: 'active', lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(),
      };
      state.users.push(user);
      return clone(user);
    },
    async list({ page, pageSize, roleCode, status, q }) {
      let rows = state.users.filter((u) => (!roleCode || u.roleCode === roleCode) && (!status || u.status === status)
        && (!q || u.email.includes(q) || u.fullName.includes(q)));
      const total = rows.length;
      rows = rows.slice((page - 1) * pageSize, page * pageSize);
      return { rows: rows.map(clone), total };
    },
    async update(id, fields) {
      const u = state.users.find((x) => x.userId === id);
      if (fields.email && state.users.some((x) => x.email === fields.email && x.userId !== id)) throw errors.conflict('Email is already registered.');
      Object.assign(u, fields.roleCode ? { ...fields, roleCode: fields.roleCode } : fields);
      return clone(u);
    },
    async touchLastLogin(id, at) { state.users.find((u) => u.userId === id).lastLoginAt = at; },
  };

  const refreshTokenRepo = {
    async create(t) { const id = ++state.seq.token; state.tokens.push({ tokenId: id, revokedAt: null, replacedBy: null, ...t }); return id; },
    async findByHash(h) { const t = state.tokens.find((x) => x.tokenHash === h); return t ? { ...t } : null; },
    async rotate({ oldTokenId, revokedAt, next }) {
      const old = state.tokens.find((x) => x.tokenId === oldTokenId);
      if (old.revokedAt) return null; // mô phỏng điều kiện "revoked_at IS NULL"
      old.revokedAt = revokedAt;
      const id = ++state.seq.token;
      state.tokens.push({ tokenId: id, revokedAt: null, replacedBy: null, ...next });
      old.replacedBy = id;
      return id;
    },
    async revokeByHash(h, at) { const t = state.tokens.find((x) => x.tokenHash === h && !x.revokedAt); if (t) t.revokedAt = at; },
    async revokeAllForUser(uid, at) { state.tokens.filter((x) => x.userId === uid && !x.revokedAt).forEach((x) => { x.revokedAt = at; }); },
  };

  const loginEventRepo = { async record(e) { state.loginEvents.push(e); } };
  const auditRepo = { async record(a) { state.audits.push(a); } };


  // ---------------------------------------------------------------------------------------------
  // Các repository học tập (M3). Mô phỏng ngữ nghĩa SQL thật, đặc biệt là phạm vi nhìn thấy (scope).
  // Phần SQL thật được kiểm chứng riêng bằng integration test.
  // ---------------------------------------------------------------------------------------------
  const VIEWING = ['active', 'completed'];
  const find = (arr, pred) => arr.find(pred);

  const courseRepo = {
    async create({ code, title, description, levelFLabel, levelLabel, status, publishedAt, createdBy }) {
      if (state.courses.some((c) => c.code === code)) throw errors.conflict('Course code already exists.');
      const c = { courseId: ++state.seq.course, code, title, description: description ?? null, levelLabel: levelLabel ?? null, status, publishedAt: publishedAt ?? null, createdBy, createdAt: new Date(), updatedAt: new Date() };
      state.courses.push(c); return { ...c };
    },
    async findById(id) { return clone(find(state.courses, (c) => c.courseId === id)); },
    async list({ scope, page, pageSize, status, q }) {
      let rows = state.courses.filter((c) => {
        if (scope.type === 'teacher') {
          if (c.status === 'archived') return false;
          return state.classes.some((cl) => cl.courseId === c.courseId && cl.status !== 'archived' && state.classTeachers.some((t) => t.classId === cl.classId && t.userId === scope.userId));
        }
        if (scope.type === 'student') {
          if (c.status !== 'published') return false;
          return state.classes.some((cl) => cl.courseId === c.courseId && cl.status !== 'archived' && state.enrollments.some((e) => e.classId === cl.classId && e.studentId === scope.userId && VIEWING.includes(e.status)));
        }
        return true;
      }).filter((c) => (!status || c.status === status) && (!q || c.title.includes(q) || c.code.includes(q)));
      rows = rows.sort((a, b) => b.courseId - a.courseId);
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize).map(clone), total: rows.length };
    },
    async update(id, fields) { Object.assign(find(state.courses, (c) => c.courseId === id), fields); return clone(find(state.courses, (c) => c.courseId === id)); },
  };

  const decorateClass = (cl) => {
    const course = find(state.courses, (c) => c.courseId === cl.courseId);
    return { ...cl, courseTitle: course.title, courseStatus: course.status,
      activeStudentCount: state.enrollments.filter((e) => e.classId === cl.classId && e.status === 'active').length };
  };
  const classRepo = {
    async create(c) {
      if (state.classes.some((x) => x.code === c.code)) throw errors.conflict('Class code already exists.');
      const cl = { classId: ++state.seq.class, courseId: c.courseId, code: c.code, name: c.name, description: c.description ?? null, scheduleText: c.scheduleText ?? null,
        startDate: c.startDate ?? null, endDate: c.endDate ?? null, capacity: c.capacity ?? null, status: c.status, createdAt: new Date(), updatedAt: new Date() };
      state.classes.push(cl); return decorateClass(cl);
    },
    async findById(id) { const cl = find(state.classes, (x) => x.classId === id); return cl ? decorateClass(cl) : null; },
    async list({ scope, page, pageSize, status, courseId, q }) {
      let rows = state.classes.map(decorateClass).filter((cl) => {
        if (scope.type === 'teacher') return cl.status !== 'archived' && state.classTeachers.some((t) => t.classId === cl.classId && t.userId === scope.userId);
        if (scope.type === 'student') return cl.status !== 'archived' && cl.courseStatus === 'published' && state.enrollments.some((e) => e.classId === cl.classId && e.studentId === scope.userId && VIEWING.includes(e.status));
        return true;
      }).filter((cl) => (!status || cl.status === status) && (!courseId || cl.courseId === courseId) && (!q || cl.name.includes(q) || cl.code.includes(q)));
      rows = rows.sort((a, b) => b.classId - a.classId);
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
    },
    async update(id, fields) { Object.assign(find(state.classes, (x) => x.classId === id), fields); return this.findById(id); },
    async addTeacher(classId, userId, assignedBy) {
      if (state.classTeachers.some((t) => t.classId === classId && t.userId === userId)) throw errors.conflict('Teacher is already assigned to this class.');
      state.classTeachers.push({ classId, userId, assignedBy });
    },
    async removeTeacher(classId, userId) {
      const i = state.classTeachers.findIndex((t) => t.classId === classId && t.userId === userId);
      if (i < 0) return false; state.classTeachers.splice(i, 1); return true;
    },
    async listTeachers(classId) {
      return state.classTeachers.filter((t) => t.classId === classId).map((t) => ({ userId: t.userId, fullName: find(state.users, (u) => u.userId === t.userId).fullName }));
    },
    async isTeacherOfClass(userId, classId) { return state.classTeachers.some((t) => t.classId === classId && t.userId === userId); },
    async teachesCourse(userId, courseId) {
      return state.classes.some((cl) => cl.courseId === courseId && cl.status !== 'archived' && state.classTeachers.some((t) => t.classId === cl.classId && t.userId === userId));
    },
  };

  const decorateEnrollment = (e) => {
    const u = find(state.users, (x) => x.userId === e.studentId);
    return { ...e, studentName: u.fullName, studentEmail: u.email };
  };
  const enrollmentRepo = {
    async enroll({ classId, studentId, enrolledBy, now }) {
      const cls = find(state.classes, (c) => c.classId === classId);
      const existing = find(state.enrollments, (e) => e.classId === classId && e.studentId === studentId);
      if (existing && existing.status !== 'withdrawn') return 'already_enrolled';
      const active = state.enrollments.filter((e) => e.classId === classId && e.status === 'active').length;
      if (cls.capacity !== null && active >= cls.capacity) return 'full';
      if (existing) { Object.assign(existing, { status: 'active', enrolledBy, enrolledAt: now, completedAt: null }); return 'reactivated'; }
      state.enrollments.push({ enrollmentId: ++state.seq.enrollment, classId, studentId, enrolledBy, status: 'active', enrolledAt: now, completedAt: null });
      return 'created';
    },
    async findById(id) { const e = find(state.enrollments, (x) => x.enrollmentId === id); return e ? decorateEnrollment(e) : null; },
    async findByClassAndStudent(classId, studentId) { const e = find(state.enrollments, (x) => x.classId === classId && x.studentId === studentId); return e ? decorateEnrollment(e) : null; },
    async listByClass({ classId, status, page, pageSize }) {
      const rows = state.enrollments.filter((e) => e.classId === classId && (!status || e.status === status)).map(decorateEnrollment);
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
    },
    async updateStatus(id, status, completedAt) { const e = find(state.enrollments, (x) => x.enrollmentId === id); Object.assign(e, { status, completedAt: completedAt ?? null }); return decorateEnrollment(e); },
    async hasViewingEnrollment(classId, studentId) { return state.enrollments.some((e) => e.classId === classId && e.studentId === studentId && VIEWING.includes(e.status)); },
    async viewingEnrollmentsForCourse(studentId, courseId) {
      return state.enrollments.filter((e) => e.studentId === studentId && VIEWING.includes(e.status)
        && state.classes.some((c) => c.classId === e.classId && c.courseId === courseId && c.status !== 'archived'))
        .map((e) => ({ enrollmentId: e.enrollmentId, classId: e.classId }));
    },
  };

  const withFile = (r) => {
    const f = r.fileId ? state.files.find((x) => x.fileId === r.fileId) : null;
    return { ...r, file: f ? { id: f.fileId, originalName: f.originalName, mimeType: f.mimeType, sizeBytes: f.sizeBytes } : null };
  };
  const fileRepo = {
    async create(f) {
      const row = { fileId: ++state.seq.file, storageDriver: 'local', status: 'ready', createdAt: new Date(), ...f };
      state.files.push(row); return { ...row };
    },
    async findById(id) { return clone(state.files.find((f) => f.fileId === id)); },
    async list({ uploaderId, purpose, page, pageSize }) {
      const rows = state.files.filter((f) => f.status === 'ready' && (uploaderId === null || f.uploadedBy === uploaderId) && (!purpose || f.purpose === purpose)).sort((a, b) => b.fileId - a.fileId);
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize).map(clone), total: rows.length };
    },
    async setAccessLevel(id, level) { state.files.find((f) => f.fileId === id).accessLevel = level; },
    async markDeleted(id) { state.files.find((f) => f.fileId === id).status = 'deleted'; },
    async referenceCount(id) { return state.resources.filter((r) => r.fileId === id).length; },
    async lessonContexts(id) {
      return state.resources.filter((r) => r.fileId === id).map((r) => {
        const l = state.lessons.find((x) => x.lessonId === r.lessonId);
        return { lessonId: l.lessonId, courseId: l.courseId, lessonStatus: l.status };
      });
    },
  };

  const lessonRepo = {
    async nextPosition(courseId) { return Math.max(0, ...state.lessons.filter((l) => l.courseId === courseId).map((l) => l.position)) + 1; },
    async create(l) {
      const row = { lessonId: ++state.seq.lesson, courseId: l.courseId, title: l.title, description: l.description ?? null, content: l.content ?? null, position: l.position,
        estimatedMinutes: l.estimatedMinutes ?? null, status: l.status, createdAt: new Date(), updatedAt: new Date() };
      state.lessons.push(row); return { ...row };
    },
    async findById(id) { return clone(find(state.lessons, (l) => l.lessonId === id)); },
    async listByCourse(courseId, { onlyPublished }) {
      return state.lessons.filter((l) => l.courseId === courseId && (onlyPublished ? l.status === 'published' : l.status !== 'archived'))
        .sort((a, b) => a.position - b.position || a.lessonId - b.lessonId).map(clone);
    },
    async update(id, fields) { Object.assign(find(state.lessons, (l) => l.lessonId === id), fields); return clone(find(state.lessons, (l) => l.lessonId === id)); },
    async addResource({ lessonId, resourceType, title, externalUrl, fileId, position }) {
      const r = { resourceId: ++state.seq.resource, lessonId, resourceType, title, externalUrl: externalUrl ?? null, fileId: fileId ?? null, position };
      state.resources.push(r); return withFile(r);
    },
    async listResources(lessonId) { return state.resources.filter((r) => r.lessonId === lessonId).map(withFile); },
    async nextResourcePosition(lessonId) { return state.resources.filter((r) => r.lessonId === lessonId).length + 1; },
    async deleteResource(lessonId, resourceId) {
      const i = state.resources.findIndex((r) => r.lessonId === lessonId && r.resourceId === resourceId);
      if (i < 0) return false; state.resources.splice(i, 1); return true;
    },
  };

  const summaryOf = (e) => {
    const cls = find(state.classes, (c) => c.classId === e.classId);
    const course = find(state.courses, (c) => c.courseId === cls.courseId);
    const published = state.lessons.filter((l) => l.courseId === course.courseId && l.status === 'published');
    const mine = state.progress.filter((p) => p.enrollmentId === e.enrollmentId);
    return {
      enrollmentId: e.enrollmentId, studentId: e.studentId, studentName: find(state.users, (u) => u.userId === e.studentId).fullName, enrollmentStatus: e.status,
      classId: cls.classId, className: cls.name, courseId: course.courseId, courseTitle: course.title, _cls: cls, _course: course,
      totalLessons: published.length, completedLessons: mine.filter((p) => p.status === 'completed' && published.some((l) => l.lessonId === p.lessonId)).length,
      lastActivityAt: mine.length ? new Date() : null,
    };
  };
  const progressRepo = {
    // Mô phỏng upsert SQL: 'completed' là trạng thái dính; completed_at/started_at chỉ ghi lần đầu; vị trí null = giữ nguyên.
    async upsert({ enrollmentId, lessonId, status, lastPositionSeconds, now }) {
      let p = find(state.progress, (x) => x.enrollmentId === enrollmentId && x.lessonId === lessonId);
      if (!p) { p = { enrollmentId, lessonId, status, lastPositionSeconds: lastPositionSeconds ?? 0, startedAt: now, completedAt: status === 'completed' ? now : null }; state.progress.push(p); }
      else {
        if (status === 'completed' && !p.completedAt) p.completedAt = now;
        if (lastPositionSeconds !== null && lastPositionSeconds !== undefined) p.lastPositionSeconds = lastPositionSeconds;
        if (p.status !== 'completed') p.status = status;
      }
      return { ...p };
    },
    async findOne(enrollmentId, lessonId) { return clone(find(state.progress, (x) => x.enrollmentId === enrollmentId && x.lessonId === lessonId)); },
    async summariesForStudent(studentId) {
      return state.enrollments.filter((e) => e.studentId === studentId && VIEWING.includes(e.status)).map(summaryOf)
        .filter((s) => s._cls.status !== 'archived' && s._course.status === 'published');
    },
    async summariesForClass(classId) { return state.enrollments.filter((e) => e.classId === classId && VIEWING.includes(e.status)).map(summaryOf); },
    async lessonProgressForEnrollment(enrollmentId, courseId) {
      return state.lessons.filter((l) => l.courseId === courseId && l.status === 'published').sort((a, b) => a.position - b.position).map((l) => {
        const p = find(state.progress, (x) => x.enrollmentId === enrollmentId && x.lessonId === l.lessonId);
        return { lessonId: l.lessonId, title: l.title, position: l.position, status: p?.status ?? 'not_started', lastPositionSeconds: p?.lastPositionSeconds ?? 0, startedAt: p?.startedAt ?? null, completedAt: p?.completedAt ?? null };
      });
    },
  };

  return { state, repos: { userRepo, refreshTokenRepo, loginEventRepo, auditRepo, courseRepo, classRepo, enrollmentRepo, lessonRepo, progressRepo, fileRepo } };
}

const clone = (o) => (o ? { ...o } : null);

module.exports = { createMemoryRepos };
