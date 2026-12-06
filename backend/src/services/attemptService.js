'use strict';
const crypto = require('node:crypto');
const { errors } = require('../utils/errors');
const { availability } = require('../modules/assessment/serializers');
const { computeDeadline, floorToSecond } = require('../modules/attempt/ordering');
const { toStudentAttempt, toAttemptSummary, remainingSeconds } = require('../modules/attempt/attemptView');
const { gradeAttempt } = require('../modules/grading/autoGrade');
const { resultReleaseState } = require('../modules/attempt/release');
const { toResultStatus, toReleasedResult, toAttemptListItem } = require('../modules/attempt/resultView');
const { buildPagination } = require('../utils/pagination');
const { isChoiceType, isTextType, isMultiSelectType, isManualType, isFileType } = require('../modules/questionBank/questionTypes');
const { countWords } = require('../modules/questionBank/questionSchemas');

/**
 * Làm bài có thời gian (M7). Các quy tắc ĐÃ CHỐT:
 *  - Mọi mốc thời gian do SERVER quyết định; đồng hồ trình duyệt chỉ để hiển thị. deadline = min(bắt đầu + thời lượng, closesAt).
 *  - Mỗi học viên một lượt in_progress mỗi đề; bắt đầu lại trả lượt đó (idempotent). Chỉ lượt đã chốt mới tính vào maxAttempts.
 *  - Autosave được trễ tối đa `graceSeconds` sau deadline (độ trễ mạng), sau đó bị từ chối.
 *  - Hết giờ mà không nộp: lượt được CHỐT khi có request chạm tới (lazy) hoặc khi lệnh quét định kỳ chạy.
 *    Trạng thái auto_submitted và submitted_at = deadline_at (không phải lúc request chạm tới) để thời gian làm bài không bị tính lố.
 *  - Thứ tự trộn cố định theo shuffle_seed của lượt (xem modules/attempt/ordering.js).
 *  - Làm bài (start/get/autosave/submit) KHÔNG bao giờ trả đáp án hay điểm.
 *  - Chấm tự động (M8) chạy TRONG transaction chốt lượt (cùng khóa), từ SNAPSHOT của đề: không có lượt đã nộp mà chưa có điểm.
 *  - Kết quả (điểm, đúng/sai, đáp án, giải thích) chỉ được trả khi đến thời điểm công bố theo releasePolicy (modules/attempt/release.js).
 */
function createAttemptService({ assessmentRepo, attemptRepo, classRepo, enrollmentRepo, auditRepo, fileRepo, graceSeconds = 5, now = () => new Date() }) {
  const invalid = (field, message) => errors.validation([{ in: 'body', field, message }]);
  const closedError = () => errors.conflict('This attempt is no longer accepting changes (it was submitted or time ran out).', 'ATTEMPT_CLOSED');
  const audit = (actorId, action, attempt, details, requestId) =>
    auditRepo.record({ actorId, action, entityType: 'attempt', entityId: attempt.attemptId, details: { assessmentId: attempt.assessmentId, ...details }, requestId });

  // Quá hạn THỰC SỰ = đã vượt deadline + thời gian ân hạn. Trong khoảng ân hạn lượt vẫn in_progress để nhận autosave/nộp muộn do trễ mạng.
  const pastGrace = (attempt, at) => attempt.deadlineAt != null && at.getTime() > new Date(attempt.deadlineAt).getTime() + graceSeconds * 1000;
  const autoDecision = (attempt) => ({ status: 'auto_submitted', submittedAt: new Date(attempt.deadlineAt) });

  // Chốt lượt đã quá hạn (lazy finalize). Quyết định được ra lại trên dòng đã khóa nên không đè lên một lần nộp vừa xảy ra song song.
  async function autoFinalizeIfExpired(attempt, at) {
    if (attempt.status !== 'in_progress' || !pastGrace(attempt, at)) return attempt;
    const r = await attemptRepo.finalize(attempt.attemptId, (locked) => (pastGrace(locked, at) ? autoDecision(locked) : null), gradeAttempt);
    if (r?.changed) await audit(null, 'attempt.auto_submit', r.attempt, { studentId: r.attempt.studentId, via: 'request' });
    return r?.attempt ?? attempt;
  }

  // Lượt chỉ thuộc về học viên đã tạo nó. Lượt của người khác trả 404 (không tiết lộ là có tồn tại).
  async function loadOwn(actor, attemptId) {
    const attempt = await attemptRepo.findById(attemptId);
    if (!attempt || attempt.studentId !== actor.userId) throw errors.notFound('Attempt not found.');
    return attempt;
  }

  async function view(attempt, at) {
    const [assessment, sections, items, answers, files] = await Promise.all([
      assessmentRepo.findById(attempt.assessmentId), assessmentRepo.listSections(attempt.assessmentId),
      assessmentRepo.listPublishedItems(attempt.assessmentId), attemptRepo.listAnswers(attempt.attemptId), attemptRepo.listAnswerFiles(attempt.attemptId),
    ]);
    return toStudentAttempt({ attempt, assessment, sections, items, answers, files, at });
  }

  // Kiểm tra câu trả lời theo dạng câu hỏi dựa trên SNAPSHOT. Trả giá trị đã chuẩn hóa để lưu (null = bỏ chọn/xóa câu trả lời).
  function normalizeAnswer(item, answer) {
    // Câu file_submission (Speaking) KHÔNG nhận văn bản: câu trả lời là tệp đính kèm, đi qua endpoint gắn tệp (attachFile). Từ chối cả `null`
    // để không tạo dòng câu trả lời rỗng ngoài luồng gắn tệp.
    if (isFileType(item.type)) throw invalid('answer', 'This question takes a recording file: upload it (POST /files, purpose "submission") and attach it with PUT /attempts/:id/answers/:assessmentQuestionId/files/:fileId.');
    if (answer === null) return null;
    const content = item.snapshot.content ?? {};
    // Chọn nhiều đáp án (M9d): câu trả lời là MẢNG giá trị. Chuẩn hóa về thứ tự lựa chọn của câu để mọi cách gửi cùng tập cho cùng một giá trị lưu
    // (so sánh/hiển thị ổn định); chọn QUÁ N bị chặn; chọn ít hơn N được phép (điểm một phần); mảng rỗng nghĩa là xóa câu trả lời.
    if (isMultiSelectType(item.type)) {
      if (!Array.isArray(answer)) throw invalid('answer', 'This question takes a list of option values (choose several).');
      if (new Set(answer).size !== answer.length) throw invalid('answer', 'The answer contains duplicate values.');
      const order = (content.options ?? []).map((o) => o.value);
      const unknown = answer.find((v) => !order.includes(v));
      if (unknown !== undefined) throw invalid('answer', 'Every selected value must be one of the option values of this question.');
      if (answer.length > content.selectCount) throw invalid('answer', `You can select at most ${content.selectCount} option(s) for this question.`);
      return answer.length === 0 ? null : order.filter((v) => answer.includes(v));
    }
    // Các dạng còn lại nhận CHUỖI: mảng gửi nhầm vào câu một đáp án phải bị từ chối rõ ràng (không để lọt xuống .trim() gây lỗi 500).
    if (typeof answer !== 'string') throw invalid('answer', 'This question takes a text answer, not a list.');
    // Họ "chọn đáp án" (multiple_choice, true_false_not_given, matching): phải đúng một giá trị trong lựa chọn của câu (từ snapshot).
    if (isChoiceType(item.type)) {
      if (!(content.options ?? []).some((o) => o.value === answer)) throw invalid('answer', 'The answer must be one of the option values of this question.');
      return answer;
    }
    // Họ "gõ chữ" (fill_blank, short_answer): chuỗi ngắn, cắt khoảng trắng hai đầu; chuỗi rỗng nghĩa là xóa câu trả lời.
    if (isTextType(item.type)) {
      const text = answer.trim();
      if (text.length > 300) throw invalid('answer', 'The answer is too long (max 300 characters).');
      return text === '' ? null : text; // số từ tối đa chỉ được áp dụng khi CHẤM (M8), không chặn lúc gõ
    }
    // essay (Writing, chấm tay): văn bản dài do học viên gõ. Giữ NGUYÊN văn (xuống dòng, khoảng trắng giữa chữ) vì giáo viên đọc đúng như học viên viết;
    // chỉ coi chuỗi toàn khoảng trắng là bỏ trống. Giới hạn 20.000 ký tự (~ 3.000 từ, rộng hơn nhiều so với Task 2) để chặn payload quá lớn.
    if (isManualType(item.type)) {
      if (answer.trim() === '') return null;
      if (answer.length > 20000) throw invalid('answer', 'The answer is too long (max 20000 characters).');
      return answer;
    }
    throw invalid('answer', 'This question type is not supported yet.');
  }

  // Lượt còn nhận thay đổi? (dùng chung cho autosave và gắn/gỡ tệp): đã nộp/chốt => 'closed'; quá deadline + ân hạn => 'expired'.
  const openGuard = (at) => (locked) => (locked.status !== 'in_progress' ? 'closed' : pastGrace(locked, at) ? 'expired' : null);

  // Nạp lượt (của chủ) và câu phải là file_submission trong đề đó; câu khác dạng => 422 chỉ rõ.
  async function loadFileQuestion(actor, attemptId, assessmentQuestionId) {
    const attempt = await loadOwn(actor, attemptId);
    const item = await assessmentRepo.findPublishedItem(attempt.assessmentId, assessmentQuestionId);
    if (!item) throw errors.notFound('Question not found in this attempt.');
    if (!isFileType(item.type)) throw errors.validation([{ in: 'path', field: 'assessmentQuestionId', message: 'This question does not take file attachments.' }]);
    return { attempt, item };
  }

  // Chuyển kết quả repo (gắn/gỡ tệp) thành response hoặc lỗi nghiệp vụ. Quá hạn: chốt lượt rồi mới từ chối (như autosave), để không có thay đổi nào lọt sau giờ.
  async function fileResult(done, at, assessmentQuestionId) {
    if (!done.ok) {
      if (done.reason === 'not_found') throw errors.notFound('Attempt not found.');
      if (done.reason === 'expired') await autoFinalizeIfExpired(done.attempt, at);
      if (done.reason === 'file_in_use') throw errors.conflict('This file is already attached to another answer.', 'FILE_ALREADY_USED');
      if (done.reason === 'limit') throw errors.conflict('You have reached the maximum number of files for this question.', 'FILE_LIMIT_REACHED');
      throw closedError();
    }
    return { assessmentQuestionId, files: done.files, status: 'in_progress', serverTime: at.toISOString(), remainingSeconds: remainingSeconds(done.attempt, at) };
  }

  return {
    /**
     * Bắt đầu làm bài (idempotent). Trả { attempt, created }: created=true => 201, false (trả lại lượt đang làm) => 200.
     * Thứ tự kiểm tra: đề đã publish (nháp/lưu trữ => 404) -> đúng lớp/công khai (403) -> cửa sổ mở/đóng (409) -> lượt dở/giới hạn lượt.
     */
    async start(actor, assessmentId, requestId) {
      const a = await assessmentRepo.findById(assessmentId);
      if (!a || a.status !== 'published') throw errors.notFound('Assessment not found.');
      if (!a.isPublicPractice) {
        const cls = await classRepo.findById(a.classId);
        if (!cls || cls.status === 'archived' || !(await enrollmentRepo.hasViewingEnrollment(a.classId, actor.userId))) throw errors.forbidden();
      }
      const at = now();
      const window = availability(a, at);
      if (window === 'not_open_yet') throw errors.conflict('This assessment is not open yet.', 'ASSESSMENT_NOT_OPEN');
      if (window === 'closed') throw errors.conflict('This assessment is closed.', 'ASSESSMENT_CLOSED');

      const sections = await assessmentRepo.listSections(assessmentId);
      let result;
      // Tối đa hai vòng: nếu lượt dở tìm được đã quá hạn thì chốt nó rồi thử tạo lượt mới (nếu còn lượt).
      for (let round = 0; round < 2; round += 1) {
        const startedAt = floorToSecond(at);
        result = await attemptRepo.start({
          assessmentId, studentId: actor.userId, startedAt, deadlineAt: computeDeadline(a, sections, startedAt),
          shuffleSeed: crypto.randomInt(1, 4294967296), maxAttempts: a.maxAttempts,
        });
        if (result.limitReached) throw errors.conflict('You have used all attempts for this assessment.', 'ATTEMPT_LIMIT_REACHED');
        if (!result.created && pastGrace(result.attempt, at)) { await autoFinalizeIfExpired(result.attempt, at); continue; }
        break;
      }
      if (result.created) await audit(actor.userId, 'attempt.start', result.attempt, { attemptNo: result.attempt.attemptNo }, requestId);
      return { attempt: await view(result.attempt, at), created: result.created };
    },

    // Tiếp tục làm bài / xem lại: câu hỏi (đúng thứ tự trộn), câu trả lời đã lưu, thời gian còn lại do server tính. Chạm vào lượt quá hạn sẽ chốt nó.
    async get(actor, attemptId) {
      const at = now();
      const attempt = await autoFinalizeIfExpired(await loadOwn(actor, attemptId), at);
      return view(attempt, at);
    },

    /**
     * Autosave một câu (upsert, an toàn khi retry). Từ chối 409 ATTEMPT_CLOSED nếu lượt đã nộp/hết giờ.
     * Quá deadline + ân hạn: lượt được chốt (auto_submitted) rồi mới từ chối, để không có câu trả lời nào lọt vào sau giờ.
     */
    async saveAnswer(actor, attemptId, assessmentQuestionId, answer) {
      const attempt = await loadOwn(actor, attemptId);
      const item = await assessmentRepo.findPublishedItem(attempt.assessmentId, assessmentQuestionId);
      if (!item) throw errors.notFound('Question not found in this attempt.');
      const normalized = normalizeAnswer(item, answer);
      const at = now();
      const saved = await attemptRepo.saveAnswer({
        attemptId, assessmentQuestionId, answer: normalized, savedAt: floorToSecond(at),
        guard: openGuard(at),
      });
      if (!saved.ok) {
        if (saved.reason === 'expired') await autoFinalizeIfExpired(saved.attempt, at);
        throw closedError();
      }
      // wordCount chỉ cho essay: để FE hiện bộ đếm từ chính xác theo cùng cách đếm mà giáo viên sẽ thấy (server là nguồn duy nhất).
      return {
        assessmentQuestionId, answer: normalized, savedAt: floorToSecond(at).toISOString(), status: 'in_progress', serverTime: at.toISOString(), remainingSeconds: remainingSeconds(saved.attempt, at),
        ...(isManualType(item.type) ? { wordCount: normalized === null ? 0 : countWords(normalized) } : {}),
      };
    },

    /**
     * GẮN / GỠ tệp ghi âm cho câu file_submission (M9c). Học viên tải tệp bằng POST /files (purpose "submission") rồi gắn vào câu bằng id tệp.
     * Quy tắc: tệp phải của chính học viên, đã tải xong (ready), đúng mục đích "submission" và đúng loại cho phép của CÂU HỎI (snapshot);
     * số tệp tối đa theo `maxFiles` của câu (mặc định 1); mỗi tệp chỉ gắn vào một câu. Chỉ khi lượt còn mở (cùng ân hạn như autosave).
     * Tệp của người khác trả 404 (không lộ là có tồn tại).
     */
    async attachFile(actor, attemptId, assessmentQuestionId, fileId) {
      const { attempt, item } = await loadFileQuestion(actor, attemptId, assessmentQuestionId);
      const file = await fileRepo.findById(fileId);
      if (!file || file.status !== 'ready' || file.uploadedBy !== actor.userId) throw errors.notFound('File not found.');
      if (file.purpose !== 'submission') throw errors.validation([{ in: 'path', field: 'fileId', message: 'Only files uploaded with purpose "submission" can be attached to an answer.' }]);
      const allowed = item.snapshot.content?.allowedExtensions ?? [];
      if (!allowed.includes(file.extension)) throw errors.validation([{ in: 'path', field: 'fileId', message: `This question accepts: ${allowed.join(', ')}.` }]);
      const at = now();
      const done = await attemptRepo.attachFile({ attemptId: attempt.attemptId, assessmentQuestionId, fileId, maxFiles: item.snapshot.content?.maxFiles ?? 1, savedAt: floorToSecond(at), guard: openGuard(at) });
      return fileResult(done, at, assessmentQuestionId);
    },

    async detachFile(actor, attemptId, assessmentQuestionId, fileId) {
      const { attempt } = await loadFileQuestion(actor, attemptId, assessmentQuestionId);
      const at = now();
      const done = await attemptRepo.detachFile({ attemptId: attempt.attemptId, assessmentQuestionId, fileId, savedAt: floorToSecond(at), guard: openGuard(at) });
      return fileResult(done, at, assessmentQuestionId);
    },

    /**
     * Nộp bài (idempotent: nộp lần hai trả lại đúng kết quả lần đầu, không đổi gì).
     *  - Trong hạn (hoặc trễ trong thời gian ân hạn) => 'submitted'; submitted_at không bao giờ vượt deadline.
     *  - Quá hạn + ân hạn => 'auto_submitted' với submitted_at = deadline_at.
     */
    async submit(actor, attemptId, requestId) {
      await loadOwn(actor, attemptId);
      const at = now();
      const r = await attemptRepo.finalize(attemptId, (locked) => {
        if (pastGrace(locked, at)) return autoDecision(locked);
        const deadline = locked.deadlineAt ? new Date(locked.deadlineAt) : null;
        return { status: 'submitted', submittedAt: deadline && at > deadline ? deadline : floorToSecond(at) };
      }, gradeAttempt);
      if (r.changed) await audit(actor.userId, r.attempt.status === 'auto_submitted' ? 'attempt.auto_submit' : 'attempt.submit', r.attempt, { via: 'submit_request' }, requestId);
      return toAttemptSummary(r.attempt, at);
    },

    /**
     * Kết quả của một lượt (chỉ chủ lượt). Chưa đến thời điểm công bố: 200 nhưng CHỈ có trạng thái (released=false, lý do, releasesAt),
     * không có điểm/đúng sai/đáp án/giải thích. Đã công bố: điểm thô, tỉ lệ đúng, từng câu kèm đáp án đúng và giải thích (từ snapshot).
     * Chạm vào lượt quá hạn sẽ chốt (và chấm) nó trước, như GET /attempts/:id.
     */
    async result(actor, attemptId) {
      const at = now();
      const attempt = await autoFinalizeIfExpired(await loadOwn(actor, attemptId), at);
      const assessment = await assessmentRepo.findById(attempt.assessmentId);
      const state = resultReleaseState({ assessment, attempt, at });
      if (!state.released) return toResultStatus(attempt, assessment, state);
      const [sections, items, answers, files] = await Promise.all([
        assessmentRepo.listSections(attempt.assessmentId), assessmentRepo.listPublishedItems(attempt.assessmentId), attemptRepo.listGradedAnswers(attemptId),
        attemptRepo.listAnswerFiles(attemptId),
      ]);
      return toReleasedResult({ attempt, assessment, state, sections, items, answers, files });
    },

    // Lịch sử lượt làm của chính học viên. Điểm chỉ xuất hiện ở lượt đã được công bố kết quả.
    async listMine(actor, query) {
      const { rows, total } = await attemptRepo.listByStudent({ studentId: actor.userId, ...query });
      const at = now();
      return { items: rows.map((r) => toAttemptListItem(r, resultReleaseState({ assessment: r.assessment, attempt: r.attempt, at }))), pagination: buildPagination(query, total) };
    },

    /**
     * Lệnh quét định kỳ (npm run attempts:finalize): chốt các lượt đã quá hạn mà không có request nào chạm tới
     * (học viên đóng trình duyệt). An toàn khi chạy song song với nộp/autosave nhờ khóa dòng trong finalize.
     */
    async finalizeExpired({ limit = 500 } = {}) {
      const at = now();
      const ids = await attemptRepo.listExpiredIds(new Date(at.getTime() - graceSeconds * 1000), limit);
      let finalized = 0;
      for (const id of ids) {
        const r = await attemptRepo.finalize(id, (locked) => (pastGrace(locked, at) ? autoDecision(locked) : null), gradeAttempt);
        if (r?.changed) { finalized += 1; await audit(null, 'attempt.auto_submit', r.attempt, { studentId: r.attempt.studentId, via: 'sweep' }); }
      }
      return { scanned: ids.length, finalized };
    },
  };
}

module.exports = { createAttemptService };
