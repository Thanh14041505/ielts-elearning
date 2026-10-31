/**
 * API GIẢ cho giáo viên chấm Writing/Speaking (PRD 5.7). Tắt bằng VITE_USE_MOCK_GRADING=false.
 * Đọc/ghi chung dữ liệu lượt làm bài với attemptsMock.
 *
 * Quy tắc mô phỏng (backend thật phải làm phía server):
 *  - GRADE-03: chỉ giáo viên được phân công lớp (hoặc Admin) mới chấm; lưu người chấm + thời điểm.
 *    Manager chỉ XEM (theo dõi), không chấm.
 *  - GRADE-02/05: chấm theo tiêu chí rubric đã đóng băng trong đề, điểm + nhận xét từng câu + nhận xét chung.
 *  - Hoàn tất chấm khi mọi câu tự luận đã có điểm -> lượt chuyển 'graded', tính điểm tổng;
 *    đề có releasePolicy 'after_grading' lúc đó học viên mới thấy kết quả (GRADE-04).
 */
import { api, ApiError } from '../client';
import { assessmentsMock } from './assessmentsMock';
import { __attemptsDb, getMockActor } from './attemptsMock';

const err = (status, code, message, details) => new ApiError({ status, code, message, details });
const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
const round2 = (n) => Math.round(n * 100) / 100;
const MANUAL = ['essay', 'file_submission'];

function requireStaff({ write = false } = {}) {
  const me = getMockActor();
  if (!me) throw err(401, 'UNAUTHENTICATED', 'Not signed in.');
  const ok = write ? ['admin', 'teacher'] : ['admin', 'teacher', 'manager'];
  if (!ok.includes(me.role)) throw err(403, 'FORBIDDEN', write ? 'Chỉ giáo viên phụ trách hoặc Admin được chấm bài.' : 'Không có quyền.');
  return me;
}

/** Lớp mà người dùng được xem: API THẬT /classes đã lọc theo phân công (teacher) hoặc trả tất cả (admin/manager). */
async function visibleClassIds() {
  const res = await api.get('/classes', { pageSize: 100 });
  return new Map(res.data.map((c) => [c.id, c.name]));
}

async function loadScoped(attemptId, opts) {
  requireStaff(opts);
  const att = __attemptsDb.all().find((x) => x.id === Number(attemptId));
  if (!att) throw err(404, 'NOT_FOUND', 'Attempt not found.');
  await __attemptsDb.finalizeExpired(att);
  const a = await assessmentsMock.get(att.assessmentId);
  const classes = await visibleClassIds();
  // Đề công khai không thuộc lớp nào: chỉ Admin chấm/xem.
  if (a.isPublicPractice ? getMockActor().role !== 'admin' : !classes.has(a.classId)) {
    throw err(403, 'FORBIDDEN', 'Bài này không thuộc lớp bạn phụ trách.');
  }
  return { att, a, className: classes.get(a.classId) ?? null };
}

const manualQuestions = (a) => a.sections.flatMap((s) => s.questions).filter((q) => MANUAL.includes(q.questionType));

function summary(att, a, className) {
  const manual = manualQuestions(a);
  const graded = manual.filter((q) => att.graded?.[q.id]?.gradingStatus === 'graded').length;
  return {
    attemptId: att.id, assessmentId: a.id, title: a.title, assessmentType: a.assessmentType,
    classId: a.classId, className, student: { id: att.studentId, fullName: att.studentName },
    attemptNo: att.attemptNo, status: att.status, submittedAt: att.submittedAt ?? null,
    gradingStatus: att.gradingStatus, manualCount: manual.length, gradedCount: graded,
    objectiveScore: att.objectiveScore ?? null, totalScore: att.totalScore ?? null, maxScore: att.maxScore ?? null,
    gradedBy: att.gradedBy ?? null, gradedAt: att.gradedAt ?? null,
  };
}

export const gradingMock = {
  /** Hàng đợi chấm: các lượt đã nộp có câu tự luận, trong lớp mình phụ trách. */
  async queue({ status = 'pending', assessmentId } = {}) {
    requireStaff();
    const classes = await visibleClassIds();
    const isAdmin = getMockActor().role === 'admin';
    const rows = [];
    for (const att of __attemptsDb.all()) {
      await __attemptsDb.finalizeExpired(att);
      if (att.status === 'in_progress' || att.gradingStatus === 'not_required') continue;
      if (assessmentId && att.assessmentId !== Number(assessmentId)) continue;
      const a = await assessmentsMock.get(att.assessmentId).catch(() => null);
      if (!a || (a.isPublicPractice ? !isAdmin : !classes.has(a.classId))) continue;
      const done = att.gradingStatus === 'completed';
      if ((status === 'pending' && done) || (status === 'completed' && !done)) continue;
      rows.push(summary(att, a, classes.get(a.classId)));
    }
    // Bài nộp sớm chấm trước
    rows.sort((x, y) => String(x.submittedAt).localeCompare(String(y.submittedAt)));
    return delay(rows);
  },

  /** Chi tiết một lượt cho người chấm: đủ câu trả lời, đáp án, rubric. */
  async get(attemptId) {
    const { att, a, className } = await loadScoped(attemptId);
    return delay({
      ...summary(att, a, className),
      overallFeedback: att.overallFeedback ?? '',
      canGrade: ['admin', 'teacher'].includes(getMockActor().role),
      sections: a.sections.map((s) => ({
        id: s.id, skill: s.skill, title: s.title,
        questions: s.questions.map((q) => ({
          id: q.id, questionType: q.questionType, points: q.points, content: q.contentSnapshot,
          answerKey: q.answerKeySnapshot, rubric: q.rubricSnapshot,
          answer: att.answers?.[q.id]?.answer ?? null,
          manual: MANUAL.includes(q.questionType),
          ...(att.graded?.[q.id] || {}),
        })),
      })),
    });
  },

  /** Chấm một câu tự luận. body = { rubricScores: [{ name, score }], score, feedback } */
  async gradeAnswer(attemptId, assessmentQuestionId, body) {
    const me = requireStaff({ write: true });
    const { att, a } = await loadScoped(attemptId, { write: true });
    if (att.status === 'in_progress') throw err(409, 'CONFLICT', 'Học viên chưa nộp bài.');
    const q = a.sections.flatMap((s) => s.questions).find((x) => x.id === Number(assessmentQuestionId));
    if (!q || !MANUAL.includes(q.questionType)) throw err(404, 'NOT_FOUND', 'Không có câu tự luận này trong bài.');

    const details = [];
    const score = Number(body.score);
    if (body.score === '' || body.score == null || !(score >= 0 && score <= q.points)) {
      details.push({ in: 'body', field: 'score', message: `Điểm phải từ 0 đến ${q.points}` });
    }
    const criteria = q.rubricSnapshot?.criteria || [];
    (body.rubricScores || []).forEach((r, i) => {
      const c = criteria.find((x) => x.name === r.name);
      if (r.score !== null && r.score !== '' && !(Number(r.score) >= 0 && Number(r.score) <= (c?.maxScore ?? 0))) {
        details.push({ in: 'body', field: `rubricScores.${i}`, message: `${r.name}: điểm phải từ 0 đến ${c?.maxScore ?? 0}` });
      }
    });
    if (details.length) throw err(422, 'VALIDATION_ERROR', 'Please check the submitted fields.', details);

    att.graded[q.id] = {
      ...att.graded[q.id],
      manualScore: round2(score), finalScore: round2(score),
      rubricScores: (body.rubricScores || []).map((r) => ({ name: r.name, score: r.score === '' || r.score == null ? null : Number(r.score) })),
      feedback: body.feedback?.trim() || null,
      gradingStatus: 'graded', gradedBy: { id: me.id, fullName: me.fullName }, gradedAt: new Date().toISOString(),
    };
    // Đã chấm lại sau khi hoàn tất -> cập nhật luôn điểm tổng.
    if (att.gradingStatus === 'completed') recompute(att, a);
    else att.gradingStatus = 'partial';
    __attemptsDb.save();
    return delay(att.graded[q.id]);
  },

  /** Lưu nhận xét chung và (nếu complete=true) hoàn tất chấm. */
  async finish(attemptId, { overallFeedback, complete }) {
    const me = requireStaff({ write: true });
    const { att, a } = await loadScoped(attemptId, { write: true });
    att.overallFeedback = overallFeedback?.trim() || null;
    if (complete) {
      const left = manualQuestions(a).filter((q) => att.graded?.[q.id]?.gradingStatus !== 'graded');
      if (left.length) throw err(409, 'CONFLICT', `Còn ${left.length} câu tự luận chưa chấm.`);
      recompute(att, a);
      att.gradedBy = { id: me.id, fullName: me.fullName };
      att.gradedAt = new Date().toISOString();
    }
    __attemptsDb.save();
    return gradingMock.get(attemptId);
  },

  /** Kết quả cả lớp của một đề (lượt cao điểm nhất của mỗi học viên + số lượt). */
  async assessmentResults(assessmentId) {
    requireStaff();
    const a = await assessmentsMock.get(assessmentId);
    const classes = await visibleClassIds();
    if (a.isPublicPractice ? getMockActor().role !== 'admin' : !classes.has(a.classId)) throw err(403, 'FORBIDDEN', 'Không có quyền.');
    const byStudent = new Map();
    for (const att of __attemptsDb.all().filter((x) => x.assessmentId === a.id)) {
      await __attemptsDb.finalizeExpired(att);
      const list = byStudent.get(att.studentId) || [];
      list.push(att);
      byStudent.set(att.studentId, list);
    }
    const rows = [...byStudent.values()].map((list) => {
      const done = list.filter((x) => x.status !== 'in_progress');
      const best = [...done].sort((x, y) => (y.totalScore ?? y.objectiveScore ?? -1) - (x.totalScore ?? x.objectiveScore ?? -1))[0];
      return { ...summary(best || list[0], a, classes.get(a.classId)), attempts: list.length };
    });
    const scored = rows.filter((r) => r.totalScore != null);
    return delay({
      assessment: { id: a.id, title: a.title, maxScore: a.totalPoints, classId: a.classId, className: classes.get(a.classId) ?? null },
      rows: rows.sort((x, y) => x.student.fullName.localeCompare(y.student.fullName)),
      stats: {
        submitted: rows.filter((r) => r.status !== 'in_progress').length,
        pendingGrading: rows.filter((r) => r.gradingStatus === 'pending' || r.gradingStatus === 'partial').length,
        average: scored.length ? round2(scored.reduce((t, r) => t + r.totalScore, 0) / scored.length) : null,
      },
    });
  },
};

function recompute(att, a) {
  const manual = manualQuestions(a);
  const teacherScore = round2(manual.reduce((t, q) => t + (att.graded[q.id]?.finalScore ?? 0), 0));
  Object.assign(att, {
    teacherScore,
    totalScore: round2((att.objectiveScore ?? 0) + teacherScore),
    gradingStatus: 'completed',
    status: 'graded',
  });
}
