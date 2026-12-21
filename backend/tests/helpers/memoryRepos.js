'use strict';
/**
 * Repository giả lập trong bộ nhớ, cùng "giao diện" với repository MySQL thật.
 * Dùng cho unit/API test chạy nhanh không cần MySQL. Ràng buộc ở tầng DB (FK, unique, CHECK)
 * cần được kiểm tra riêng bằng integration test trên MySQL thật (xem README, mục kiểm thử).
 */
const { errors } = require('../../src/utils/errors');
const { decideImport } = require('../../src/modules/importExport/importPlan');
const { usernameId } = require('../../src/utils/studentIdentity');
const { decideStudentImport } = require('../../src/modules/importExport/studentExcel');

function createMemoryRepos() {
  const state = {
    users: [], tokens: [], loginEvents: [], audits: [],
    courses: [], classes: [], classTeachers: [], enrollments: [], lessons: [], resources: [], progress: [], files: [], topics: [], qgroups: [], questions2: [], assessments: [], asections: [], aitems: [], attempts: [], answers: [], attemptFiles: [], threads: [], replies: [], importJobs: [],
    seq: { user: 0, token: 0, course: 0, class: 0, enrollment: 0, lesson: 0, resource: 0, file: 0, topic: 0, qgroup: 0, question: 0, assessment: 0, asection: 0, aitem: 0, attempt: 0, answer: 0, attemptFile: 0, thread: 0, reply: 0, importJob: 0 },
  };

  const userRepo = {
    async findByEmail(email) { return clone(state.users.find((u) => u.email === email)); },
    async findById(id) { return clone(state.users.find((u) => u.userId === id)); },
    async createWithRole({ email, passwordHash, fullName, phone, roleCode, dateOfBirth, placeOfBirth }) {
      if (state.users.some((u) => u.email === email)) throw errors.conflict('Email is already registered.');
      const user = {
        userId: ++state.seq.user, roleCode, email, passwordHash, fullName, phone: phone ?? null, dateOfBirth: dateOfBirth ?? null, placeOfBirth: placeOfBirth ?? null,
        status: 'active', lastLoginAt: null, createdAt: new Date(), updatedAt: new Date(),
      };
      state.users.push(user);
      return clone(user);
    },
    async list({ page, pageSize, roleCode, status, q }) {
      let rows = state.users.filter((u) => (!roleCode || u.roleCode === roleCode) && (!status || u.status === status)
        && (!q || u.email.includes(q) || u.fullName.includes(q) || (u.roleCode === 'student' && u.userId === usernameId(q.toLowerCase()))));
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
    async updatePasswordHash(id, passwordHash) { state.users.find((u) => u.userId === id).passwordHash = passwordHash; },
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

  const loginEventRepo = {
    async record(e) { state.loginEvents.push({ eventId: state.loginEvents.length + 1, createdAt: new Date(), ...e }); },
    async listByUser({ userId, success, page, pageSize }) {
      const rows = state.loginEvents.filter((e) => e.userId === userId && (success === undefined || e.success === success)).sort((a, b) => b.eventId - a.eventId);
      return { total: rows.length, rows: rows.slice((page - 1) * pageSize, page * pageSize).map((e) => ({ ...e })) };
    },
  };
  const auditRepo = { async record(a) { state.audits.push(a); } };


  // ---------------------------------------------------------------------------------------------
  // Các repository học tập (M3). Mô phỏng ngữ nghĩa SQL thật, đặc biệt là phạm vi nhìn thấy (scope).
  // Phần SQL thật được kiểm chứng riêng bằng integration test.
  // ---------------------------------------------------------------------------------------------
  const VIEWING = ['active', 'completed'];
  const find = (arr, pred) => arr.find(pred);

  const courseRepo = {
    async create({ code, title, description, levelLabel, status, publishedAt, createdBy }) {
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
    async listExamCandidates({ classId, page, pageSize }) {
      const ids = new Set(state.enrollments.filter((e) => e.classId === classId && e.status === 'active').map((e) => e.studentId));
      const users = state.users.filter((u) => ids.has(u.userId) && u.roleCode === 'student')
        .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.userId - b.userId);
      return {
        rows: users.slice((page - 1) * pageSize, page * pageSize).map((u) => ({
          id: u.userId, fullName: u.fullName, dateOfBirth: u.dateOfBirth, placeOfBirth: u.placeOfBirth,
        })),
        total: users.length,
      };
    },
    async updateStatus(id, status, completedAt) { const e = find(state.enrollments, (x) => x.enrollmentId === id); Object.assign(e, { status, completedAt: completedAt ?? null }); return decorateEnrollment(e); },
    async hasViewingEnrollment(classId, studentId) { return state.enrollments.some((e) => e.classId === classId && e.studentId === studentId && VIEWING.includes(e.status)); },
    async viewingEnrollmentsForCourse(studentId, courseId) {
      return state.enrollments.filter((e) => e.studentId === studentId && VIEWING.includes(e.status)
        && state.classes.some((c) => c.classId === e.classId && c.courseId === courseId && c.status !== 'archived'))
        .map((e) => ({ enrollmentId: e.enrollmentId, classId: e.classId }));
    },
  };

  // Import học viên theo lô (M12 phần 2): mô phỏng studentImportRepository. Cùng hàm quyết định thuần (decideStudentImport);
  // bản giả lập tuần tự nên tính nguyên tử/đồng thời được chứng minh bằng test riêng trên MySQL thật.
  const studentImportRepo = {
    async importStudentBatch({ actorId, rows, hashes, enrolledAt, dryRun }) {
      const existingUsers = new Map();
      for (const r of rows) { const u = state.users.find((x) => x.email === r.email); if (u) existingUsers.set(r.email, u); }
      const classes = new Map();
      for (const r of rows) {
        const c = r.classCode && state.classes.find((x) => x.code === r.classCode);
        if (c) classes.set(c.code, { classId: c.classId, status: c.status, capacity: c.capacity, activeCount: state.enrollments.filter((e) => e.classId === c.classId && e.status === 'active').length });
      }
      const enrollments = new Map(state.enrollments.map((e) => [`${e.classId}:${e.studentId}`, e.status]));
      const plan = decideStudentImport({ rows, existingUsers, classes, enrollments });
      if (plan.errors.length || dryRun) return { errors: plan.errors, counts: plan.counts, ops: plan.ops };
      for (const op of plan.ops) {
        if (op.create) {
          const passwordHash = hashes.get(op.email);
          if (!passwordHash) throw errors.conflict('The set of new accounts changed during the import. Please retry.', 'IMPORT_CONFLICT');
          op.userId = (await userRepo.createWithRole({ email: op.email, passwordHash, fullName: op.fullName, phone: op.phone, roleCode: 'student', dateOfBirth: op.dateOfBirth, placeOfBirth: op.placeOfBirth })).userId;
        }
        if (op.enroll === 'created') state.enrollments.push({ enrollmentId: ++state.seq.enrollment, classId: op.classId, studentId: op.userId, enrolledBy: actorId, status: 'active', enrolledAt, completedAt: null });
        else if (op.enroll === 'reactivated') Object.assign(find(state.enrollments, (e) => e.classId === op.classId && e.studentId === op.userId), { status: 'active', enrolledBy: actorId, enrolledAt, completedAt: null });
      }
      return { errors: [], counts: plan.counts, ops: plan.ops };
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
    async listOrphans({ before, limit }) {
      const used = (id) => state.resources.some((r) => r.fileId === id) || state.qgroups.some((g) => g.audioFileId === id) || state.attemptFiles.some((f) => f.fileId === id);
      return state.files.filter((f) => f.status === 'ready' && new Date(f.createdAt) < before && !used(f.fileId)).sort((a, b) => a.fileId - b.fileId).slice(0, limit).map(clone);
    },
    async referenceCount(id) { return state.resources.filter((r) => r.fileId === id).length + state.qgroups.filter((g) => g.audioFileId === id).length + state.attemptFiles.filter((f) => f.fileId === id).length; },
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

    // ---------------------------------------------------------------------------------------------
  // Ngân hàng câu hỏi (mô phỏng ngữ nghĩa SQL của questionBankRepository, kể cả phạm vi nhìn thấy)
  // ---------------------------------------------------------------------------------------------
  const SKILLS = [['listening', 'Listening'], ['reading', 'Reading'], ['writing', 'Writing'], ['speaking', 'Speaking']]
    .map(([code, name], i) => ({ skillId: i + 1, code, name, description: null }));
  for (const [slug, name] of [['education', 'Education'], ['environment', 'Environment'], ['technology', 'Technology']]) {
    state.topics.push({ topicId: ++state.seq.topic, slug, name, description: null });
  }
  const skillCode = (id) => SKILLS.find((s) => s.skillId === id).code;
  const decGroup = (g) => g && ({ ...g, skillCode: skillCode(g.skillId), questionCount: state.questions2.filter((q) => q.groupId === g.groupId && q.status !== 'archived').length });
  const decQuestion = (q) => q && ({ ...q, skillCode: skillCode(q.skillId) });
  const sharedOk = (scope, row) => scope.type !== 'shared' || row.status === 'published' || row.createdBy === scope.userId;
  const page = (rows, p, size) => ({ rows: rows.slice((p - 1) * size, p * size), total: rows.length });
  const deepClone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

  const qbRepo = {
    async findSkillIdByCode(code) { return SKILLS.find((s) => s.code === code)?.skillId ?? null; },
    async listSkills() { return SKILLS.map((s) => ({ ...s })); },
    async listTopics() { return state.topics.map((t) => ({ ...t })).sort((a, b) => a.name.localeCompare(b.name)); },
    async findTopicById(id) { return clone(state.topics.find((t) => t.topicId === id)); },
    async createTopic({ slug, name, description }) {
      if (state.topics.some((t) => t.slug === slug || t.name.toLowerCase() === name.toLowerCase())) throw errors.conflict('A topic with this name or slug already exists.');
      const t = { topicId: ++state.seq.topic, slug, name, description: description ?? null }; state.topics.push(t); return { ...t };
    },

    async createGroup(g) {
      const row = { groupId: ++state.seq.qgroup, externalId: null, skillId: g.skillId, topicId: g.topicId ?? null, title: g.title, instructions: g.instructions ?? null,
        passageText: g.passageText ?? null, audioFileId: g.audioFileId ?? null, status: g.status, createdBy: g.createdBy, createdAt: new Date(), updatedAt: new Date() };
      state.qgroups.push(row); return decGroup(row);
    },
    async createGroupWithQuestions(g, questions) {
      const group = await this.createGroup(g);
      for (const q of questions) await this.createQuestion({ ...q, groupId: group.groupId });
      return this.findGroupDetail(group.groupId);
    },
    // Giả lập cùng hợp đồng với bản MySQL: { ok, archivedIds } hoặc { blocked: 'stale' | 'published' | 'draft', assessmentIds }.
    async replaceGroupQuestions({ groupId, expectedIds, items }) {
      const cur = state.questions2.filter((q) => q.groupId === groupId && q.status !== 'archived');
      const curIds = cur.map((q) => q.questionId);
      if (curIds.length !== expectedIds.length || !curIds.every((id) => expectedIds.includes(id))) return { blocked: 'stale' };
      const keepIds = items.filter((i) => i.questionId).map((i) => i.questionId);
      const removedIds = curIds.filter((id) => !keepIds.includes(id));
      const uses = state.aitems.filter((x) => curIds.includes(x.questionId)).map((x) => ({ qid: x.questionId, aid: x.assessmentId, status: state.assessments.find((a) => a.assessmentId === x.assessmentId).status }));
      const nonDraft = uses.filter((u) => u.status !== 'draft');
      if (nonDraft.length) return { blocked: 'published', assessmentIds: [...new Set(nonDraft.map((u) => u.aid))] };
      const draftHit = uses.filter((u) => removedIds.includes(u.qid));
      if (draftHit.length) return { blocked: 'draft', assessmentIds: [...new Set(draftHit.map((u) => u.aid))] };
      for (const q of items) {
        if (q.questionId) {
          Object.assign(state.questions2.find((x) => x.questionId === q.questionId), {
            topicId: q.topicId ?? null, groupPosition: q.groupPosition, difficulty: q.difficulty, content: deepClone(q.content), answerKey: deepClone(q.answerKey),
            rubric: deepClone(q.rubric ?? null), explanation: q.explanation ?? null, points: q.points, status: q.status, updatedAt: new Date() });
        } else await this.createQuestion({ ...q, groupId });
      }
      for (const id of removedIds) state.questions2.find((x) => x.questionId === id).status = 'archived';
      return { ok: true, archivedIds: removedIds };
    },
    async findGroupDetail(id) { return decGroup(state.qgroups.find((g) => g.groupId === id)); },
    async listGroups({ scope, skillCode: sc, topicId, status, q, page: p, pageSize }) {
      let rows = state.qgroups.filter((g) => sharedOk(scope, g) && (!sc || skillCode(g.skillId) === sc) && (!topicId || g.topicId === topicId)
        && (status ? g.status === status : g.status !== 'archived') && (!q || g.title.toLowerCase().includes(q.toLowerCase())));
      rows = rows.sort((a, b) => b.groupId - a.groupId).map(decGroup);
      return page(rows, p, pageSize);
    },
    async updateGroup(id, fields) { Object.assign(state.qgroups.find((g) => g.groupId === id), fields, { updatedAt: new Date() }); return this.findGroupDetail(id); },

    async createQuestion(q) {
      const row = { questionId: ++state.seq.question, externalId: null, skillId: q.skillId, topicId: q.topicId ?? null, groupId: q.groupId ?? null, groupPosition: q.groupPosition ?? null,
        type: q.type, difficulty: q.difficulty, content: deepClone(q.content), answerKey: deepClone(q.answerKey), rubric: deepClone(q.rubric ?? null), explanation: q.explanation ?? null, points: q.points,
        status: q.status, createdBy: q.createdBy, createdAt: new Date(), updatedAt: new Date() };
      state.questions2.push(row); return decQuestion(deepClone(row));
    },
    async findQuestionDetail(id) { return decQuestion(deepClone(state.questions2.find((q) => q.questionId === id))); },
    async listQuestions({ scope, skillCode: sc, type, difficulty, topicId, groupId, status, q, mineUserId, page: p, pageSize }) {
      let rows = state.questions2.filter((x) => sharedOk(scope, x) && (!sc || skillCode(x.skillId) === sc) && (!type || x.type === type) && (!difficulty || x.difficulty === difficulty)
        && (!topicId || x.topicId === topicId) && (!groupId || x.groupId === groupId) && (!mineUserId || x.createdBy === mineUserId)
        && (status ? x.status === status : x.status !== 'archived')
        && (!q || String(x.content.prompt ?? '').toLowerCase().includes(q.toLowerCase())));
      rows = rows.sort((a, b) => b.questionId - a.questionId).map((r) => decQuestion(deepClone(r)));
      return page(rows, p, pageSize);
    },
    async listGroupQuestions(groupId) {
      return state.questions2.filter((q) => q.groupId === groupId && q.status !== 'archived').sort((a, b) => a.groupPosition - b.groupPosition || a.questionId - b.questionId).map((r) => decQuestion(deepClone(r)));
    },
    async updateQuestion(id, fields) {
      const row = state.questions2.find((q) => q.questionId === id);
      for (const [k, v] of Object.entries(fields)) row[k] = (k === 'content' || k === 'answerKey') ? deepClone(v) : v;
      row.updatedAt = new Date(); return decQuestion(deepClone(row));
    },
    async nextGroupPosition(groupId) { return Math.max(0, ...state.questions2.filter((q) => q.groupId === groupId && q.status !== 'archived').map((q) => q.groupPosition ?? 0)) + 1; },
    async findQuestionsByIds(ids) { return ids.map((id) => state.questions2.find((q) => q.questionId === id)).filter(Boolean).map((r) => decQuestion(deepClone(r))); },
    async listCandidateQuestions({ skillCode: sc, topicId, difficulty, type, groupId, excludeIds }) {
      return state.questions2.filter((q) => q.status === 'published' && skillCode(q.skillId) === sc && (!topicId || q.topicId === topicId) && (!difficulty || q.difficulty === difficulty)
        && (!type || q.type === type) && (!groupId || q.groupId === groupId) && !excludeIds.includes(q.questionId))
        .sort((a, b) => a.questionId - b.questionId).map((q) => ({ questionId: q.questionId, groupId: q.groupId, groupPosition: q.groupPosition }));
    },
    async listCandidateGroups({ skillCode: sc, topicId, excludeIds }) {
      const map = new Map();
      for (const q of state.questions2.filter((x) => x.status === 'published' && x.groupId && !excludeIds.includes(x.questionId)).sort((a, b) => a.groupId - b.groupId || a.groupPosition - b.groupPosition || a.questionId - b.questionId)) {
        const g = state.qgroups.find((x) => x.groupId === q.groupId);
        if (g.status !== 'published' || skillCode(g.skillId) !== sc || (topicId && g.topicId !== topicId)) continue;
        if (!map.has(g.groupId)) map.set(g.groupId, []);
        map.get(g.groupId).push(q.questionId);
      }
      return [...map.entries()].map(([groupId, questionIds]) => ({ groupId, questionIds }));
    },
    async positionTaken(groupId, position, excludeId = 0) {
      return state.questions2.some((q) => q.groupId === groupId && q.groupPosition === position && q.status !== 'archived' && q.questionId !== excludeId);
    },

    // Import Excel theo lô (M12): mô phỏng importQuestionBatch của bản MySQL. Cùng hàm quyết định thuần (decideImport); chỉ khác ở chỗ
    // KHÔNG có khóa/đồng thời (bản giả lập tuần tự), nên tính nguyên tử được chứng minh bằng test riêng trên MySQL thật.
    async importQuestionBatch({ actor, status, groups, questions, dryRun }) {
      const existingGroups = new Map(); const existingQuestions = new Map(); const maxPositions = new Map();
      for (const key of new Set([...groups.map((g) => g.externalId), ...questions.map((q) => q.groupExternalId).filter(Boolean)])) {
        const g = state.qgroups.find((x) => x.externalId === key);
        if (g) {
          existingGroups.set(key, { groupId: g.groupId, createdBy: g.createdBy, status: g.status, skillCode: skillCode(g.skillId) });
          maxPositions.set(g.groupId, Math.max(0, ...state.questions2.filter((q) => q.groupId === g.groupId && q.status !== 'archived').map((q) => q.groupPosition ?? 0)));
        }
      }
      for (const key of new Set(questions.map((q) => q.externalId))) {
        const q = state.questions2.find((x) => x.externalId === key);
        if (q) existingQuestions.set(key, { questionId: q.questionId, createdBy: q.createdBy, groupId: q.groupId, groupPosition: q.groupPosition, skillCode: skillCode(q.skillId), type: q.type });
      }
      const plan = decideImport({ actor, status, groups, questions, existingGroups, existingQuestions, maxPositions });
      if (plan.errors.length || dryRun) return { errors: plan.errors, counts: plan.counts };
      const groupId = new Map([...existingGroups].map(([k, v]) => [k, v.groupId]));
      for (const op of plan.groupOps) {
        if (op.kind === 'insert') {
          const row = { groupId: ++state.seq.qgroup, externalId: op.externalId, skillId: SKILLS.find((s) => s.code === op.skillCode).skillId, topicId: op.topicId, title: op.title, instructions: op.instructions,
            passageText: op.passageText, audioFileId: null, status: op.status, createdBy: actor.userId, createdAt: new Date(), updatedAt: new Date() };
          state.qgroups.push(row); groupId.set(op.externalId, row.groupId);
        } else {
          Object.assign(state.qgroups.find((g) => g.groupId === op.groupId), { topicId: op.topicId, title: op.title, passageText: op.passageText, instructions: op.instructions, updatedAt: new Date() });
        }
      }
      for (const op of plan.questionOps) {
        const gid = op.groupKey ? groupId.get(op.groupKey) : null;
        if (op.kind === 'insert') {
          state.questions2.push({ questionId: ++state.seq.question, externalId: op.externalId, skillId: SKILLS.find((s) => s.code === op.skillCode).skillId, topicId: op.topicId, groupId: gid, groupPosition: op.groupPosition,
            type: op.type, difficulty: op.difficulty, content: deepClone(op.content), answerKey: deepClone(op.answerKey), rubric: null, explanation: op.explanation, points: op.points,
            status: op.status, createdBy: actor.userId, createdAt: new Date(), updatedAt: new Date() });
        } else {
          Object.assign(state.questions2.find((q) => q.questionId === op.questionId), { topicId: op.topicId, groupId: gid, groupPosition: op.groupPosition, difficulty: op.difficulty,
            content: deepClone(op.content), answerKey: deepClone(op.answerKey), explanation: op.explanation, points: op.points, updatedAt: new Date() });
        }
      }
      return { errors: [], counts: plan.counts };
    },

    // Danh sách để xuất Excel (mô phỏng exportQuestions bản SQL: cùng phạm vi, cùng thứ tự, lấy limit + 1).
    async exportQuestions({ scope, skillCode: sc, type, difficulty, topicId, groupId, status, mineUserId, limit }) {
      const slug = (id) => state.topics.find((t) => t.topicId === id)?.slug ?? null;
      const rows = state.questions2.filter((x) => sharedOk(scope, x) && (!sc || skillCode(x.skillId) === sc) && (!type || x.type === type) && (!difficulty || x.difficulty === difficulty)
        && (!topicId || x.topicId === topicId) && (!groupId || x.groupId === groupId) && (!mineUserId || x.createdBy === mineUserId) && (status ? x.status === status : x.status !== 'archived'));
      rows.sort((a, b) => (a.groupId === null) - (b.groupId === null) || (a.groupId ?? 0) - (b.groupId ?? 0) || (a.groupPosition ?? 0) - (b.groupPosition ?? 0) || a.questionId - b.questionId);
      return rows.slice(0, limit + 1).map((r) => {
        const g = r.groupId === null ? null : state.qgroups.find((x) => x.groupId === r.groupId);
        return { ...decQuestion(deepClone(r)), topicSlug: slug(r.topicId),
          group: g ? { externalId: g.externalId, title: g.title, instructions: g.instructions, passageText: g.passageText, topicSlug: slug(g.topicId), skillCode: skillCode(g.skillId) } : null };
      });
    },
  };


  // ---------------------------------------------------------------------------------------------
  // Đề thi (mô phỏng assessmentRepository: phạm vi nhìn thấy, trạng thái nháp khóa cấu trúc, và publish + snapshot)
  // ---------------------------------------------------------------------------------------------
  const decAssess = (a) => {
    if (!a) return null;
    const cls = a.classId ? state.classes.find((c) => c.classId === a.classId) : null;
    return { ...deepClone(a), opensAt: a.opensAt, closesAt: a.closesAt, publishedAt: a.publishedAt, className: cls ? cls.name : null };
  };
  const sectionDto = (s) => ({ ...s, skillCode: skillCode(s.skillId) });
  const pubItem = (i) => ({
    assessmentQuestionId: i.assessmentQuestionId, assessmentId: i.assessmentId, sectionId: i.sectionId, questionId: i.questionId, position: i.position, type: i.type, points: i.points,
    snapshot: deepClone(i.snapshot) ?? { content: null, answerKey: null, rubric: null, explanation: null, group: null }, live: null,
  });
  const assessmentRepo = {
    async create(a) {
      if (a.opensAt && a.closesAt && a.closesAt <= a.opensAt) throw errors.validation([{ in: 'body', field: '', message: 'check' }]);
      const row = { assessmentId: ++state.seq.assessment, classId: a.classId ?? null, title: a.title, description: a.description ?? null, type: a.type, instructions: a.instructions ?? null,
        timeLimitMinutes: a.timeLimitMinutes ?? null, opensAt: a.opensAt ?? null, closesAt: a.closesAt ?? null, maxAttempts: a.maxAttempts, releasePolicy: a.releasePolicy,
        resultsReleased: false, randomizeQuestions: !!a.randomizeQuestions, shuffleOptions: !!a.shuffleOptions, selectionCriteria: null, isPublicPractice: !!a.isPublicPractice,
        status: 'draft', publishedAt: null, createdBy: a.createdBy, createdAt: new Date(), updatedAt: new Date() };
      state.assessments.push(row); return decAssess(row);
    },
    // Tạo đề kèm cấu trúc: kiểm tra trước (không để lại gì nếu lỗi), giống transaction của bản MySQL.
    async createWithStructure(a, sections) {
      const row = await assessmentRepo.create(a);
      await assessmentRepo.replaceStructure(row.assessmentId, sections);
      return assessmentRepo.findById(row.assessmentId);
    },
    async replaceStructure(assessmentId, sections) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const old = new Set(state.asections.filter((s) => s.assessmentId === assessmentId).map((s) => s.sectionId));
      state.asections = state.asections.filter((s) => s.assessmentId !== assessmentId);
      state.aitems = state.aitems.filter((i) => !old.has(i.sectionId));
      let sp = 1;
      for (const s of sections) {
        const sec = { sectionId: ++state.seq.asection, assessmentId, skillId: s.skillId, title: s.title, instructions: s.instructions ?? null, position: sp, timeLimitMinutes: s.timeLimitMinutes ?? null };
        sp += 1;
        state.asections.push(sec);
        let pos = 1;
        for (const it of s.items) {
          state.aitems.push({ assessmentQuestionId: ++state.seq.aitem, assessmentId, sectionId: sec.sectionId, questionId: it.questionId, position: pos, type: it.type, points: it.points, snapshot: null });
          pos += 1;
        }
      }
      return { result: true };
    },
    async summaries(ids) {
      const out = new Map();
      for (const id of ids) {
        const a = state.assessments.find((x) => x.assessmentId === id);
        const items = state.aitems.filter((i) => i.assessmentId === id);
        const pts = items.reduce((n, i) => {
          const q = i.questionId ? state.questions2.find((x) => x.questionId === i.questionId) : null;
          return n + (a.status === 'draft' ? q?.points ?? i.points : i.points);
        }, 0);
        out.set(id, { sectionCount: state.asections.filter((s) => s.assessmentId === id).length, questionCount: items.length, totalPoints: pts });
      }
      return out;
    },
    async findById(id) { return decAssess(state.assessments.find((a) => a.assessmentId === id)); },
    async list({ scope, classId, status, type, q, page: p, pageSize }) {
      const viewing = (cid, uid) => state.enrollments.some((e) => e.classId === cid && e.studentId === uid && ['active', 'completed'].includes(e.status));
      let rows = state.assessments.filter((a) => {
        if (scope.type === 'teacher' && !(state.classTeachers.some((t) => t.classId === a.classId && t.userId === scope.userId) || (a.isPublicPractice && a.status === 'published'))) return false;
        if (scope.type === 'student') {
          if (a.status !== 'published') return false;
          if (!a.isPublicPractice) { const c = state.classes.find((x) => x.classId === a.classId); if (c.status === 'archived' || !viewing(a.classId, scope.userId)) return false; }
        }
        return (!classId || a.classId === classId) && (!type || a.type === type) && (status ? a.status === status : a.status !== 'archived') && (!q || a.title.toLowerCase().includes(q.toLowerCase()));
      }).sort((x, y) => y.assessmentId - x.assessmentId).map(decAssess);
      return page(rows, p, pageSize);
    },
    async update(id, fields) {
      const row = state.assessments.find((a) => a.assessmentId === id);
      const next = { ...row, ...fields };
      if (next.opensAt && next.closesAt && next.closesAt <= next.opensAt) throw errors.validation([{ in: 'body', field: '', message: 'check' }]);
      Object.assign(row, fields, { updatedAt: new Date() }); return decAssess(row);
    },
    async listSections(assessmentId) { return state.asections.filter((s) => s.assessmentId === assessmentId).sort((a, b) => a.position - b.position).map(sectionDto); },
    async findSection(id) { const s = state.asections.find((x) => x.sectionId === id); return s ? sectionDto(s) : null; },
    async createSection({ assessmentId, skillId, title, instructions, timeLimitMinutes }) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const pos = Math.max(0, ...state.asections.filter((s) => s.assessmentId === assessmentId).map((s) => s.position)) + 1;
      const row = { sectionId: ++state.seq.asection, assessmentId, skillId, title, instructions: instructions ?? null, position: pos, timeLimitMinutes: timeLimitMinutes ?? null };
      state.asections.push(row); return { result: row.sectionId };
    },
    async updateSection(assessmentId, sectionId, fields) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      Object.assign(state.asections.find((s) => s.sectionId === sectionId), fields); return { result: true };
    },
    async deleteSection(assessmentId, sectionId) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const i = state.asections.findIndex((s) => s.sectionId === sectionId && s.assessmentId === assessmentId);
      if (i < 0) return { result: false };
      state.asections.splice(i, 1); state.aitems = state.aitems.filter((x) => x.sectionId !== sectionId); return { result: true };
    },
    // Giả lập: cùng hợp đồng 'ok' | 'mismatch' như bản MySQL (hoán vị đúng của tập id hiện có).
    async reorderSections(assessmentId, orderedIds) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const rows = state.asections.filter((s) => s.assessmentId === assessmentId);
      if (rows.length !== orderedIds.length || new Set(orderedIds).size !== orderedIds.length || !rows.every((s) => orderedIds.includes(s.sectionId))) return { result: 'mismatch' };
      orderedIds.forEach((id, i) => { rows.find((s) => s.sectionId === id).position = i + 1; });
      return { result: 'ok' };
    },
    async reorderItems(assessmentId, sectionId, orderedIds) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const rows = state.aitems.filter((i) => i.assessmentId === assessmentId && i.sectionId === sectionId);
      if (rows.length !== orderedIds.length || new Set(orderedIds).size !== orderedIds.length || !rows.every((i) => orderedIds.includes(i.assessmentQuestionId))) return { result: 'mismatch' };
      orderedIds.forEach((id, i) => { rows.find((x) => x.assessmentQuestionId === id).position = i + 1; });
      return { result: 'ok' };
    },
    async listItems(assessmentId) {
      return state.aitems.filter((i) => i.assessmentId === assessmentId).sort((a, b) => a.sectionId - b.sectionId || a.position - b.position).map((i) => {
        const q = i.questionId ? state.questions2.find((x) => x.questionId === i.questionId) : null;
        const g = q && q.groupId ? state.qgroups.find((x) => x.groupId === q.groupId) : null;
        return {
          assessmentQuestionId: i.assessmentQuestionId, assessmentId, sectionId: i.sectionId, questionId: i.questionId, position: i.position, type: i.type, points: i.points,
          snapshot: deepClone(i.snapshot) ?? { content: null, answerKey: null, explanation: null, group: null },
          live: q ? { status: q.status, points: q.points, content: deepClone(q.content), answerKey: deepClone(q.answerKey), explanation: q.explanation,
            group: g ? { groupId: g.groupId, title: g.title, instructions: g.instructions, passageText: g.passageText, audioFileId: g.audioFileId, groupPosition: q.groupPosition } : null } : null,
        };
      });
    },
    // Đề đã publish: chỉ trả SNAPSHOT (không có phần "live"), giống bản MySQL.
    async listPublishedItems(assessmentId) {
      return state.aitems.filter((i) => i.assessmentId === assessmentId).sort((a, b) => a.sectionId - b.sectionId || a.position - b.position).map((i) => pubItem(i));
    },
    async findPublishedItem(assessmentId, aqId) {
      const i = state.aitems.find((x) => x.assessmentId === assessmentId && x.assessmentQuestionId === aqId);
      return i ? pubItem(i) : null;
    },
    async questionIdsInAssessment(assessmentId) { return state.aitems.filter((i) => i.assessmentId === assessmentId && i.questionId).map((i) => i.questionId); },
    async addQuestions({ assessmentId, sectionId, items }) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      let pos = Math.max(0, ...state.aitems.filter((i) => i.sectionId === sectionId).map((i) => i.position)) + 1;
      const ids = [];
      for (const it of items) {
        const row = { assessmentQuestionId: ++state.seq.aitem, assessmentId, sectionId, questionId: it.questionId, position: pos, type: it.type, points: it.points, snapshot: null };
        state.aitems.push(row); ids.push(row.assessmentQuestionId); pos += 1;
      }
      return { result: ids };
    },
    async removeItem(assessmentId, aqId) {
      if (state.assessments.find((a) => a.assessmentId === assessmentId).status !== 'draft') return { notDraft: true };
      const i = state.aitems.findIndex((x) => x.assessmentQuestionId === aqId && x.assessmentId === assessmentId);
      if (i < 0) return { result: false };
      state.aitems.splice(i, 1); return { result: true };
    },
    // Mô phỏng transaction publish: kiểm tra câu nguồn, rồi sao chép snapshot và đổi trạng thái (tất cả hoặc không gì cả).
    async publish({ assessmentId, publishedAt }) {
      const a = state.assessments.find((x) => x.assessmentId === assessmentId);
      if (!a || a.status !== 'draft') return { ok: false, reason: 'not_draft' };
      const items = state.aitems.filter((i) => i.assessmentId === assessmentId);
      const problems = [];
      for (const i of items) {
        const q = state.questions2.find((x) => x.questionId === i.questionId);
        const s = state.asections.find((x) => x.sectionId === i.sectionId);
        if (!q) problems.push({ questionId: i.questionId, reason: 'question_missing' });
        else if (q.status !== 'published') problems.push({ questionId: q.questionId, reason: `question_${q.status}` });
        else if (q.skillId !== s.skillId) problems.push({ questionId: q.questionId, reason: 'skill_mismatch' });
      }
      if (problems.length) return { ok: false, problems };
      for (const i of items) {
        const q = state.questions2.find((x) => x.questionId === i.questionId);
        const g = q.groupId ? state.qgroups.find((x) => x.groupId === q.groupId) : null;
        i.type = q.type; i.points = q.points;
        i.snapshot = deepClone({ content: q.content, answerKey: q.answerKey, rubric: q.rubric ?? null, explanation: q.explanation,
          group: g ? { groupId: g.groupId, title: g.title, instructions: g.instructions, passageText: g.passageText, audioFileId: g.audioFileId, groupPosition: q.groupPosition } : null });
      }
      a.status = 'published'; a.publishedAt = publishedAt; return { ok: true };
    },
  };

  // ---------------------------------------------------------------------------------------------
  // Lượt làm bài (mô phỏng attemptRepository: khóa dòng = xử lý tuần tự trong một tick, guard/decide chạy trên dữ liệu hiện hành)
  // ---------------------------------------------------------------------------------------------
  const attemptDto = (a) => a && ({ ...a });
  // Mô tả tệp đính kèm giống bản MySQL (chỉ thông tin hiển thị).
  const fileDesc = (fileId) => { const f = state.files.find((x) => x.fileId === fileId); return { fileId: f.fileId, name: f.originalName, extension: f.extension, mimeType: f.mimeType, sizeBytes: f.sizeBytes }; };
  const attachedFiles = (answerId, kind) => state.attemptFiles.filter((f) => f.answerId === answerId && f.kind === kind).map((f) => fileDesc(f.fileId));
  const attemptRepo = {
    async findById(id) { return attemptDto(state.attempts.find((a) => a.attemptId === id)) ?? null; },
    async start({ assessmentId, studentId, startedAt, deadlineAt, shuffleSeed, maxAttempts }) {
      const mine = state.attempts.filter((a) => a.assessmentId === assessmentId && a.studentId === studentId);
      const open = mine.find((a) => a.status === 'in_progress');
      if (open) return { attempt: attemptDto(open), created: false };
      if (mine.length >= maxAttempts) return { limitReached: true };
      const row = { attemptId: ++state.seq.attempt, assessmentId, studentId, attemptNo: Math.max(0, ...mine.map((a) => a.attemptNo)) + 1, status: 'in_progress',
        startedAt, deadlineAt, submittedAt: null, timeSpentSeconds: null, shuffleSeed, createdAt: new Date(),
        objectiveScore: null, teacherScore: null, totalScore: null, maxScore: null, gradingStatus: 'not_required', gradedBy: null, gradedAt: null };
      state.attempts.push(row);
      return { attempt: attemptDto(row), created: true };
    },
    async listAnswers(attemptId) {
      return state.answers.filter((x) => x.attemptId === attemptId).map((x) => ({ assessmentQuestionId: x.assessmentQuestionId, answer: x.answer, savedAt: x.savedAt }));
    },
    async saveAnswer({ attemptId, assessmentQuestionId, answer, savedAt, guard }) {
      const a = state.attempts.find((x) => x.attemptId === attemptId);
      if (!a) return { ok: false, reason: 'not_found' };
      const reason = guard(attemptDto(a));
      if (reason) return { ok: false, reason, attempt: attemptDto(a) };
      const row = state.answers.find((x) => x.attemptId === attemptId && x.assessmentQuestionId === assessmentQuestionId);
      if (row) { row.answer = answer; row.savedAt = savedAt; } else state.answers.push({ answerId: ++state.seq.answer, attemptId, assessmentQuestionId, answer, savedAt, gradingStatus: 'not_required', manualScore: null, finalScore: null, rubricScores: null, feedback: null, gradedBy: null, gradedAt: null });
      return { ok: true, attempt: attemptDto(a) };
    },
    async finalize(attemptId, decide, grade) {
      const a = state.attempts.find((x) => x.attemptId === attemptId);
      if (!a) return null;
      if (a.status !== 'in_progress') return { attempt: attemptDto(a), changed: false };
      const d = decide(attemptDto(a));
      if (!d) return { attempt: attemptDto(a), changed: false };
      Object.assign(a, { status: d.status, submittedAt: d.submittedAt, timeSpentSeconds: Math.max(0, Math.floor((d.submittedAt.getTime() - new Date(a.startedAt).getTime()) / 1000)) });
      if (grade) {
        // Mô phỏng chấm trong cùng transaction: đọc SNAPSHOT của đề, chấm, ghi điểm từng câu đã có dòng + điểm của lượt.
        const items = state.aitems.filter((i) => i.assessmentId === a.assessmentId).map((i) => ({ assessmentQuestionId: i.assessmentQuestionId, type: i.type, points: i.points, answerKey: deepClone(i.snapshot?.answerKey) }));
        const rows = state.answers.filter((x) => x.attemptId === attemptId);
        const answerMap = new Map(rows.map((r) => [r.assessmentQuestionId, r.answer]));
        // Câu file_submission: có câu trả lời khi có ít nhất một tệp nộp đính kèm (giống bản MySQL đếm attempt_files).
        for (const r of rows) {
          const n = state.attemptFiles.filter((f) => f.answerId === r.answerId && f.kind === 'submission').length;
          if (n > 0) answerMap.set(r.assessmentQuestionId, `${n} file(s)`);
        }
        const result = grade({ items, answers: answerMap });
        for (const q of result.perQuestion) {
          const row = rows.find((r) => r.assessmentQuestionId === q.assessmentQuestionId);
          if (row) Object.assign(row, { isCorrect: q.isCorrect, finalScore: q.score, gradingStatus: q.auto ? 'not_required' : 'pending' });
        }
        Object.assign(a, { objectiveScore: result.objectiveScore, totalScore: result.totalScore, maxScore: result.maxScore, gradingStatus: result.gradingStatus });
      }
      return { attempt: attemptDto(a), changed: true };
    },
    // ---- Tệp đính kèm câu file_submission (M9c): mô phỏng attemptRepository.attachFile/detachFile/listAnswerFiles ----
    async attachFile({ attemptId, assessmentQuestionId, fileId, maxFiles, savedAt, guard }) {
      const a = state.attempts.find((x) => x.attemptId === attemptId);
      if (!a) return { ok: false, reason: 'not_found' };
      const reason = guard(attemptDto(a));
      if (reason) return { ok: false, reason, attempt: attemptDto(a) };
      let row = state.answers.find((x) => x.attemptId === attemptId && x.assessmentQuestionId === assessmentQuestionId);
      if (!row) { row = { answerId: ++state.seq.answer, attemptId, assessmentQuestionId, answer: null, savedAt, gradingStatus: 'not_required', manualScore: null, finalScore: null, rubricScores: null, feedback: null, gradedBy: null, gradedAt: null }; state.answers.push(row); } else row.savedAt = savedAt;
      const used = state.attemptFiles.find((f) => f.fileId === fileId && f.kind === 'submission');
      if (used && used.answerId !== row.answerId) return { ok: false, reason: 'file_in_use', attempt: attemptDto(a) };
      if (!used) {
        if (state.attemptFiles.filter((f) => f.answerId === row.answerId && f.kind === 'submission').length >= maxFiles) return { ok: false, reason: 'limit', attempt: attemptDto(a) };
        state.attemptFiles.push({ attemptFileId: ++state.seq.attemptFile, answerId: row.answerId, fileId, kind: 'submission' });
      }
      return { ok: true, attempt: attemptDto(a), files: attachedFiles(row.answerId, 'submission') };
    },
    async detachFile({ attemptId, assessmentQuestionId, fileId, savedAt, guard }) {
      const a = state.attempts.find((x) => x.attemptId === attemptId);
      if (!a) return { ok: false, reason: 'not_found' };
      const reason = guard(attemptDto(a));
      if (reason) return { ok: false, reason, attempt: attemptDto(a) };
      const row = state.answers.find((x) => x.attemptId === attemptId && x.assessmentQuestionId === assessmentQuestionId);
      if (!row) return { ok: true, attempt: attemptDto(a), files: [] };
      state.attemptFiles = state.attemptFiles.filter((f) => !(f.answerId === row.answerId && f.fileId === fileId && f.kind === 'submission'));
      row.savedAt = savedAt;
      return { ok: true, attempt: attemptDto(a), files: attachedFiles(row.answerId, 'submission') };
    },
    async listAnswerFiles(attemptId) {
      const ids = new Map(state.answers.filter((x) => x.attemptId === attemptId).map((x) => [x.answerId, x.assessmentQuestionId]));
      return state.attemptFiles.filter((f) => ids.has(f.answerId)).map((f) => ({ assessmentQuestionId: ids.get(f.answerId), kind: f.kind, file: fileDesc(f.fileId) }));
    },
    async feedbackFileContexts(studentId, fileId) {
      return state.attemptFiles.filter((f) => f.fileId === fileId && f.kind === 'feedback').map((f) => {
        const ans = state.answers.find((x) => x.answerId === f.answerId); const att = state.attempts.find((x) => x.attemptId === ans.attemptId);
        if (att.studentId !== studentId) return null;
        const as = state.assessments.find((x) => x.assessmentId === att.assessmentId);
        return { attempt: { status: att.status, totalScore: att.totalScore, gradingStatus: att.gradingStatus }, assessment: { releasePolicy: as.releasePolicy, resultsReleased: as.resultsReleased, closesAt: as.closesAt } };
      }).filter(Boolean);
    },
    async listGradedAnswers(attemptId) {
      return state.answers.filter((x) => x.attemptId === attemptId).map((x) => ({
        assessmentQuestionId: x.assessmentQuestionId, answer: x.answer, savedAt: x.savedAt, isCorrect: x.isCorrect ?? null, finalScore: x.finalScore ?? null,
        gradingStatus: x.gradingStatus ?? 'not_required', rubricScores: deepClone(x.rubricScores ?? null), feedback: x.feedback ?? null, gradedAt: x.gradedAt ?? null,
      }));
    },
    async listByStudent({ studentId, assessmentId, page: p, pageSize }) {
      const mine = state.attempts.filter((a) => a.studentId === studentId && (!assessmentId || a.assessmentId === assessmentId)).sort((x, y) => y.attemptId - x.attemptId);
      const rows = mine.map((a) => {
        const as = state.assessments.find((x) => x.assessmentId === a.assessmentId);
        return { attempt: attemptDto(a), assessment: { assessmentId: as.assessmentId, title: as.title, type: as.type, releasePolicy: as.releasePolicy, resultsReleased: as.resultsReleased, closesAt: as.closesAt } };
      });
      return page(rows, p, pageSize);
    },
    async listExpiredIds(cutoff, limit) {
      return state.attempts.filter((a) => a.status === 'in_progress' && a.deadlineAt && new Date(a.deadlineAt) < cutoff)
        .sort((x, y) => new Date(x.deadlineAt) - new Date(y.deadlineAt)).slice(0, limit).map((a) => a.attemptId);
    },
    async studentHasAttemptWithAudio(studentId, fileId) {
      const mine = new Set(state.attempts.filter((a) => a.studentId === studentId).map((a) => a.assessmentId));
      return state.aitems.some((i) => mine.has(i.assessmentId) && i.snapshot?.group?.audioFileId === fileId);
    },
  };

  // ---------------------------------------------------------------------------------------------
  // Chấm tay (mô phỏng gradingRepository): hàng đợi, ngữ cảnh chấm, lưu điểm + tính lại điểm lượt.
  // (Khóa dòng của MySQL tương ứng với việc xử lý tuần tự trong một tick ở đây; kiểm chứng đồng thời nằm ở test tích hợp MySQL.)
  // ---------------------------------------------------------------------------------------------
  // Danh sách dạng chấm tay lấy từ nguồn duy nhất (không viết cứng) để bản giả lập luôn khớp với hệ thống thật.
  const MANUAL = require('../../src/modules/questionBank/questionTypes').MANUAL_GRADED_TYPES;
  const FINISHED = ['submitted', 'auto_submitted', 'graded'];
  const ansContext = (ans) => {
    const att = state.attempts.find((a) => a.attemptId === ans.attemptId);
    const a = state.assessments.find((x) => x.assessmentId === att.assessmentId);
    const cls = a.classId ? state.classes.find((c) => c.classId === a.classId) : null;
    const stu = state.users.find((u) => u.userId === att.studentId);
    const item = state.aitems.find((i) => i.assessmentQuestionId === ans.assessmentQuestionId);
    const grader = ans.gradedBy ? state.users.find((u) => u.userId === ans.gradedBy) : null;
    return {
      files: state.attemptFiles.filter((f) => f.answerId === ans.answerId && f.kind === 'submission').map((f) => fileDesc(f.fileId)),
      feedbackFiles: state.attemptFiles.filter((f) => f.answerId === ans.answerId && f.kind === 'feedback').map((f) => fileDesc(f.fileId)),
      answer: { answerId: ans.answerId, attemptId: ans.attemptId, assessmentQuestionId: ans.assessmentQuestionId, answer: ans.answer, savedAt: ans.savedAt, gradingStatus: ans.gradingStatus,
        manualScore: ans.manualScore, finalScore: ans.finalScore, rubricScores: deepClone(ans.rubricScores), feedback: ans.feedback, gradedBy: ans.gradedBy, gradedByName: grader?.fullName ?? null, gradedAt: ans.gradedAt },
      attempt: { attemptId: att.attemptId, status: att.status, attemptNo: att.attemptNo, studentId: att.studentId, submittedAt: att.submittedAt, gradingStatus: att.gradingStatus, overallFeedback: att.overallFeedback ?? null, assessmentId: att.assessmentId,
        objectiveScore: att.objectiveScore ?? null, teacherScore: att.teacherScore ?? null, totalScore: att.totalScore ?? null, maxScore: att.maxScore ?? null },
      assessment: { assessmentId: a.assessmentId, title: a.title, classId: a.classId ?? null },
      cls: cls ? { classId: cls.classId, name: cls.name } : null,
      student: { userId: stu.userId, fullName: stu.fullName },
      item: { assessmentQuestionId: item.assessmentQuestionId, type: item.type, points: item.points, content: deepClone(item.snapshot?.content), rubric: deepClone(item.snapshot?.rubric ?? null), explanation: item.snapshot?.explanation ?? null },
    };
  };
  const gradingRepo = {
    async listQueue({ scope, status, classId, assessmentId, page: p, pageSize }) {
      let rows = state.answers.filter((x) => x.gradingStatus === status).map((x) => ansContext(x))
        .filter((c) => FINISHED.includes(c.attempt.status) && MANUAL.includes(c.item.type))
        .filter((c) => scope.role !== 'teacher' || (c.assessment.classId != null && state.classTeachers.some((t) => t.classId === c.assessment.classId && t.userId === scope.userId)))
        .filter((c) => !classId || c.assessment.classId === classId).filter((c) => !assessmentId || c.assessment.assessmentId === assessmentId);
      rows = rows.sort((a, b) => new Date(a.attempt.submittedAt) - new Date(b.attempt.submittedAt) || a.answer.answerId - b.answer.answerId);
      const total = rows.length;
      return {
        total,
        rows: rows.slice((p - 1) * pageSize, p * pageSize).map((c) => ({
          answerId: c.answer.answerId, attemptId: c.attempt.attemptId, attemptNo: c.attempt.attemptNo, submittedAt: c.attempt.submittedAt, answer: c.answer.answer,
          fileCount: c.files.length,
          attemptProgress: (() => {
            const mine = state.answers.filter((x) => x.attemptId === c.attempt.attemptId && MANUAL.includes(ansContext(x).item.type));
            return { gradingStatus: c.attempt.gradingStatus, manualCount: mine.length, gradedCount: mine.filter((x) => x.gradingStatus === 'graded').length };
          })(),
          gradingStatus: c.answer.gradingStatus, finalScore: c.answer.finalScore, gradedAt: c.answer.gradedAt, assessment: c.assessment, cls: c.cls, student: c.student, item: c.item,
        })),
      };
    },
    async findAttemptForFeedback(attemptId) {
      const att = state.attempts.find((a) => a.attemptId === attemptId);
      if (!att) return null;
      const a = state.assessments.find((x) => x.assessmentId === att.assessmentId);
      return { attemptId: att.attemptId, status: att.status, overallFeedback: att.overallFeedback ?? null, assessment: { assessmentId: a.assessmentId, classId: a.classId ?? null } };
    },
    async setOverallFeedback(attemptId, text) { state.attempts.find((a) => a.attemptId === attemptId).overallFeedback = text; },
    async findAnswerContext(answerId) { const ans = state.answers.find((x) => x.answerId === answerId); return ans ? ansContext(ans) : null; },
    // Giáo viên phụ trách lớp của đề chứa tệp đính kèm này? (mô phỏng gradingRepository.teacherCanViewAttemptFile)
    async teacherCanViewAttemptFile(teacherId, fileId) {
      return state.attemptFiles.some((f) => {
        if (f.fileId !== fileId) return false;
        const ans = state.answers.find((x) => x.answerId === f.answerId); const att = state.attempts.find((x) => x.attemptId === ans.attemptId);
        const a = state.assessments.find((x) => x.assessmentId === att.assessmentId);
        return a.classId != null && state.classTeachers.some((t) => t.classId === a.classId && t.userId === teacherId);
      });
    },
    async attachFeedbackFile({ answerId, fileId, maxFiles, guard }) {
      const ans = state.answers.find((x) => x.answerId === answerId);
      if (!ans) return { ok: false, reason: 'not_found' };
      const att = state.attempts.find((x) => x.attemptId === ans.attemptId); const item = state.aitems.find((i) => i.assessmentQuestionId === ans.assessmentQuestionId);
      const reason = guard({ attempt: { status: att.status }, answer: { type: item.type, gradingStatus: ans.gradingStatus } });
      if (reason) return { ok: false, reason };
      if (!state.attemptFiles.some((f) => f.answerId === answerId && f.fileId === fileId && f.kind === 'feedback')) {
        if (state.attemptFiles.filter((f) => f.answerId === answerId && f.kind === 'feedback').length >= maxFiles) return { ok: false, reason: 'limit' };
        state.attemptFiles.push({ attemptFileId: ++state.seq.attemptFile, answerId, fileId, kind: 'feedback' });
      }
      return { ok: true };
    },
    async detachFeedbackFile({ answerId, fileId }) { state.attemptFiles = state.attemptFiles.filter((f) => !(f.answerId === answerId && f.fileId === fileId && f.kind === 'feedback')); },
    async saveGrade({ answerId, graderId, gradedAt, grade, guard }) {
      const ans = state.answers.find((x) => x.answerId === answerId);
      if (!ans) return { ok: false, reason: 'not_found' };
      const att = state.attempts.find((a) => a.attemptId === ans.attemptId);
      const item = state.aitems.find((i) => i.assessmentQuestionId === ans.assessmentQuestionId);
      const reason = guard({ attempt: { status: att.status }, answer: { type: item.type, gradingStatus: ans.gradingStatus } });
      if (reason) return { ok: false, reason };
      const previous = { finalScore: ans.finalScore, gradingStatus: ans.gradingStatus };
      Object.assign(ans, { manualScore: grade.manualScore, finalScore: grade.manualScore, rubricScores: deepClone(grade.rubricScores), feedback: grade.feedback ?? null, gradingStatus: 'graded', gradedBy: graderId, gradedAt });
      const manual = state.answers.filter((x) => x.attemptId === att.attemptId && MANUAL.includes(state.aitems.find((i) => i.assessmentQuestionId === x.assessmentQuestionId).type));
      const pending = manual.filter((x) => x.gradingStatus === 'pending').length;
      const graded = manual.filter((x) => x.gradingStatus === 'graded');
      const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
      att.teacherScore = round2(graded.reduce((s, x) => s + Number(x.finalScore ?? 0), 0));
      att.totalScore = round2(Number(att.objectiveScore ?? 0) + att.teacherScore);
      att.gradingStatus = pending === 0 ? 'completed' : graded.length > 0 ? 'partial' : 'pending';
      if (att.gradingStatus === 'completed') Object.assign(att, { status: 'graded', gradedBy: graderId, gradedAt });
      return { ok: true, previous, attemptId: att.attemptId };
    },
  };

  // ---------------------------------------------------------------------------------------------
  // Thống kê (M10): bản giả lập trả CÙNG dữ liệu thô như SQL thật (quy tắc tính nằm ở modules/analytics/aggregate.js).
  // ---------------------------------------------------------------------------------------------
  const isFinishedStatus = (st) => ['submitted', 'auto_submitted', 'graded'].includes(st);
  const countableAttempt = (a) => isFinishedStatus(a.status) && ['not_required', 'completed'].includes(a.gradingStatus) && a.totalScore !== null && Number(a.maxScore) > 0;
  const attemptRow = (a) => ({ attemptId: a.attemptId, assessmentId: a.assessmentId, studentId: a.studentId, attemptNo: a.attemptNo, status: a.status, gradingStatus: a.gradingStatus, submittedAt: a.submittedAt, startedAt: a.startedAt, totalScore: a.totalScore ?? null, maxScore: a.maxScore ?? null });
  const assessInfo = (a) => ({ assessmentId: a.assessmentId, title: a.title, type: a.type, classId: a.classId ?? null, releasePolicy: a.releasePolicy, resultsReleased: !!a.resultsReleased, closesAt: a.closesAt ?? null });
  const inRoster = (classId, studentId) => state.enrollments.some((e) => e.classId === classId && e.studentId === studentId && VIEWING.includes(e.status));
  // Điểm theo kỹ năng của một lượt: mẫu số = mọi câu của đề; câu chưa có dòng trả lời tính 0 (khớp LEFT JOIN + COALESCE bên SQL).
  const skillScoresOf = (att) => {
    const by = new Map();
    for (const item of state.aitems.filter((i) => i.assessmentId === att.assessmentId)) {
      const sec = state.asections.find((x) => x.sectionId === item.sectionId);
      const code = skillCode(sec.skillId);
      const ans = state.answers.find((x) => x.attemptId === att.attemptId && x.assessmentQuestionId === item.assessmentQuestionId);
      const cur = by.get(code) ?? { skillCode: code, score: 0, max: 0 };
      cur.score += Number(ans?.finalScore ?? 0); cur.max += Number(item.points); by.set(code, cur);
    }
    return [...by.values()];
  };
  const analyticsRepo = {
    async overviewCounts({ since }) {
      const counts = {};
      for (const u of state.users.filter((x) => x.status === 'active')) counts[u.roleCode] = (counts[u.roleCode] ?? 0) + 1;
      return {
        usersByRole: Object.entries(counts).map(([roleCode, count]) => ({ roleCode, count })),
        activeClasses: state.classes.filter((c) => c.status === 'active').length,
        submissionsSince: state.attempts.filter((a) => isFinishedStatus(a.status) && a.submittedAt && a.submittedAt >= since).length,
        pendingGradingCount: state.attempts.filter((a) => isFinishedStatus(a.status) && ['pending', 'partial'].includes(a.gradingStatus)).length,
      };
    },
    async submissionsByDay({ since }) {
      const by = new Map();
      for (const a of state.attempts.filter((x) => isFinishedStatus(x.status) && x.submittedAt && x.submittedAt >= since)) {
        const day = new Date(a.submittedAt).toISOString().slice(0, 10);
        by.set(day, (by.get(day) ?? 0) + 1);
      }
      return [...by].map(([day, count]) => ({ day, count }));
    },
    async skillRowsAll() {
      const by = new Map();
      for (const att of state.attempts.filter(countableAttempt)) {
        for (const r of skillScoresOf(att)) {
          const cur = by.get(r.skillCode) ?? { skillCode: r.skillCode, score: 0, max: 0, attemptCount: 0 };
          cur.score += r.score; cur.max += r.max; cur.attemptCount += 1; by.set(r.skillCode, cur);
        }
      }
      return [...by.values()];
    },
    async listAttemptsOfClass(classId) {
      return state.attempts.map((att) => ({ att, a: state.assessments.find((x) => x.assessmentId === att.assessmentId) }))
        .filter(({ att, a }) => a.classId === classId && a.status !== 'draft' && inRoster(classId, att.studentId))
        .map(({ att, a }) => ({ attempt: attemptRow(att), assessment: assessInfo(a) }));
    },
    async listAttemptsOfStudent(studentId) {
      return state.attempts.filter((att) => att.studentId === studentId)
        .map((att) => ({ attempt: attemptRow(att), assessment: assessInfo(state.assessments.find((x) => x.assessmentId === att.assessmentId)) }));
    },
    async skillBreakdown(attemptIds) {
      return attemptIds.flatMap((id) => skillScoresOf(state.attempts.find((x) => x.attemptId === id)).map((r) => ({ attemptId: id, ...r })));
    },
    async publishedAssessmentsOfClass(classId) {
      return state.assessments.filter((a) => a.classId === classId && a.status === 'published').sort((x, y) => x.assessmentId - y.assessmentId).map(assessInfo);
    },
    async rosterOfClass(classId) {
      return state.enrollments.filter((e) => e.classId === classId && VIEWING.includes(e.status))
        .map((e) => { const u = state.users.find((x) => x.userId === e.studentId); return { studentId: u.userId, fullName: u.fullName, email: u.email }; })
        .sort((x, y) => x.fullName.localeCompare(y.fullName) || x.studentId - y.studentId);
    },
    async publishedAssessmentsForStudent(studentId) {
      return state.assessments.filter((a) => {
        if (a.status !== 'published' || a.classId === null) return false;
        const cls = state.classes.find((c) => c.classId === a.classId);
        const course = state.courses.find((c) => c.courseId === cls.courseId);
        return cls.status !== 'archived' && course.status === 'published' && inRoster(a.classId, studentId);
      }).sort((x, y) => x.assessmentId - y.assessmentId).map((a) => ({ ...assessInfo(a), className: state.classes.find((c) => c.classId === a.classId).name }));
    },
  };

  // ---------------------------------------------------------------------------------------------
  // Thảo luận lớp (M11). Mô phỏng ngữ nghĩa SQL thật: trả lời chỉ chèn được khi bài `open` (nguyên tử), sửa nội dung chỉ khi `open`.
  // Bản giả lập xử lý tuần tự nên KHÔNG chứng minh được tính nguyên tử: phần đó có test riêng trên MySQL thật.
  // ---------------------------------------------------------------------------------------------
  const authorOf = (id) => { const u = state.users.find((x) => x.userId === id); return { authorName: u.fullName, authorRole: u.roleCode }; };
  const visibleReplies = (threadId) => state.replies.filter((r) => r.threadId === threadId && r.status === 'visible');
  const threadRow = (t) => {
    const vis = visibleReplies(t.threadId);
    const last = vis.reduce((m, r) => (r.createdAt > m ? r.createdAt : m), t.createdAt);
    return { ...t, ...authorOf(t.authorId), preview: Array.from(t.body).slice(0, 200).join(''), replyCount: vis.length, lastActivityAt: last };
  };
  const replyRow = (r) => ({ ...r, ...authorOf(r.authorId) });
  const discussionRepo = {
    async findThread(threadId) { const t = state.threads.find((x) => x.threadId === threadId); return t ? threadRow(t) : null; },
    async listThreads({ classId, includeHidden, status, keyword, authorId, page, pageSize }) {
      // Giả lập LIKE '%kw%' không phân biệt hoa/thường (collation mặc định của MySQL/MariaDB là _ci).
      const kw = keyword ? keyword.toLowerCase() : null;
      const rows = state.threads.filter((t) => t.classId === classId && (includeHidden || t.status !== 'hidden') && (!status || t.status === status)
        && (!authorId || t.authorId === authorId) && (!kw || t.title.toLowerCase().includes(kw) || t.body.toLowerCase().includes(kw)))
        .map(threadRow).sort((a, b) => (b.lastActivityAt - a.lastActivityAt) || (b.threadId - a.threadId));
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
    },
    async createThread({ classId, authorId, title, body, createdAt }) {
      const row = { threadId: ++state.seq.thread, classId, authorId, title, body, status: 'open', createdAt, updatedAt: createdAt };
      state.threads.push(row); return row.threadId;
    },
    async updateThreadContent({ threadId, title, body, updatedAt }) {
      const t = state.threads.find((x) => x.threadId === threadId);
      if (!t || t.status !== 'open') return false;
      if (title !== undefined) t.title = title;
      if (body !== undefined) t.body = body;
      t.updatedAt = updatedAt; return true;
    },
    async setThreadStatus(threadId, status) { state.threads.find((x) => x.threadId === threadId).status = status; },
    async listReplies({ threadId, includeHidden, page, pageSize }) {
      const rows = state.replies.filter((r) => r.threadId === threadId && (includeHidden || r.status === 'visible'))
        .sort((a, b) => (a.createdAt - b.createdAt) || (a.replyId - b.replyId)).map(replyRow);
      return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
    },
    async findReply(replyId) { const r = state.replies.find((x) => x.replyId === replyId); return r ? replyRow(r) : null; },
    async addReply({ threadId, authorId, body, createdAt }) {
      const t = state.threads.find((x) => x.threadId === threadId);
      if (!t || t.status !== 'open') return null;
      const row = { replyId: ++state.seq.reply, threadId, authorId, body, status: 'visible', createdAt };
      state.replies.push(row); return row.replyId;
    },
    async setReplyStatus(replyId, status) { state.replies.find((x) => x.replyId === replyId).status = status; },
  };

  // Lịch sử import (M12): mô phỏng importJobRepository.
  const importJobRepo = {
    async create({ jobType, fileId, status, totalRows, successRows, report, createdBy, createdAt }) {
      const row = { jobId: ++state.seq.importJob, jobType, fileId, status, totalRows, successRows, report: deepClone(report ?? null), createdBy, createdAt };
      state.importJobs.push(row); return deepClone(row);
    },
    async findById(id) { return deepClone(state.importJobs.find((j) => j.jobId === id)) ?? null; },
    async list({ createdBy, jobType, page: p, pageSize }) {
      const rows = state.importJobs.filter((j) => (!createdBy || j.createdBy === createdBy) && (!jobType || j.jobType === jobType)).sort((a, b) => b.jobId - a.jobId).map((r) => deepClone(r));
      return page(rows, p, pageSize);
    },
  };

  return { state, repos: { assessmentRepo, attemptRepo, gradingRepo, qbRepo, userRepo, refreshTokenRepo, loginEventRepo, auditRepo, courseRepo, classRepo, enrollmentRepo, lessonRepo, progressRepo, fileRepo, analyticsRepo, discussionRepo, importJobRepo, studentImportRepo } };
}

const clone = (o) => (o ? { ...o } : null);

module.exports = { createMemoryRepos };
