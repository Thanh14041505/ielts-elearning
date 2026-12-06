'use strict';
/**
 * Mặt nhìn của LƯỢT LÀM BÀI dành cho HỌC VIÊN. Hàng rào chống lộ đáp án:
 *  - Nội dung câu hỏi đi qua toStudentQuestion (danh sách trắng field): không có answerKey, acceptedAnswers, explanation, rubric.
 *  - Chỉ đọc từ SNAPSHOT của đề đã publish; tuyệt đối không nhận dữ liệu "sống" của câu hỏi gốc.
 *  - Chỉ trả câu trả lời CỦA CHÍNH học viên; không có điểm/đúng sai (kết quả thuộc M8 và đi theo releasePolicy).
 */
const { toStudentQuestion } = require('../questionBank/serializers');
const { orderForAttempt } = require('./ordering');
const { isFileType, isMultiSelectType } = require('../questionBank/questionTypes');

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

// Thời gian còn lại do SERVER tính. null = không giới hạn; 0 = hết giờ hoặc đã chốt. FE chỉ dùng để hiển thị đếm ngược.
function remainingSeconds(attempt, at) {
  if (attempt.status !== 'in_progress') return 0;
  if (!attempt.deadlineAt) return null;
  return Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - at.getTime()) / 1000));
}

function toAttemptSummary(attempt, at) {
  return {
    id: attempt.attemptId, assessmentId: attempt.assessmentId, attemptNo: attempt.attemptNo, status: attempt.status,
    startedAt: iso(attempt.startedAt), deadlineAt: iso(attempt.deadlineAt), submittedAt: iso(attempt.submittedAt),
    timeSpentSeconds: attempt.timeSpentSeconds ?? null, serverTime: at.toISOString(), remainingSeconds: remainingSeconds(attempt, at),
  };
}

// Đoạn đọc/bài nghe dùng chung của một nhóm. audioFileId để FE xin URL phát qua POST /files/:id/access-url (quyền kiểm tra ở fileService).
function toAttemptGroup(g) {
  return {
    id: g.groupId, title: g.title ?? null, instructions: g.instructions ?? null, passageText: g.passageText ?? null,
    audioFileId: g.audioFileId ?? null, hasAudio: g.audioFileId != null,
  };
}

function toStudentAttempt({ attempt, assessment, sections, items, answers, files = [], at }) {
  const ordered = orderForAttempt(sections, items, { seed: attempt.shuffleSeed, randomizeQuestions: assessment.randomizeQuestions, shuffleOptions: assessment.shuffleOptions });
  const answerByQuestion = new Map(answers.map((a) => [a.assessmentQuestionId, a]));
  // Tệp học viên đã nộp theo câu (chỉ loại 'submission'; tệp nhận xét của giáo viên không bao giờ nằm trong payload làm bài).
  const filesByQuestion = new Map();
  for (const f of files.filter((x) => x.kind === 'submission')) filesByQuestion.set(f.assessmentQuestionId, [...(filesByQuestion.get(f.assessmentQuestionId) ?? []), f.file]);
  let number = 0; // số thứ tự HIỂN THỊ (1..N) theo đúng thứ tự đã trộn, FE nên dùng số này thay vì tự đánh số
  // Câu chọn nhiều đáp án (M9d) CHIẾM N số câu hiển thị ("Questions 5-6"): `number` là số đầu, `numberEnd` là số cuối; câu sau đó đánh số tiếp từ numberEnd + 1.
  return {
    ...toAttemptSummary(attempt, at),
    assessment: { id: assessment.assessmentId, title: assessment.title, type: assessment.type, instructions: assessment.instructions ?? null, timeLimitMinutes: assessment.timeLimitMinutes ?? null },
    sections: ordered.map(({ section, items: list }) => {
      const groups = new Map();
      const questions = list.map((it) => {
        const g = it.snapshot.group;
        if (g && !groups.has(g.groupId)) groups.set(g.groupId, toAttemptGroup(g));
        const span = isMultiSelectType(it.type) ? it.snapshot.content.selectCount : 1;
        const first = number + 1; number += span;
        const saved = answerByQuestion.get(it.assessmentQuestionId);
        // toStudentQuestion nhận "id" là id câu trong đề (assessmentQuestionId) vì đó là id mà API autosave dùng.
        const { position, ...q } = toStudentQuestion({ questionId: it.assessmentQuestionId, type: it.type, groupPosition: null, points: it.points, content: it.snapshot.content });
        return {
          ...q, number: first, ...(span > 1 ? { numberEnd: number } : {}), groupId: g?.groupId ?? null, answer: saved ? saved.answer : null, savedAt: saved ? iso(saved.savedAt) : null,
          // Câu file_submission: danh sách tệp đã nộp ([] nếu chưa có). `answer` luôn null vì câu trả lời là các tệp, không phải văn bản.
          ...(isFileType(it.type) ? { files: filesByQuestion.get(it.assessmentQuestionId) ?? [] } : {}),
        };
      });
      return {
        id: section.sectionId, skill: section.skillCode, title: section.title, instructions: section.instructions ?? null, position: section.position,
        timeLimitMinutes: section.timeLimitMinutes ?? null, groups: [...groups.values()], questions,
      };
    }),
  };
}

module.exports = { toStudentAttempt, toAttemptSummary, remainingSeconds };
