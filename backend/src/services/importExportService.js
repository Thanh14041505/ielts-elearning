'use strict';
const { errors, AppError } = require('../utils/errors');
const { buildPagination } = require('../utils/pagination');
const { floorToSecond } = require('../modules/attempt/ordering');
const { readWorkbook, UnsafeXlsxError } = require('../modules/importExport/safeXlsx');
const { parseQuestionWorkbook, MAX_ERRORS } = require('../modules/importExport/questionExcel');
const { buildQuestionTemplate, buildQuestionExport, buildClassResults, buildStudentTemplate, buildStudentResults } = require('../modules/importExport/excelBuilders');
const { studentUsername, isInternalEmail } = require('../utils/studentIdentity');
const { parseStudentWorkbook } = require('../modules/importExport/studentExcel');
const { generateTemporaryPassword } = require('../utils/passwords');
const bcrypt = require('bcryptjs');

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;   // PRD 13.3: tệp import tối đa 5 MB (kích thước SAU NÉN; phần giải nén có trần riêng ở safeXlsx)
const MAX_EXPORT_ROWS = 5000;               // xuất quá nhiều thì yêu cầu lọc bớt, tránh dựng tệp khổng lồ trong RAM
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const isoDate = (d) => d.toISOString().slice(0, 10);
const toPublicJob = (j, { withErrors = true } = {}) => {
  const rep = j.report ?? { errors: [], totalErrors: 0, summary: null };
  return {
    id: j.jobId, type: j.jobType, status: j.status, fileId: j.fileId, totalRows: j.totalRows, successRows: j.successRows,
    errorCount: rep.totalErrors, summary: rep.summary ?? null, ...(withErrors ? { errors: rep.errors } : {}), createdBy: j.createdBy,
    createdAt: j.createdAt instanceof Date ? j.createdAt.toISOString() : j.createdAt,
  };
};

/**
 * Import / Export Excel (M12). Phần dùng chung: tệp import đi qua file service (purpose = "import", kiểm tra nội dung thật),
 * rồi mới được tham chiếu bằng `fileId` ở đây.
 *
 * Quy tắc cốt lõi (PRD mục 12 R4): kiểm tra TOÀN BỘ tệp trước khi ghi; báo lỗi theo dòng/cột; một transaction ("tất cả hoặc không gì cả");
 * ghi `import_jobs`; công thức Excel không được thực thi; giới hạn 5 MB / 2000 dòng; xuất có chống chèn công thức.
 */
// Mật khẩu tạm là chuỗi ngẫu nhiên ~80 bit entropy nên không cần bcrypt cost cao như mật khẩu người dùng tự đặt (không brute-force được).
// Dùng cost thấp (tối đa 8, ~30 ms/mật khẩu) để import hàng trăm học viên không giữ máy chủ hàng chục giây; người dùng đổi mật khẩu thì hash mới theo cost cấu hình.
const TEMP_PASSWORD_MAX_ROUNDS = 8;

function createImportExportService({ importJobRepo, studentImportRepo, qbRepo, fileRepo, storage, auditRepo, analyticsService, bcryptRounds = 12, now = () => new Date() }) {
  const stamp = () => floorToSecond(now());
  const fileError = (message) => errors.validation([{ in: 'body', field: 'fileId', message }]);

  async function loadImportFile(actor, fileId) {
    const file = await fileRepo.findById(fileId);
    if (!file || file.status !== 'ready') throw errors.notFound('File not found.');
    // Chỉ tệp do CHÍNH MÌNH tải lên (Admin: bất kỳ). Người khác nhận 404 để không dò được tệp nào tồn tại.
    if (actor.role !== 'admin' && file.uploadedBy !== actor.userId) throw errors.notFound('File not found.');
    if (file.purpose !== 'import' || file.extension !== 'xlsx') throw fileError('The file must be an .xlsx uploaded with purpose "import".');
    if (file.sizeBytes > MAX_IMPORT_BYTES) throw errors.fileTooLarge(`Import files can be at most ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`);
    return file;
  }

  // Tra chủ đề theo slug hoặc tên (không phân biệt hoa/thường, bỏ khoảng trắng thừa).
  async function topicResolver() {
    const topics = await qbRepo.listTopics();
    const n = (s) => String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const map = new Map();
    for (const t of topics) { map.set(n(t.slug), t.topicId); map.set(n(t.name), t.topicId); }
    return (text) => map.get(n(text));
  }

  const send = (buffer, name) => ({ buffer, filename: name, contentType: XLSX_MIME });

  return {
    XLSX_MIME,

    /**
     * Import câu hỏi từ Excel. dryRun=true: kiểm tra đầy đủ (kể cả quyền sở hữu/đụng độ với dữ liệu hiện có) nhưng KHÔNG ghi và KHÔNG tạo job.
     * Trả { dryRun, valid, ... } khi dryRun; job (201) khi thành công; ném 422 (kèm lỗi theo dòng, đã ghi job `failed`) khi có lỗi.
     */
    async importQuestions(actor, { fileId, status, dryRun }, requestId) {
      const file = await loadImportFile(actor, fileId);
      const buf = await storage.read(file.storageKey, { maxBytes: MAX_IMPORT_BYTES });
      if (!buf) throw errors.notFound('The file content is no longer available.');
      let sheets;
      try { sheets = await readWorkbook(buf); } catch (err) {
        if (err instanceof UnsafeXlsxError) throw fileError(err.message);
        throw err;
      }

      const parsed = parseQuestionWorkbook(sheets, { resolveTopic: await topicResolver() });
      let allErrors = parsed.errors; let counts = null;
      // Giai đoạn DB (quyền sở hữu, đụng độ mã, vị trí trong nhóm) chỉ chạy khi giai đoạn đọc tệp đã sạch.
      if (!allErrors.length) {
        const r = await qbRepo.importQuestionBatch({ actor: { userId: actor.userId, isAdmin: actor.role === 'admin' }, status, groups: parsed.groups, questions: parsed.questions, dryRun });
        allErrors = r.errors; counts = r.counts;
      }
      const totalErrors = allErrors.length;
      const shown = allErrors.slice(0, MAX_ERRORS);

      if (dryRun) {
        return { dryRun: true, valid: totalErrors === 0, totalRows: parsed.totalRows, errorCount: totalErrors, errors: shown, summary: totalErrors ? null : counts };
      }
      if (totalErrors) {
        const job = await importJobRepo.create({ jobType: 'questions', fileId, status: 'failed', totalRows: parsed.totalRows, successRows: 0, report: { errors: shown, totalErrors, summary: null }, createdBy: actor.userId, createdAt: stamp() });
        await auditRepo.record({ actorId: actor.userId, action: 'import.questions', entityType: 'import_job', entityId: job.jobId, details: { status: 'failed', errors: totalErrors, totalRows: parsed.totalRows }, requestId });
        throw new AppError(422, 'IMPORT_FAILED', `Import failed with ${totalErrors} error(s); nothing was saved (job #${job.jobId}).`,
          shown.map((e) => ({ in: 'file', sheet: e.sheet, row: e.row, field: e.field, message: e.message })));
      }
      const successRows = counts.groupsCreated + counts.groupsUpdated + counts.questionsCreated + counts.questionsUpdated;
      const job = await importJobRepo.create({ jobType: 'questions', fileId, status: 'completed', totalRows: parsed.totalRows, successRows, report: { errors: [], totalErrors: 0, summary: counts }, createdBy: actor.userId, createdAt: stamp() });
      // Audit chỉ ghi số liệu (không ghi nội dung/đáp án).
      await auditRepo.record({ actorId: actor.userId, action: 'import.questions', entityType: 'import_job', entityId: job.jobId, details: { status: 'completed', ...counts, newItemsStatus: status }, requestId });
      return toPublicJob(job);
    },

    /**
     * Import học viên từ Excel (chỉ Admin; route đã chặn người khác). Hai lượt gọi repository:
     *  1) CHẠY THỬ (dryRun) để có kế hoạch + lỗi theo dòng mà CHƯA tốn thời gian băm mật khẩu;
     *  2) nếu sạch và không phải dryRun: sinh mật khẩu tạm cho các tài khoản MỚI, băm, rồi ghi thật (transaction, đọc lại hiện trạng dưới khóa).
     * Mật khẩu tạm chỉ đi vào response này; không vào DB (chỉ hash), job, audit hay log.
     */
    async importStudents(actor, { fileId, dryRun }, requestId) {
      const file = await loadImportFile(actor, fileId);
      const buf = await storage.read(file.storageKey, { maxBytes: MAX_IMPORT_BYTES });
      if (!buf) throw errors.notFound('The file content is no longer available.');
      let sheets;
      try { sheets = await readWorkbook(buf, { studentWorkbook: true }); } catch (err) {
        if (err instanceof UnsafeXlsxError) throw fileError(err.message);
        throw err;
      }
      const parsed = parseStudentWorkbook(sheets);
      let allErrors = parsed.errors; let counts = null; let plan = null;
      if (!allErrors.length) {
        const trial = await studentImportRepo.importStudentBatch({ actorId: actor.userId, rows: parsed.rows, hashes: new Map(), enrolledAt: stamp(), dryRun: true });
        allErrors = trial.errors; counts = trial.counts; plan = trial;
      }
      const totalErrors = allErrors.length;
      const shown = allErrors.slice(0, MAX_ERRORS);

      if (dryRun) return { dryRun: true, valid: totalErrors === 0, totalRows: parsed.totalRows, errorCount: totalErrors, errors: shown, summary: totalErrors ? null : counts };
      if (totalErrors) {
        const job = await importJobRepo.create({ jobType: 'students', fileId, status: 'failed', totalRows: parsed.totalRows, successRows: 0, report: { errors: shown, totalErrors, summary: null }, createdBy: actor.userId, createdAt: stamp() });
        await auditRepo.record({ actorId: actor.userId, action: 'import.students', entityType: 'import_job', entityId: job.jobId, details: { status: 'failed', errors: totalErrors, totalRows: parsed.totalRows }, requestId });
        throw new AppError(422, 'IMPORT_FAILED', `Import failed with ${totalErrors} error(s); nothing was saved (job #${job.jobId}).`,
          shown.map((e) => ({ in: 'file', sheet: e.sheet, row: e.row, field: e.field, message: e.message })));
      }

      const passwords = new Map(); const hashes = new Map();
      const rounds = Math.min(bcryptRounds, TEMP_PASSWORD_MAX_ROUNDS);
      for (const op of plan.ops) {
        if (!op.create) continue;
        const pw = generateTemporaryPassword();
        passwords.set(op.email, pw);
        hashes.set(op.email, await bcrypt.hash(pw, rounds));
      }
      const real = await studentImportRepo.importStudentBatch({ actorId: actor.userId, rows: parsed.rows, hashes, enrolledAt: stamp(), dryRun: false });
      if (real.errors.length) {
        // Hiện trạng đổi giữa lượt chạy thử và lượt ghi thật (vd lớp vừa đầy): không ghi gì, báo như lỗi import thường.
        const shownReal = real.errors.slice(0, MAX_ERRORS);
        const job = await importJobRepo.create({ jobType: 'students', fileId, status: 'failed', totalRows: parsed.totalRows, successRows: 0, report: { errors: shownReal, totalErrors: real.errors.length, summary: null }, createdBy: actor.userId, createdAt: stamp() });
        await auditRepo.record({ actorId: actor.userId, action: 'import.students', entityType: 'import_job', entityId: job.jobId, details: { status: 'failed', errors: real.errors.length, totalRows: parsed.totalRows }, requestId });
        throw new AppError(422, 'IMPORT_FAILED', `Import failed with ${real.errors.length} error(s); nothing was saved (job #${job.jobId}).`,
          shownReal.map((e) => ({ in: 'file', sheet: e.sheet, row: e.row, field: e.field, message: e.message })));
      }
      const c = real.counts;
      const job = await importJobRepo.create({ jobType: 'students', fileId, status: 'completed', totalRows: parsed.totalRows, successRows: c.usersCreated + c.usersExisting, report: { errors: [], totalErrors: 0, summary: c }, createdBy: actor.userId, createdAt: stamp() });
      // Audit chỉ ghi SỐ LIỆU: không ghi email, mật khẩu hay hash.
      await auditRepo.record({ actorId: actor.userId, action: 'import.students', entityType: 'import_job', entityId: job.jobId, details: { status: 'completed', ...c }, requestId });
      const accounts = real.ops.map((op) => ({
        row: op.ref.row, email: op.email, fullName: op.fullName, classCode: op.classCode, userId: op.userId,
        username: studentUsername(op.userId), hasContactEmail: !isInternalEmail(op.email),
        dateOfBirth: op.dateOfBirth, placeOfBirth: op.placeOfBirth, ...op.source,
        created: op.create, enrollment: op.enroll, temporaryPassword: op.create ? passwords.get(op.email) : null,
      }));
      return { job: toPublicJob(job), accounts, format: parsed.format };
    },

    studentTemplate: async (format) => send(await buildStudentTemplate(format),
      format === 'input' ? 'student-import-input.xlsx' : 'student-import-template.xlsx'),
    // Tệp kết quả (kèm mật khẩu tạm) dựng từ dữ liệu vừa sinh; không lưu ở đâu.
    studentResultsFile: async (accounts, jobId, format) => send(await buildStudentResults(accounts, format), `student-import-${jobId}-results.xlsx`),

    // Lịch sử import: Admin thấy tất cả, người khác chỉ thấy của mình.
    async listJobs(actor, query) {
      const { rows, total } = await importJobRepo.list({ createdBy: actor.role === 'admin' ? null : actor.userId, jobType: query.type, page: query.page, pageSize: query.pageSize });
      return { items: rows.map((j) => toPublicJob(j, { withErrors: false })), pagination: buildPagination(query, total) };
    },
    // Job của người khác: 404 (không lộ sự tồn tại), trừ Admin.
    async getJob(actor, jobId) {
      const job = await importJobRepo.findById(jobId);
      if (!job || (actor.role !== 'admin' && job.createdBy !== actor.userId)) throw errors.notFound('Import job not found.');
      return toPublicJob(job);
    },

    async questionTemplate() { return send(await buildQuestionTemplate(), 'question-import-template.xlsx'); },

    /**
     * Xuất ngân hàng câu hỏi (kèm ĐÁP ÁN: chỉ staff, route đã chặn học viên). Cùng phạm vi nhìn thấy như danh sách:
     * giáo viên chỉ thấy mục đã publish của mọi người + mục của mình; Admin/Manager thấy tất cả.
     */
    async exportQuestions(actor, query, requestId) {
      const { mine, ...filters } = query;
      const scope = actor.role === 'teacher' ? { type: 'shared', userId: actor.userId } : { type: 'all' };
      const rows = await qbRepo.exportQuestions({ ...filters, scope, mineUserId: mine ? actor.userId : undefined, limit: MAX_EXPORT_ROWS });
      if (rows.length > MAX_EXPORT_ROWS) throw new AppError(422, 'EXPORT_TOO_LARGE', `More than ${MAX_EXPORT_ROWS} questions match; add filters (skillCode, type, status, topicId...) to narrow the export.`);
      const { buffer, counts } = await buildQuestionExport(rows);
      await auditRepo.record({ actorId: actor.userId, action: 'export.questions', entityType: 'question_bank', entityId: null, details: { ...counts, filters: Object.keys(filters) }, requestId });
      return send(buffer, `questions-${isoDate(now())}.xlsx`);
    },

    // Xuất kết quả lớp (IO-02): quyền do analyticsService kiểm tra (Admin/Manager/giáo viên của lớp).
    async exportClassResults(actor, classId, requestId) {
      const data = await analyticsService.classResultsExport(actor, classId);
      const buffer = await buildClassResults(data);
      await auditRepo.record({ actorId: actor.userId, action: 'export.class_results', entityType: 'class', entityId: classId, details: { students: data.students.length, assessments: data.assessments.length }, requestId });
      const code = String(data.class.code ?? classId).replace(/[^A-Za-z0-9_-]+/g, '-');
      return send(buffer, `class-${code}-results-${isoDate(now())}.xlsx`);
    },
  };
}

module.exports = { createImportExportService, MAX_IMPORT_BYTES, MAX_EXPORT_ROWS, XLSX_MIME };
