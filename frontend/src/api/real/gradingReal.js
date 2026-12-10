/**
 * Giáo viên chấm bài: nối `gradingApi` của FE với backend thật.
 *
 * MÔ HÌNH KHÁC NHAU (đây là chỗ lệch lớn nhất):
 *  - FE mock chấm THEO LƯỢT (một lượt gồm nhiều câu tự luận, có "điểm tổng", "nhận xét chung", nút "Hoàn tất chấm").
 *  - BE chấm THEO TỪNG CÂU (answerId): GET /grading/queue -> GET /answers/:id -> PATCH /answers/:id/grade.
 *    Điểm câu do SERVER tính = (trung bình các tiêu chí / 9) × điểm tối đa của câu; lượt tự chuyển 'graded' khi mọi câu đã chấm.
 * Adapter gom các câu theo `attemptId` để page FE (theo lượt) dùng được:
 *  - queue(): gộp hàng đợi pending + graded theo lượt.
 *  - get(attemptId): lấy chi tiết từng câu của lượt, gắn rubric (BE: key+label, thang 0-9) về dạng FE (name+maxScore).
 *  - gradeAnswer(): đổi `[{name,score}]` thành `{ [key]: score }`. Ô "Điểm câu" của FE chỉ là gợi ý: nếu giáo viên nhập khác công thức
 *    của BE ta báo lỗi rõ ràng thay vì âm thầm bỏ qua số họ nhập.
 *  - finish(): BE không cần bấm "hoàn tất" (lượt tự chốt), nên chỉ LƯU nhận xét chung (PUT /grading/attempts/:id/overall-feedback) rồi tải lại.
 *  - assessmentResults(): GET /assessments/:id/results (mỗi học viên một dòng, lượt tốt nhất, trạng thái); bỏ học viên chưa làm.
 *  - Các thông tin của phần tự chấm (objectiveScore, totalScore, maxScore) BE không trả cho giáo viên theo lượt nên để null.
 */
import { api } from '../client';
import { allPages, invalid, unwrap } from './common';

const round2 = (n) => Math.round(n * 100) / 100;
const SKILL_OF = { essay: 'writing', file_submission: 'speaking' };

// Nhớ tương ứng (attemptId, assessmentQuestionId) -> chi tiết câu để chấm không phải tải lại.
const cache = new Map();
const keyOf = (attemptId, aqId) => `${attemptId}:${aqId}`;

async function queueRows(extra = {}) {
  const [pending, graded] = await Promise.all([
    allPages('/grading/queue', { status: 'pending', ...extra }),
    allPages('/grading/queue', { status: 'graded', ...extra }),
  ]);
  return { pending, graded };
}

function groupByAttempt({ pending, graded }) {
  const map = new Map();
  const add = (row, kind) => {
    const g = map.get(row.attemptId) || { rows: [], pending: 0, graded: 0 };
    g.rows.push(row);
    g[kind] += 1;
    map.set(row.attemptId, g);
  };
  pending.forEach((r) => add(r, 'pending'));
  graded.forEach((r) => add(r, 'graded'));
  return map;
}

function summary(g) {
  const first = g.rows[0];
  const status = g.pending === 0 ? 'completed' : g.graded > 0 ? 'partial' : 'pending';
  const lastGraded = g.rows.map((r) => r.gradedAt).filter(Boolean).sort().at(-1) ?? null;
  return {
    attemptId: first.attemptId, assessmentId: first.assessment.id, title: first.assessment.title, assessmentType: null,
    classId: first.class?.id ?? null, className: first.class?.name ?? null, student: first.student, attemptNo: first.attemptNo,
    status: status === 'completed' ? 'graded' : 'submitted', submittedAt: first.submittedAt, gradingStatus: status,
    manualCount: g.pending + g.graded, gradedCount: g.graded,
    objectiveScore: null, totalScore: null, maxScore: null, gradedBy: null, gradedAt: lastGraded,
  };
}

const feRubric = (rubric) => ({ criteria: (rubric?.criteria || []).map((c) => ({ key: c.key, name: c.label, maxScore: rubric.scale?.max ?? 9 })) });

function toFeQuestion(d) {
  const q = d.question;
  const rubric = feRubric(q.rubric);
  const g = d.grading || {};
  const files = d.answer?.files || [];
  return {
    id: q.assessmentQuestionId, type: q.type, points: q.maxScore,
    content: { prompt: q.prompt, minWords: q.minWords, maxWords: q.maxWords },
    answerKey: null, rubric, manual: true, explanation: q.explanation ?? null,
    answer: q.type === 'essay' ? { text: d.answer?.text ?? '' } : { files: files.map((f) => ({ name: f.name, size: f.sizeBytes, fileId: f.fileId })) },
    gradingStatus: g.status === 'graded' ? 'graded' : 'pending',
    manualScore: g.score ?? null, finalScore: g.score ?? null,
    rubricScores: g.rubricScores ? rubric.criteria.map((c) => ({ name: c.name, score: g.rubricScores[c.key] ?? null })) : null,
    feedback: g.feedback ?? null, gradedBy: g.gradedBy ?? null, gradedAt: g.gradedAt ?? null,
    feedbackFiles: (g.feedbackFiles || []).map((f) => ({ name: f.name, size: f.sizeBytes, fileId: f.fileId })),
  };
}

export const gradingReal = {
  async queue({ status = 'pending', assessmentId } = {}) {
    const groups = groupByAttempt(await queueRows(assessmentId ? { assessmentId } : {}));
    return [...groups.values()]
      .filter((g) => (status === 'pending' ? g.pending > 0 : g.pending === 0 && g.graded > 0))
      .map(summary)
      .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
  },

  async get(attemptId) {
    const groups = groupByAttempt(await queueRows());
    const g = groups.get(Number(attemptId));
    if (!g) {
      throw new (await import('../client')).ApiError({ status: 404, code: 'NOT_FOUND', message: 'Không tìm thấy bài chờ chấm của lượt này.' });
    }
    const details = await Promise.all(g.rows.map((r) => unwrap(api.get(`/answers/${r.answerId}`))));
    details.forEach((d) => cache.set(keyOf(attemptId, d.question.assessmentQuestionId), d));
    const bySkill = new Map();
    details.forEach((d) => {
      const skill = SKILL_OF[d.question.type] || 'writing';
      bySkill.set(skill, [...(bySkill.get(skill) || []), toFeQuestion(d)]);
    });
    return {
      ...summary(g), overallFeedback: details[0]?.attemptOverallFeedback ?? '', canGrade: details.every((d) => d.canGrade),
      sections: [...bySkill].map(([skill, questions], i) => ({ id: i + 1, skill, title: '', questions })),
    };
  },

  async gradeAnswer(attemptId, assessmentQuestionId, { rubricScores = [], score, feedback } = {}) {
    let d = cache.get(keyOf(attemptId, assessmentQuestionId));
    if (!d) {
      await gradingReal.get(attemptId);
      d = cache.get(keyOf(attemptId, assessmentQuestionId));
    }
    const criteria = feRubric(d.question.rubric).criteria;
    const body = { rubricScores: {} };
    criteria.forEach((c) => {
      const r = rubricScores.find((x) => x.name === c.name);
      if (r && r.score !== '' && r.score != null) body.rubricScores[c.key] = Number(r.score);
    });
    // Điểm câu do BE tính từ rubric; chặn trường hợp giáo viên nhập số khác công thức (sẽ không được lưu).
    if (criteria.length && criteria.every((c) => c.key in body.rubricScores) && score !== '' && score != null) {
      const avg = Object.values(body.rubricScores).reduce((t, x) => t + x, 0) / criteria.length;
      const expected = round2((avg / 9) * d.question.maxScore);
      if (Math.abs(expected - Number(score)) > 0.011) {
        throw invalid([{ field: 'score', message: `Điểm câu do hệ thống tính từ rubric = ${expected}/${d.question.maxScore} (trung bình các tiêu chí ÷ 9 × điểm tối đa); không sửa tay được. Hãy chỉnh điểm từng tiêu chí.` }]);
      }
    }
    if (feedback?.trim()) body.feedback = feedback.trim();
    const res = await unwrap(api.patch(`/answers/${d.answerId}/grade`, body));
    cache.set(keyOf(attemptId, assessmentQuestionId), res);
    const q = toFeQuestion(res);
    return {
      manualScore: q.manualScore, finalScore: q.finalScore, rubricScores: q.rubricScores, feedback: q.feedback,
      gradingStatus: q.gradingStatus, gradedBy: q.gradedBy, gradedAt: q.gradedAt,
    };
  },

  /** Đính kèm tệp NHẬN XÉT (pdf/doc/ppt/âm thanh/video, tối đa 3 tệp mỗi câu): tải lên (purpose=feedback) rồi gắn vào câu trả lời. */
  async attachFeedbackFile(attemptId, assessmentQuestionId, file) {
    let d = cache.get(keyOf(attemptId, assessmentQuestionId));
    if (!d) { await gradingReal.get(attemptId); d = cache.get(keyOf(attemptId, assessmentQuestionId)); }
    const form = new FormData();
    form.append('purpose', 'feedback'); // field text đặt TRƯỚC tệp
    form.append('file', file);
    const up = await unwrap(api.upload('/files', form));
    const res = await unwrap(api.put(`/answers/${d.answerId}/feedback-files/${up.id}`));
    cache.set(keyOf(attemptId, assessmentQuestionId), res);
    return toFeQuestion(res).feedbackFiles;
  },

  async removeFeedbackFile(attemptId, assessmentQuestionId, fileId) {
    const d = cache.get(keyOf(attemptId, assessmentQuestionId));
    await api.del(`/answers/${d.answerId}/feedback-files/${fileId}`);
    const res = await unwrap(api.get(`/answers/${d.answerId}`));
    cache.set(keyOf(attemptId, assessmentQuestionId), res);
    return toFeQuestion(res).feedbackFiles;
  },

  /** BE không có "hoàn tất chấm" (lượt tự chuyển 'graded' khi mọi câu đã chấm); chỉ lưu nhận xét chung cho cả lượt. */
  async finish(attemptId, { overallFeedback = '' } = {}) {
    await api.put(`/grading/attempts/${attemptId}/overall-feedback`, { overallFeedback: overallFeedback.trim() || null });
    return gradingReal.get(attemptId);
  },

  async assessmentResults(assessmentId) {
    const r = await unwrap(api.get(`/assessments/${assessmentId}/results`));
    const rows = r.students.filter((x) => x.state !== 'not_started').map((x) => {
      const pending = x.pendingGradingCount > 0;
      return {
        student: { id: x.id, fullName: x.fullName, email: x.email }, attempts: x.attemptCount,
        status: { graded: 'graded', in_progress: 'in_progress' }[x.state] ?? 'submitted',
        gradingStatus: pending ? 'pending' : x.best?.gradingStatus ?? 'not_required',
        pendingCount: x.pendingGradingCount, // số LƯỢT chờ chấm (page dùng thay cho "số câu" khi có)
        // Có thể mở trang chấm khi có lượt chờ chấm, hoặc lượt tốt nhất từng có câu giáo viên chấm.
        manualCount: pending || x.best?.gradingStatus === 'completed' ? 1 : 0, gradedCount: 0,
        submittedAt: x.lastSubmittedAt, totalScore: x.best?.rawScore ?? null, maxScore: x.best?.maxScore ?? null, objectiveScore: null,
        attemptId: x.pendingAttemptId ?? x.best?.attemptId ?? null,
      };
    });
    return {
      assessment: { id: r.assessment.id, title: r.assessment.title, maxScore: null, classId: r.assessment.classId, className: r.assessment.className },
      rows,
      stats: { submitted: r.summary.attemptedStudents, pendingGrading: r.summary.pendingGradingCount, average: null, averagePercentage: r.summary.averageBestPercentage },
    };
  },
};
