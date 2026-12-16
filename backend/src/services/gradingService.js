'use strict';
const { errors } = require('../utils/errors');
const { buildPagination } = require('../utils/pagination');
const { countWords } = require('../modules/questionBank/questionSchemas');
const { isManualType, isFileType } = require('../modules/questionBank/questionTypes');
const { validateRubricScores, computeManualScore } = require('../modules/grading/rubrics');

const FINISHED = new Set(['submitted', 'auto_submitted', 'graded']);
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

/**
 * Chấm tay (M9b): hàng đợi, xem một bài để chấm, nhập điểm theo rubric + nhận xét. Các quy tắc ĐÃ CHỐT:
 *  - Ai chấm được: giáo viên ĐƯỢC PHÂN CÔNG lớp của đề + Admin. Manager chỉ XEM (hàng đợi và bài), không chấm.
 *    Đề luyện tập công khai (không thuộc lớp nào) chỉ Admin chấm vì không có giáo viên phụ trách.
 *  - Điểm theo rubric trong SNAPSHOT của đề (4 tiêu chí IELTS Writing, 0-9, bước 0,5); điểm câu = trung bình tiêu chí quy theo `points`.
 *  - Được CHẤM LẠI bất kỳ lúc nào: ghi người chấm + thời điểm, audit ghi điểm trước/sau (không ghi nội dung bài viết hay nhận xét).
 *    Nếu kết quả đã công bố cho học viên thì điểm học viên thấy đổi theo.
 *  - Khi mọi câu chấm tay của lượt đã chấm xong: lượt chuyển `graded` và chính sách công bố `after_grading` mới mở kết quả.
 *  - Bài bỏ trống không vào hàng đợi (0 điểm ngay lúc chốt, xem autoGrade.js). Với Speaking (file_submission, M9c) "bài" là các tệp
 *    ghi âm/video học viên nộp; giáo viên tải về bằng POST /files/:id/access-url (quyền theo lớp: fileService.canAccess).
 *  - Giáo viên có thể đính kèm tệp NHẬN XÉT (tối đa 3 tệp/câu) vào câu đã nộp; học viên chỉ tải được khi kết quả đã công bố.
 * Mọi thay đổi chạy trong transaction có khóa dòng lượt (xem gradingRepository.saveGrade).
 */
function createGradingService({ gradingRepo, classRepo, auditRepo, fileRepo, now = () => new Date() }) {
  const forbidden = () => errors.forbidden();

  // Được XEM bài của lớp này không? admin/manager: mọi bài; teacher: chỉ lớp mình được phân công.
  async function canView(actor, ctx) {
    if (actor.role === 'admin' || actor.role === 'manager') return true;
    return actor.role === 'teacher' && ctx.assessment.classId != null && classRepo.isTeacherOfClass(actor.userId, ctx.assessment.classId);
  }
  // Được CHẤM không? Như canView nhưng KHÔNG gồm manager.
  async function canGrade(actor, ctx) { return actor.role !== 'manager' && canView(actor, ctx); }

  const questionView = (item) => ({
    assessmentQuestionId: item.assessmentQuestionId, type: item.type, prompt: item.content?.prompt ?? null,
    minWords: item.content?.minWords ?? null, maxWords: item.content?.maxWords ?? null, maxScore: item.points,
  });

  // Nhận xét chung của lượt hiện ở màn chấm (staff) để giáo viên sửa cùng lúc với chấm từng câu.
  function gradingView(answer, feedbackFiles = []) {
    return {
      feedbackFiles,
      status: answer.gradingStatus, rubricScores: answer.rubricScores ?? null, score: answer.finalScore, feedback: answer.feedback ?? null,
      gradedBy: answer.gradedBy ? { id: answer.gradedBy, fullName: answer.gradedByName ?? null } : null, gradedAt: iso(answer.gradedAt),
    };
  }

  async function detailView(actor, ctx) {
    const text = ctx.answer.answer;
    return {
      answerId: ctx.answer.answerId, attemptId: ctx.attempt.attemptId, attemptNo: ctx.attempt.attemptNo, attemptStatus: ctx.attempt.status, submittedAt: iso(ctx.attempt.submittedAt),
      student: { id: ctx.student.userId, fullName: ctx.student.fullName }, assessment: { id: ctx.assessment.assessmentId, title: ctx.assessment.title },
      class: ctx.cls ? { id: ctx.cls.classId, name: ctx.cls.name } : null,
      question: { ...questionView(ctx.item), explanation: ctx.item.explanation ?? null, rubric: ctx.item.rubric },
      // essay: văn bản + số từ. file_submission: `files` là các tệp ghi âm/video học viên nộp (text = null).
      answer: { text, wordCount: text ? countWords(text) : 0, savedAt: iso(ctx.answer.savedAt), files: ctx.files ?? [] },
      grading: gradingView(ctx.answer, ctx.feedbackFiles ?? []),
      attemptOverallFeedback: ctx.attempt.overallFeedback ?? null,
      // [FE] Điểm của cả lượt: objectiveScore = phần tự chấm (trắc nghiệm...), teacherScore = phần giáo viên ĐÃ chấm tới lúc này,
      // totalScore = hai phần cộng dồn (chỉ là điểm cuối khi lượt đã `graded`), maxScore = tổng điểm tối đa. Chỉ để HIỂN THỊ:
      // BE tự tính, không có ô nhập tay (PRD 13.6 mục 1). Giá trị chưa có thì null.
      attemptScores: {
        objectiveScore: ctx.attempt.objectiveScore ?? null, teacherScore: ctx.attempt.teacherScore ?? null,
        totalScore: ctx.attempt.totalScore ?? null, maxScore: ctx.attempt.maxScore ?? null,
      },
      canGrade: await canGrade(actor, ctx),
    };
  }

  async function loadForStaff(actor, answerId, { needGrade }) {
    const ctx = await gradingRepo.findAnswerContext(answerId);
    // Câu không phải dạng chấm tay (vd câu trắc nghiệm) không phải đối tượng của API chấm: coi như không tìm thấy.
    if (!ctx || !isManualType(ctx.item.type)) throw errors.notFound('Answer not found.');
    if (!(needGrade ? await canGrade(actor, ctx) : await canView(actor, ctx))) throw forbidden();
    return ctx;
  }

  return {
    /**
     * Nhận xét chung cho CẢ LƯỢT (tối đa 2000 ký tự; null hoặc rỗng = xóa). Chỉ ghi cho lượt ĐÃ NỘP. Cùng quyền với chấm điểm
     * (Admin + giáo viên của lớp; Manager 403). Không đụng tới điểm hay trạng thái chấm. Học viên chỉ thấy khi kết quả đã công bố.
     * Audit chỉ ghi "đã đổi/đã xóa", không ghi nội dung (cùng nguyên tắc với nhận xét từng câu).
     */
    async setOverallFeedback(actor, attemptId, { overallFeedback }, requestId) {
      const ctx = await gradingRepo.findAttemptForFeedback(attemptId);
      if (!ctx) throw errors.notFound('Attempt not found.');
      if (!(await canGrade(actor, ctx))) throw forbidden();
      if (!FINISHED.has(ctx.status)) throw errors.conflict('The attempt has not been submitted yet.', 'ATTEMPT_NOT_SUBMITTED');
      const text = overallFeedback?.trim() ? overallFeedback.trim() : null;
      await gradingRepo.setOverallFeedback(attemptId, text);
      await auditRepo.record({ actorId: actor.userId, action: text === null ? 'grading.overall_feedback_clear' : 'grading.overall_feedback_set', entityType: 'attempt', entityId: attemptId, details: {}, requestId });
      return { attemptId, overallFeedback: text };
    },

    // Hàng đợi chấm: mặc định bài chờ chấm, cũ nhất trước. Teacher chỉ thấy lớp mình; Admin/Manager thấy tất cả.
    async queue(actor, query) {
      const { rows, total } = await gradingRepo.listQueue({ scope: { role: actor.role, userId: actor.userId }, ...query });
      const items = rows.map((r) => ({
        answerId: r.answerId, attemptId: r.attemptId, attemptNo: r.attemptNo, submittedAt: iso(r.submittedAt), gradingStatus: r.gradingStatus, score: r.finalScore, gradedAt: iso(r.gradedAt),
        student: { id: r.student.userId, fullName: r.student.fullName }, assessment: { id: r.assessment.assessmentId, title: r.assessment.title },
        class: r.cls ? { id: r.cls.classId, name: r.cls.name } : null, question: questionView(r.item),
        // Tiến độ chấm của CẢ LƯỢT chứa câu này (để màn hình hiển thị "đã chấm x/y câu" mà không phải gọi từng câu).
        attempt: r.attemptProgress,
        // essay: số từ; file_submission: số tệp đã nộp (hàng đợi không chứa nội dung bài, chỉ số lượng).
        ...(isFileType(r.item.type) ? { fileCount: r.fileCount ?? 0 } : { wordCount: r.answer ? countWords(r.answer) : 0 }),
      }));
      return { items, pagination: buildPagination(query, total) };
    },

    async getAnswer(actor, answerId) {
      return detailView(actor, await loadForStaff(actor, answerId, { needGrade: false }));
    },

    /**
     * Đính kèm / gỡ tệp NHẬN XÉT của giáo viên vào một câu trả lời (M9c). Quyền như chấm (Admin + giáo viên của lớp; Manager 403).
     * Tệp phải do chính người đính kèm tải lên với mục đích "feedback" (Admin được dùng tệp của giáo viên khác); tối đa 3 tệp/câu.
     * Chỉ gắn được vào câu của lượt ĐÃ nộp. Học viên chỉ tải được tệp này khi kết quả đã được công bố (fileService.canAccess).
     */
    async attachFeedbackFile(actor, answerId, fileId, requestId) {
      const ctx = await loadForStaff(actor, answerId, { needGrade: true });
      const file = await fileRepo.findById(fileId);
      if (!file || file.status !== 'ready' || (actor.role !== 'admin' && file.uploadedBy !== actor.userId)) throw errors.notFound('File not found.');
      if (file.purpose !== 'feedback') throw errors.validation([{ in: 'path', field: 'fileId', message: 'Only files uploaded with purpose "feedback" can be attached as feedback.' }]);
      const saved = await gradingRepo.attachFeedbackFile({
        answerId, fileId, maxFiles: 3,
        guard: ({ attempt }) => (!FINISHED.has(attempt.status) ? 'attempt_not_submitted' : null),
      });
      if (!saved.ok) {
        if (saved.reason === 'not_found') throw errors.notFound('Answer not found.');
        if (saved.reason === 'limit') throw errors.conflict('A question can have at most 3 feedback files.', 'FEEDBACK_FILE_LIMIT');
        throw errors.conflict('The attempt has not been submitted yet.', 'ATTEMPT_NOT_SUBMITTED');
      }
      await auditRepo.record({ actorId: actor.userId, action: 'grading.feedback_file_attach', entityType: 'attempt_answer', entityId: answerId, details: { attemptId: ctx.attempt.attemptId, fileId }, requestId });
      return detailView(actor, await gradingRepo.findAnswerContext(answerId));
    },

    async detachFeedbackFile(actor, answerId, fileId, requestId) {
      const ctx = await loadForStaff(actor, answerId, { needGrade: true });
      await gradingRepo.detachFeedbackFile({ answerId, fileId });
      await auditRepo.record({ actorId: actor.userId, action: 'grading.feedback_file_detach', entityType: 'attempt_answer', entityId: answerId, details: { attemptId: ctx.attempt.attemptId, fileId }, requestId });
      return detailView(actor, await gradingRepo.findAnswerContext(answerId));
    },

    /**
     * Chấm (hoặc chấm lại) một câu. Body đã qua validator: { rubricScores, feedback? }.
     * Thứ tự kiểm tra: tồn tại (404) -> quyền chấm (403) -> điểm theo rubric (422) -> trạng thái lượt/câu trong transaction (409).
     */
    async grade(actor, answerId, input, requestId) {
      const ctx = await loadForStaff(actor, answerId, { needGrade: true });
      const rubric = ctx.item.rubric;
      if (!rubric) throw errors.conflict('This question has no rubric to grade with.', 'RUBRIC_MISSING');
      const checked = validateRubricScores(rubric, input.rubricScores);
      if (!checked.ok) throw errors.validation(checked.issues.map((i) => ({ in: 'body', field: i.field, message: i.message })));
      const feedback = input.feedback?.trim() ? input.feedback.trim() : null;
      const manualScore = computeManualScore(rubric, checked.scores, ctx.item.points);

      const saved = await gradingRepo.saveGrade({
        answerId, graderId: actor.userId, gradedAt: now(), grade: { manualScore, rubricScores: checked.scores, feedback },
        guard: ({ attempt, answer }) => (!FINISHED.has(attempt.status) ? 'attempt_not_submitted' : !isManualType(answer.type) ? 'not_manual' : answer.gradingStatus === 'not_required' ? 'no_answer' : null),
      });
      if (!saved.ok) {
        if (saved.reason === 'not_found') throw errors.notFound('Answer not found.');
        const messages = { attempt_not_submitted: 'The attempt has not been submitted yet.', not_manual: 'This question is not graded by a teacher.', no_answer: 'The student left this question blank, so there is nothing to grade.' };
        throw errors.conflict(messages[saved.reason] ?? 'This answer cannot be graded.', saved.reason === 'attempt_not_submitted' ? 'ATTEMPT_NOT_SUBMITTED' : 'NOT_GRADABLE');
      }
      // Audit: điểm trước/sau và có phải chấm lại không. KHÔNG ghi nội dung bài viết hay nhận xét (dữ liệu riêng tư của học viên).
      await auditRepo.record({
        actorId: actor.userId, action: 'grading.grade', entityType: 'attempt_answer', entityId: answerId,
        details: { attemptId: ctx.attempt.attemptId, assessmentId: ctx.assessment.assessmentId, score: manualScore, previousScore: saved.previous.finalScore, regrade: saved.previous.gradingStatus === 'graded' },
        requestId,
      });
      return detailView(actor, await gradingRepo.findAnswerContext(answerId));
    },
  };
}

module.exports = { createGradingService };
