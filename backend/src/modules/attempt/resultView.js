'use strict';
/**
 * Mặt nhìn KẾT QUẢ của lượt cho HỌC VIÊN (M8). Hai dạng:
 *  - Chưa công bố: CHỈ trạng thái (không điểm, không đúng/sai, không đáp án, không giải thích). Đây là hàng rào chính chống lộ kết quả.
 *  - Đã công bố: điểm thô, tỉ lệ đúng, từng câu kèm đáp án đúng và giải thích. KHÔNG quy đổi band (chưa có bảng quy đổi đã xác minh).
 * Với câu CHẤM TAY (essay, M9b): chưa chấm thì `gradingStatus: 'pending'` và `score: null` (không hiện 0 gây hiểu nhầm là điểm kém);
 * đã chấm thì có điểm, điểm theo từng tiêu chí rubric và nhận xét của giáo viên. Điểm tổng chỉ có phần trăm khi ĐÃ CHẤM XONG hết
 * (`score.complete`), nếu không `percentage = null` để tránh hiện tỉ lệ sai khi còn câu chờ chấm.
 * Nội dung câu hỏi đọc từ SNAPSHOT (bất biến khi sửa câu gốc) và đi qua toStudentQuestion; thứ tự và số câu giống hệt lúc làm bài.
 */
const { toStudentQuestion } = require('../questionBank/serializers');
const { orderForAttempt } = require('./ordering');
const { SHOWS_ACCEPTED_ANSWERS_TYPES, isManualType, isFileType, isMultiSelectType } = require('../questionBank/questionTypes');
const { countWords } = require('../questionBank/questionSchemas');

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);
const round1 = (n) => Math.round(n * 10) / 10;

function toResultStatus(attempt, assessment, state) {
  return {
    id: attempt.attemptId, assessmentId: attempt.assessmentId, attemptNo: attempt.attemptNo, status: attempt.status,
    startedAt: iso(attempt.startedAt), submittedAt: iso(attempt.submittedAt), timeSpentSeconds: attempt.timeSpentSeconds ?? null,
    released: state.released, releasePolicy: assessment.releasePolicy, releaseReason: state.reason, releasesAt: iso(state.releasesAt),
  };
}

// Tỉ lệ đúng theo điểm (đã làm tròn 1 chữ số). Đề có tổng điểm 0 thì null.
const percentage = (raw, max) => (max > 0 ? round1((raw / max) * 100) : null);

function toReleasedResult({ attempt, assessment, state, sections, items, answers, files = [] }) {
  const ordered = orderForAttempt(sections, items, { seed: attempt.shuffleSeed, randomizeQuestions: assessment.randomizeQuestions, shuffleOptions: assessment.shuffleOptions });
  const byQuestion = new Map(answers.map((a) => [a.assessmentQuestionId, a]));
  // Tệp theo câu, tách hai loại: bài nộp của học viên (Speaking) và tệp nhận xét của giáo viên. Chỉ có ở kết quả ĐÃ công bố.
  const filesByQuestion = new Map();
  for (const f of files) {
    const cur = filesByQuestion.get(f.assessmentQuestionId) ?? { submission: [], feedback: [] };
    cur[f.kind === 'feedback' ? 'feedback' : 'submission'].push(f.file);
    filesByQuestion.set(f.assessmentQuestionId, cur);
  }
  let number = 0; let correctCount = 0; let answeredCount = 0; let totalQuestions = 0; let pendingCount = 0;
  const outSections = ordered.map(({ section, items: list }) => {
    const groups = new Map(); let secRaw = 0; let secMax = 0;
    const questions = list.map((it) => {
      const g = it.snapshot.group;
      if (g && !groups.has(g.groupId)) groups.set(g.groupId, { id: g.groupId, title: g.title ?? null, instructions: g.instructions ?? null, passageText: g.passageText ?? null, audioFileId: g.audioFileId ?? null, hasAudio: g.audioFileId != null });
      const span = isMultiSelectType(it.type) ? it.snapshot.content.selectCount : 1;
      const first = number + 1; number += span; totalQuestions += 1; // totalQuestions đếm theo CÂU trong đề; số hiển thị (number/numberEnd) mới chiếm N số
      const saved = byQuestion.get(it.assessmentQuestionId);
      const attached = filesByQuestion.get(it.assessmentQuestionId) ?? { submission: [], feedback: [] };
      // Câu file_submission: "đã trả lời" = có ít nhất một tệp nộp; các dạng khác: có câu trả lời văn bản.
      const answered = isFileType(it.type) ? attached.submission.length > 0 : saved != null && saved.answer !== null;
      const manual = isManualType(it.type);
      // Câu chấm tay đang chờ giáo viên: chưa có điểm (null). Câu khác/đã chấm/bỏ trống: lấy điểm đã lưu, câu bỏ trống không có dòng nên 0 điểm.
      const pending = manual && saved?.gradingStatus === 'pending';
      const score = pending ? null : (saved?.finalScore ?? 0);
      // isCorrect chỉ có nghĩa với câu tự chấm; câu chấm tay là null (điểm do giáo viên cho theo tiêu chí, không có đúng/sai).
      const isCorrect = manual ? null : (saved?.isCorrect != null ? !!saved.isCorrect : false);
      if (answered) answeredCount += 1;
      if (isCorrect) correctCount += 1;
      if (pending) pendingCount += 1;
      secRaw += score ?? 0; secMax += it.points;
      const key = it.snapshot.answerKey ?? {};
      const { position, ...q } = toStudentQuestion({ questionId: it.assessmentQuestionId, type: it.type, groupPosition: null, points: it.points, content: it.snapshot.content });
      return {
        ...q, number: first, ...(span > 1 ? { numberEnd: number } : {}), groupId: g?.groupId ?? null,
        answer: answered ? saved.answer : null, isCorrect, score, maxScore: it.points,
        // multiple_select: tập đáp án đúng (correctAnswers, mảng) và số đáp án đúng đã chọn; không có `correctAnswer` đơn lẻ. isCorrect chỉ true khi đạt trọn điểm (điểm một phần có score > 0 nhưng isCorrect = false).
        ...(manual ? manualDetails(it, saved, answered, attached) : isMultiSelectType(it.type)
          ? { correctAnswers: key.answers ?? [], selectedCorrectCount: answered ? saved.answer.filter((v) => (key.answers ?? []).includes(v)).length : 0 }
          : { correctAnswer: key.answer ?? null }), // Dạng gõ chữ có thể có nhiều cách viết đúng nên hiện cả danh sách chấp nhận; dạng chọn đáp án chỉ cần một đáp án đúng.
        ...(SHOWS_ACCEPTED_ANSWERS_TYPES.includes(it.type) ? { acceptedAnswers: key.acceptedAnswers ?? [] } : {}),
        explanation: it.snapshot.explanation ?? null,
      };
    });
    return {
      id: section.sectionId, skill: section.skillCode, title: section.title, position: section.position,
      score: { rawScore: Math.round(secRaw * 100) / 100, maxScore: Math.round(secMax * 100) / 100 }, groups: [...groups.values()], questions,
    };
  });
  return {
    ...toResultStatus(attempt, assessment, state),
    score: scoreBlock(attempt, { correctCount, answeredCount, totalQuestions, pendingCount }),
    // Nhận xét chung của giáo viên cho cả lượt: chỉ có trong kết quả ĐÃ công bố (cùng hàng rào với nhận xét từng câu).
    overallFeedback: attempt.overallFeedback ?? null,
    assessment: { id: assessment.assessmentId, title: assessment.title, type: assessment.type },
    sections: outSections,
  };
}

// Chi tiết riêng của câu chấm tay: trạng thái chấm, số từ, điểm theo từng tiêu chí (kèm nhãn) và nhận xét. Không có correctAnswer (không có đáp án chuẩn).
function manualDetails(it, saved, answered, attached) {
  const rubric = it.snapshot.rubric;
  const graded = saved?.gradingStatus === 'graded';
  return {
    gradingStatus: saved?.gradingStatus ?? 'not_required',
    // essay: số từ của bài viết. file_submission: danh sách tệp học viên đã nộp (để học viên nghe lại, qua POST /files/:id/access-url).
    ...(isFileType(it.type) ? { files: attached.submission } : { wordCount: answered ? countWords(saved.answer) : 0 }),
    // Tệp nhận xét giáo viên đính kèm (chỉ xuất hiện trong kết quả đã công bố).
    feedbackFiles: attached.feedback,
    ...(graded && rubric ? { rubricScores: rubric.criteria.map((c) => ({ key: c.key, label: c.label, score: saved.rubricScores?.[c.key] ?? null, maxScore: rubric.scale.max })) } : {}),
    feedback: graded ? saved.feedback ?? null : null,
    gradedAt: graded ? iso(saved.gradedAt) : null,
  };
}

// Khối điểm của lượt. `complete` = đã chấm xong mọi câu (không còn câu chờ giáo viên); chưa xong thì không có tỉ lệ (null) vì điểm tổng chưa đầy đủ.
function scoreBlock(attempt, counts) {
  const complete = ['not_required', 'completed'].includes(attempt.gradingStatus);
  return { rawScore: attempt.totalScore, maxScore: attempt.maxScore, percentage: complete ? percentage(attempt.totalScore, attempt.maxScore) : null, complete, ...counts };
}

// Một dòng của GET /me/attempts: điểm chỉ có khi đã công bố.
function toAttemptListItem({ attempt, assessment }, state) {
  return {
    id: attempt.attemptId, attemptNo: attempt.attemptNo, status: attempt.status,
    assessment: { id: assessment.assessmentId, title: assessment.title, type: assessment.type },
    startedAt: iso(attempt.startedAt), submittedAt: iso(attempt.submittedAt), timeSpentSeconds: attempt.timeSpentSeconds ?? null,
    released: state.released, releaseReason: state.reason, releasesAt: iso(state.releasesAt),
    // percentage = null khi còn câu chờ chấm tay (complete=false): điểm tổng chưa đầy đủ nên không hiện tỉ lệ.
    score: state.released ? { rawScore: attempt.totalScore, maxScore: attempt.maxScore, percentage: ['not_required', 'completed'].includes(attempt.gradingStatus) ? percentage(attempt.totalScore, attempt.maxScore) : null, complete: ['not_required', 'completed'].includes(attempt.gradingStatus) } : null,
  };
}

module.exports = { toResultStatus, toReleasedResult, toAttemptListItem, percentage };
