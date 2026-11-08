'use strict';
const { z } = require('zod');
const { idParam } = require('./commonValidators');
const { paginationQuery } = require('../utils/pagination');

const courseStatus = z.enum(['draft', 'published', 'archived']);
const classStatus = z.enum(['planned', 'active', 'completed', 'archived']);

// Mã khóa học/lớp: chữ, số, gạch ngang/dưới; chuẩn hóa IN HOA để tránh trùng "ielts-a1" và "IELTS-A1".
const code = z.string().trim().toUpperCase().min(2).max(40).regex(/^[A-Z0-9][A-Z0-9_-]*$/, 'Chỉ gồm chữ, số, "-" và "_"');
const text = (max) => z.string().trim().max(max);

// Ngày dạng YYYY-MM-DD và phải là ngày có thật (chặn 2026-02-31).
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng YYYY-MM-DD').refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Ngày không hợp lệ');

const atLeastOne = (b) => Object.keys(b).length > 0;

// ----- Courses -----
const courseList = { query: z.object({ ...paginationQuery, status: courseStatus.optional(), q: text(100).optional() }) };
const courseCreate = {
  body: z.object({
    code, title: text(200).min(1), description: text(10000).optional(), levelLabel: text(80).optional(),
    status: courseStatus.default('draft'),
  }).strict(),
};
const courseGet = { params: idParam('courseId') };
const courseUpdate = {
  params: idParam('courseId'),
  body: z.object({
    title: text(200).min(1).optional(), description: text(10000).nullable().optional(),
    levelLabel: text(80).nullable().optional(), status: courseStatus.optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};

// ----- Classes -----
const classList = {
  query: z.object({ ...paginationQuery, status: classStatus.optional(), courseId: z.coerce.number().int().positive().optional(), q: text(100).optional() }),
};
const dateOrder = (b) => !(b.startDate && b.endDate) || b.endDate >= b.startDate;
const classCreate = {
  body: z.object({
    courseId: z.number().int().positive(), code, name: text(200).min(1), description: text(10000).optional(),
    scheduleText: text(500).optional(), startDate: dateOnly.optional(), endDate: dateOnly.optional(),
    capacity: z.number().int().min(1).max(10000).optional(), status: classStatus.default('planned'),
  }).strict().refine(dateOrder, { message: 'endDate must not be before startDate', path: ['endDate'] }),
};
const classGet = { params: idParam('classId') };
const classUpdate = {
  params: idParam('classId'),
  body: z.object({
    name: text(200).min(1).optional(), description: text(10000).nullable().optional(), scheduleText: text(500).nullable().optional(),
    startDate: dateOnly.nullable().optional(), endDate: dateOnly.nullable().optional(),
    capacity: z.number().int().min(1).max(10000).nullable().optional(), status: classStatus.optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};
const assignTeacher = { params: idParam('classId'), body: z.object({ teacherId: z.number().int().positive() }).strict() };
const removeTeacher = { params: z.object({ classId: z.coerce.number().int().positive(), teacherId: z.coerce.number().int().positive() }) };

// ----- Enrollments -----
const enrollmentList = {
  params: idParam('classId'),
  query: z.object({ ...paginationQuery, status: z.enum(['active', 'withdrawn', 'completed']).optional() }),
};
const enroll = { params: idParam('classId'), body: z.object({ studentId: z.number().int().positive() }).strict() };
const enrollmentStatus = {
  params: z.object({ classId: z.coerce.number().int().positive(), enrollmentId: z.coerce.number().int().positive() }),
  body: z.object({ status: z.enum(['withdrawn', 'completed']) }).strict(),
};

// ----- Lessons -----
const lessonStatus = z.enum(['draft', 'published', 'archived']);
const lessonList = { params: idParam('courseId') };
const lessonCreate = {
  params: idParam('courseId'),
  body: z.object({
    title: text(200).min(1), description: text(5000).optional(), content: text(200000).optional(),
    position: z.number().int().min(0).optional(), estimatedMinutes: z.number().int().min(1).max(1000).optional(),
    status: lessonStatus.default('draft'),
  }).strict(),
};
const lessonGet = { params: idParam('lessonId') };
const lessonUpdate = {
  params: idParam('lessonId'),
  body: z.object({
    title: text(200).min(1).optional(), description: text(5000).nullable().optional(), content: text(200000).nullable().optional(),
    position: z.number().int().min(0).optional(), estimatedMinutes: z.number().int().min(1).max(1000).nullable().optional(),
    status: lessonStatus.optional(),
  }).strict().refine(atLeastOne, 'Cần ít nhất một field để cập nhật'),
};

// URL tài nguyên CHỈ nhận http/https: chặn "javascript:", "data:", "file:" (nguy cơ XSS khi FE render link).
const safeUrl = z.string().trim().max(2000).refine((v) => {
  try { return ['http:', 'https:'].includes(new URL(v).protocol); } catch { return false; }
}, 'URL phải bắt đầu bằng http:// hoặc https://');
const resourceCreate = {
  params: idParam('lessonId'),
  // Đúng một nguồn: externalUrl (link ngoài) HOẶC fileId (tệp đã tải lên qua POST /files). Loại 'link' chỉ nhận URL.
  body: z.object({
    type: z.enum(['video', 'audio', 'document', 'link']), title: text(200).min(1),
    externalUrl: safeUrl.optional(), fileId: z.number().int().positive().optional(),
  }).strict()
    .refine((b) => (b.externalUrl === undefined) !== (b.fileId === undefined), { message: 'Provide exactly one of externalUrl or fileId', path: ['externalUrl'] })
    .refine((b) => b.type !== 'link' || b.fileId === undefined, { message: 'A "link" resource cannot use fileId', path: ['fileId'] }),
};
const resourceDelete = { params: z.object({ lessonId: z.coerce.number().int().positive(), resourceId: z.coerce.number().int().positive() }) };

// ----- Progress -----
// 'not_started' là trạng thái ngầm định (chưa có bản ghi), không cho client đặt lại.
const progressUpdate = {
  params: idParam('lessonId'),
  body: z.object({
    status: z.enum(['in_progress', 'completed']), lastPositionSeconds: z.number().int().min(0).max(86400 * 7).optional(),
    classId: z.number().int().positive().optional(),
  }).strict(),
};
const classProgress = { params: idParam('classId') };

module.exports = {
  courseList, courseCreate, courseGet, courseUpdate, classList, classCreate, classGet, classUpdate, assignTeacher, removeTeacher,
  enrollmentList, enroll, enrollmentStatus, lessonList, lessonCreate, lessonGet, lessonUpdate, resourceCreate, resourceDelete,
  progressUpdate, classProgress,
};
