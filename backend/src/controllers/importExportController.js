'use strict';
const contentDisposition = require('content-disposition');
const { asyncHandler: h } = require('../utils/asyncHandler');

// Gửi một tệp xlsx dựng sẵn trong bộ nhớ. Tên tệp do HỆ THỐNG đặt (không lấy từ người dùng); nosniff + no-store vì có thể chứa đáp án/điểm.
function sendXlsx(res, { buffer, filename, contentType }, extra = {}) {
  res.set({ ...extra,
    'Content-Type': contentType, 'Content-Disposition': contentDisposition(filename, { type: 'attachment' }), 'Content-Length': buffer.length,
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
  });
  res.end(buffer);
}

function createImportExportController({ importExportService: s }) {
  return {
    importQuestions: h(async (req, res) => {
      const result = await s.importQuestions(req.auth, req.body, req.id);
      // dryRun: chỉ báo cáo (200); thật: đã tạo job (201). Có lỗi thì service ném 422.
      res.status(req.body.dryRun ? 200 : 201).json({ data: result });
    }),
    importStudents: h(async (req, res) => {
      const result = await s.importStudents(req.auth, req.body, req.id);
      // Response có thể chứa MẬT KHẨU TẠM: cấm cache (sendXlsx cũng đặt no-store).
      res.set('Cache-Control', 'private, no-store');
      if (req.body.dryRun) return res.status(200).json({ data: result });
      if (req.body.responseFormat === 'xlsx') {
        return sendXlsx(res.status(201), await s.studentResultsFile(result.accounts, result.job.id, result.format), { 'X-Import-Job-Id': String(result.job.id) });
      }
      return res.status(201).json({ data: { ...result.job, accounts: result.accounts } });
    }),
    studentTemplate: h(async (req, res) => sendXlsx(res, await s.studentTemplate(req.query.format))),
    listJobs: h(async (req, res) => { const { items, pagination } = await s.listJobs(req.auth, req.query); res.json({ data: items, pagination }); }),
    getJob: h(async (req, res) => res.json({ data: await s.getJob(req.auth, req.params.jobId) })),
    questionTemplate: h(async (req, res) => sendXlsx(res, await s.questionTemplate())),
    exportQuestions: h(async (req, res) => sendXlsx(res, await s.exportQuestions(req.auth, req.query, req.id))),
    exportClassResults: h(async (req, res) => sendXlsx(res, await s.exportClassResults(req.auth, req.params.classId, req.id))),
  };
}

module.exports = { createImportExportController };
