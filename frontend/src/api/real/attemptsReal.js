/**
 * Làm bài / kết quả của học viên: nối `attemptsApi` của FE với backend thật (/assessments/:id/attempts, /attempts/*, /me/attempts).
 *
 * Khác biệt đã xử lý (đối chiếu docs/FE_HANDOFF_ATTEMPT.md):
 *  - Câu trả lời: FE dùng object ({ value } | { text } | { files }), BE dùng giá trị thuần (chuỗi / mảng). Đổi hai chiều ở đây.
 *  - Đồng hồ: BE trả `serverTime`; page FE đọc `serverNow`. Hạn chót `deadlineAt` do server tính (FE chỉ hiển thị).
 *  - Mã lỗi: BE `ATTEMPT_CLOSED` (đã nộp / quá hạn) được đổi thành `ATTEMPT_ALREADY_SUBMITTED` mà màn làm bài đã xử lý.
 *  - Kết quả: BE trả `score{ rawScore, maxScore, complete }` và `correctAnswer` từng câu; page FE đọc
 *    `totalScore/objectiveScore/maxScore` và `answerKey`, `finalScore`. Chỉ hiện điểm tổng khi `score.complete` (còn câu chờ chấm thì null).
 *  - `matching` của BE (mỗi mục là một câu chọn tiêu đề) được hiển thị như trắc nghiệm một đáp án (type UI = multiple_choice).
 *  - `multiple_select`: câu trả lời là MẢNG (FE: `{ values: [...] }`).
 *  - Speaking (`file_submission`): KHÔNG autosave văn bản; tệp đi theo 2 bước POST /files rồi PUT .../files/:fileId (attachFile/removeFile).
 */
import { api, ApiError } from '../client';
import { allPages, MANUAL_TYPES, unwrap } from './common';
import { assessmentsReal } from './assessmentsReal';

const SINGLE = ['multiple_choice', 'true_false_not_given', 'matching'];

/** Dạng dùng để vẽ giao diện. */
const uiType = (t) => (t === 'matching' ? 'multiple_choice' : t);

/** BE -> FE: câu trả lời. */
function toFeAnswer(type, answer, files) {
  if (type === 'file_submission') return { files: (files || []).map((f) => ({ name: f.name, size: f.sizeBytes, fileId: f.fileId })) };
  if (answer == null) return null;
  if (Array.isArray(answer)) return { values: answer };
  if (SINGLE.includes(type)) return { value: answer };
  return { text: answer };
}

/** FE -> BE: câu trả lời. */
function toBeAnswer(fe) {
  if (fe == null) return null;
  if ('values' in fe) return fe.values;
  if ('files' in fe) return undefined; // tệp không đi qua autosave văn bản (xem saveAnswer)
  if ('value' in fe) return fe.value || null;
  if ('text' in fe) return fe.text;
  return null;
}

const mapClosed = (e) => {
  if (e instanceof ApiError && e.code === 'ATTEMPT_CLOSED') {
    return new ApiError({ status: e.status, code: 'ATTEMPT_ALREADY_SUBMITTED', message: e.message, details: e.details, requestId: e.requestId });
  }
  return e;
};

function studentView(att) {
  const answers = {};
  const sections = att.sections.map((s) => ({
    ...s,
    questions: s.questions.map((q) => {
      const a = toFeAnswer(q.type, q.answer, q.files);
      if (a && (a.value != null || a.text != null || a.values || a.files?.length)) answers[q.id] = a;
      return { ...q, origType: q.type, type: uiType(q.type) };
    }),
  }));
  return {
    id: att.id, assessmentId: att.assessmentId, attemptNo: att.attemptNo, status: att.status,
    startedAt: att.startedAt, deadlineAt: att.deadlineAt, submittedAt: att.submittedAt ?? null,
    serverNow: att.serverTime ?? new Date().toISOString(), remainingSeconds: att.remainingSeconds,
    assessment: { ...att.assessment, assessmentType: att.assessment?.type },
    sections, answers,
  };
}

const windowOf = (a, now = Date.now()) => {
  if (a.opensAt && now < new Date(a.opensAt).getTime()) return 'not_open';
  if (a.closesAt && now > new Date(a.closesAt).getTime()) return 'closed';
  return 'open';
};

export const attemptsReal = {
  /** Đề học viên được làm + tình trạng lượt của mình. BE không có /me/assessments: ghép /assessments (đã publish) và /me/attempts. */
  async available() {
    const [list, mine] = await Promise.all([
      assessmentsReal.list({ status: 'published', pageSize: 100 }),
      allPages('/me/attempts'),
    ]);
    return list.data.map((a) => {
      const own = mine.filter((m) => m.assessment.id === a.id);
      return {
        ...a, window: windowOf(a), attemptsUsed: own.length,
        inProgressAttemptId: own.find((m) => m.status === 'in_progress')?.id ?? null,
        lastAttemptId: own.length ? Math.max(...own.map((m) => m.id)) : null,
      };
    });
  },

  async start(assessmentId) {
    return studentView(await unwrap(api.post(`/assessments/${assessmentId}/attempts`)));
  },

  async get(attemptId) {
    return studentView(await unwrap(api.get(`/attempts/${attemptId}`)));
  },

  async saveAnswer(attemptId, assessmentQuestionId, answer) {
    // Câu nộp tệp: BE từ chối autosave (kể cả null); tệp đã được gắn riêng nên bỏ qua.
    if (answer && 'files' in answer) return { assessmentQuestionId: Number(assessmentQuestionId), savedAt: null };
    try {
      const r = await unwrap(api.put(`/attempts/${attemptId}/answers/${assessmentQuestionId}`, { answer: toBeAnswer(answer) }));
      return { assessmentQuestionId: r.assessmentQuestionId, savedAt: r.savedAt };
    } catch (e) {
      throw mapClosed(e);
    }
  },

  /** Tải tệp ghi âm/video lên rồi gắn vào câu. Trả `{ files }` theo dạng FE. Gọi lại với cùng tệp là an toàn. */
  async attachFile(attemptId, assessmentQuestionId, file) {
    const form = new FormData();
    form.append('purpose', 'submission'); // field text đặt TRƯỚC tệp để BE đọc được khi xử lý multipart
    form.append('file', file);
    const up = await unwrap(api.upload('/files', form));
    try {
      const r = await unwrap(api.put(`/attempts/${attemptId}/answers/${assessmentQuestionId}/files/${up.id}`));
      return { files: r.files.map((f) => ({ name: f.name, size: f.sizeBytes, fileId: f.fileId })) };
    } catch (e) {
      throw mapClosed(e);
    }
  },

  async removeFile(attemptId, assessmentQuestionId, fileId) {
    await api.del(`/attempts/${attemptId}/answers/${assessmentQuestionId}/files/${fileId}`);
  },

  async submit(attemptId) {
    try {
      const r = await unwrap(api.post(`/attempts/${attemptId}/submit`));
      return { id: r.id, status: r.status, submittedAt: r.submittedAt };
    } catch (e) {
      throw mapClosed(e);
    }
  },

  async result(attemptId) {
    const r = await unwrap(api.get(`/attempts/${attemptId}/result`));
    const base = {
      id: r.id, assessmentId: r.assessmentId, title: r.assessment?.title, attemptNo: r.attemptNo, status: r.status,
      startedAt: r.startedAt, submittedAt: r.submittedAt ?? null, timeSpentSeconds: r.timeSpentSeconds ?? null,
      releasePolicy: r.releasePolicy, maxScore: r.score?.maxScore ?? null, releaseReason: r.releaseReason, releasesAt: r.releasesAt ?? null,
    };
    if (!r.released) return { ...base, released: false };
    let objective = 0;
    const sections = r.sections.map((s) => ({
      id: s.id, skill: s.skill, title: s.title,
      questions: s.questions.map((q) => {
        if (!MANUAL_TYPES.includes(q.type) && q.score != null) objective += Number(q.score);
        const accepted = q.acceptedAnswers || (q.correctAnswers ?? (q.correctAnswer != null ? [q.correctAnswer] : []));
        return {
          id: q.id, type: uiType(q.type), origType: q.type, points: q.points, content: q.content,
          answer: toFeAnswer(q.type, q.answer, q.files),
          answerKey: { answer: q.correctAnswer, acceptedAnswers: accepted, answers: q.correctAnswers },
          explanation: q.explanation ?? null, isCorrect: q.isCorrect ?? null, finalScore: q.score ?? null,
          feedback: q.feedback ?? null, gradingStatus: q.gradingStatus ?? 'not_required', rubricScores: q.rubricScores,
          feedbackFiles: (q.feedbackFiles || []).map((f) => ({ name: f.name, size: f.sizeBytes, fileId: f.fileId })),
        };
      }),
    }));
    const complete = r.score?.complete !== false;
    return {
      ...base, released: true,
      objectiveScore: Math.round(objective * 100) / 100,
      totalScore: complete ? r.score?.rawScore ?? null : null,
      teacherScore: null, overallFeedback: r.overallFeedback ?? null, sections,
    };
  },

  async mine() {
    const rows = await allPages('/me/attempts');
    return rows.map((r) => {
      const complete = r.score?.complete !== false;
      return {
        id: r.id, assessmentId: r.assessment.id, title: r.assessment.title, assessmentType: r.assessment.type,
        attemptNo: r.attemptNo, status: r.status, startedAt: r.startedAt, submittedAt: r.submittedAt ?? null,
        released: r.released, totalScore: r.released && complete ? r.score?.rawScore ?? null : null,
        objectiveScore: r.released ? r.score?.rawScore ?? null : null, maxScore: r.score?.maxScore ?? null,
      };
    });
  },
};
