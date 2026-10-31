/**
 * API GIẢ cho lượt làm bài (bảng assessment_attempts, attempt_answers). Tắt bằng VITE_USE_MOCK_ATTEMPTS=false.
 *
 * Mô phỏng các quy tắc PRD 5.6–5.7 mà backend thật PHẢI làm phía server:
 *  - ATTEMPT-01/05: bắt đầu idempotent — đang có lượt dở thì trả lại lượt đó, không tạo trùng.
 *  - ATTEMPT-02: deadline do server tính (startedAt + timeLimit, không quá closesAt). Đồng hồ FE chỉ để hiển thị.
 *  - ATTEMPT-03: autosave từng câu, gửi lại nhiều lần vẫn an toàn (upsert). Quá hạn + 5s ân hạn -> 409 ATTEMPT_EXPIRED.
 *  - ATTEMPT-04/05: nộp bài idempotent; quá hạn mà chưa nộp thì tự chốt 'auto_submitted' (kể cả khi đã đóng trình duyệt).
 *  - ATTEMPT-06 / QB-04: dữ liệu gửi học viên KHÔNG có đáp án/rubric.
 *  - GRADE-04: kết quả chỉ hiện theo releasePolicy của đề.
 */
import { api, ApiError } from '../client';
import { assessmentsMock } from './assessmentsMock';
import { gradeAnswer } from './grading';

const KEY = 'mock.attempts.v1';
const GRACE_MS = 5000; // system_settings: attempt.autosave_grace_seconds = 5

let actor = null; // người đang đăng nhập — AuthContext gán qua setMockActor (backend thật đọc từ token)
export const setMockActor = (user) => { actor = user; };
export const getMockActor = () => actor;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}
let db = load();
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* bỏ qua */
  }
}

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
const err = (status, code, message) => new ApiError({ status, code, message });
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function requireStudent() {
  if (!actor) throw err(401, 'UNAUTHENTICATED', 'Not signed in.');
  if (actor.role !== 'student') throw err(403, 'FORBIDDEN', 'Only students can take assessments.');
  return actor;
}

/** Lớp học viên đang học — lấy từ API THẬT /classes (server tự lọc theo ghi danh). */
async function myClassIds() {
  const res = await api.get('/classes', { pageSize: 100 });
  return new Set(res.data.map((c) => c.id));
}

function windowState(a, now = Date.now()) {
  if (a.opensAt && now < new Date(a.opensAt).getTime()) return 'not_open';
  if (a.closesAt && now > new Date(a.closesAt).getTime()) return 'closed';
  return 'open';
}

/** Kết quả đã được phép xem chưa (GRADE-04). */
function isReleased(a, att) {
  if (att.status === 'in_progress') return false;
  switch (a.releasePolicy) {
    case 'after_submit': return true;
    case 'after_grading': return att.gradingStatus === 'not_required' || att.gradingStatus === 'completed';
    case 'after_close': return !!a.closesAt && Date.now() > new Date(a.closesAt).getTime();
    case 'manual': return !!a.resultsReleased;
    default: return false;
  }
}

const allQuestions = (a) => a.sections.flatMap((s) => s.questions);

/** Chốt bài: chấm tự động câu khách quan, câu tự luận chuyển sang chờ giáo viên chấm. */
async function finalize(att, status) {
  const a = await assessmentsMock.get(att.assessmentId);
  let objective = 0;
  let pending = 0;
  att.graded = {};
  for (const q of allQuestions(a)) {
    const answer = att.answers[q.id]?.answer ?? null;
    const g = gradeAnswer(q.questionType, q.answerKeySnapshot, answer, q.points);
    if (g.autoGraded) objective += g.score;
    else pending += 1;
    att.graded[q.id] = {
      isCorrect: g.isCorrect, autoScore: g.autoGraded ? g.score : null, manualScore: null,
      finalScore: g.autoGraded ? g.score : null, feedback: null, gradingStatus: g.autoGraded ? 'not_required' : 'pending',
    };
  }
  const end = Math.min(Date.now(), att.deadlineAt ? new Date(att.deadlineAt).getTime() : Infinity);
  Object.assign(att, {
    status,
    submittedAt: new Date(end).toISOString(),
    timeSpentSeconds: Math.round((end - new Date(att.startedAt).getTime()) / 1000),
    objectiveScore: Math.round(objective * 100) / 100,
    teacherScore: pending ? null : 0,
    totalScore: pending ? null : Math.round(objective * 100) / 100,
    maxScore: allQuestions(a).reduce((t, q) => t + Number(q.points), 0),
    gradingStatus: pending ? 'pending' : 'not_required',
  });
}

/** "Cron" mô phỏng: lượt quá hạn mà chưa nộp thì tự chốt. Backend thật chạy job định kỳ. */
async function finalizeExpired(att) {
  if (att.status === 'in_progress' && att.deadlineAt && Date.now() > new Date(att.deadlineAt).getTime() + GRACE_MS) {
    await finalize(att, 'auto_submitted');
    save();
  }
}

function findOwn(attemptId) {
  const me = requireStudent();
  const att = db.find((x) => x.id === Number(attemptId));
  if (!att) throw err(404, 'NOT_FOUND', 'Attempt not found.');
  if (att.studentId !== me.id) throw err(403, 'FORBIDDEN', 'Not your attempt.');
  return att;
}

/** Dữ liệu đề cho học viên: chỉ nội dung (snapshot), theo thứ tự đã xáo của lượt này, KHÔNG đáp án. */
function studentView(a, att) {
  return {
    id: att.id, assessmentId: a.id, attemptNo: att.attemptNo, status: att.status,
    startedAt: att.startedAt, deadlineAt: att.deadlineAt, submittedAt: att.submittedAt ?? null,
    serverNow: new Date().toISOString(), // để FE tính lệch giờ máy so với server
    assessment: { title: a.title, assessmentType: a.assessmentType, instructions: a.instructions, timeLimitMinutes: a.timeLimitMinutes },
    sections: a.sections.map((s) => ({
      id: s.id, skill: s.skill, title: s.title, instructions: s.instructions,
      questions: (att.layout[s.id] || s.questions.map((q) => q.id)).map((qid) => {
        const q = s.questions.find((x) => x.id === qid);
        const content = structuredClone(q.contentSnapshot);
        const order = att.optionOrder[q.id];
        if (order && content.options) content.options = order.map((id) => content.options.find((o) => o.id === id)).filter(Boolean);
        return { id: q.id, questionType: q.questionType, points: q.points, content };
      }),
    })),
    answers: Object.fromEntries(Object.entries(att.answers).map(([k, v]) => [k, v.answer])),
  };
}

export const attemptsMock = {
  /** Đề học viên được làm (lớp đang học + luyện tập công khai) kèm tình trạng các lượt của mình. */
  async available() {
    const me = requireStudent();
    const classIds = await myClassIds();
    const all = await assessmentsMock.list({ status: 'published', pageSize: 100 });
    const rows = [];
    for (const a of all.data) {
      if (!a.isPublicPractice && !classIds.has(a.classId)) continue;
      const mine = db.filter((x) => x.assessmentId === a.id && x.studentId === me.id);
      for (const m of mine) await finalizeExpired(m);
      rows.push({
        ...a,
        window: windowState(a),
        attemptsUsed: mine.length,
        inProgressAttemptId: mine.find((m) => m.status === 'in_progress')?.id ?? null,
        lastAttemptId: mine.at(-1)?.id ?? null,
      });
    }
    return delay(rows);
  },

  async start(assessmentId) {
    const me = requireStudent();
    const a = await assessmentsMock.get(assessmentId);
    if (a.status !== 'published') throw err(404, 'NOT_FOUND', 'Assessment not found.');
    if (!a.isPublicPractice && !(await myClassIds()).has(a.classId)) throw err(403, 'FORBIDDEN', 'Bạn không thuộc lớp được giao đề này.');
    const mine = db.filter((x) => x.assessmentId === a.id && x.studentId === me.id);
    for (const m of mine) await finalizeExpired(m);
    const open = mine.find((m) => m.status === 'in_progress');
    if (open) return delay(studentView(a, open)); // idempotent: trả lại lượt đang làm
    const w = windowState(a);
    if (w === 'not_open') throw err(409, 'CONFLICT', 'Đề chưa mở.');
    if (w === 'closed') throw err(409, 'CONFLICT', 'Đề đã đóng.');
    if (mine.length >= a.maxAttempts) throw err(409, 'CONFLICT', `Bạn đã dùng hết ${a.maxAttempts} lượt làm bài.`);

    const startedAt = new Date();
    let deadline = a.timeLimitMinutes ? startedAt.getTime() + a.timeLimitMinutes * 60000 : null;
    if (a.closesAt) deadline = Math.min(deadline ?? Infinity, new Date(a.closesAt).getTime());
    const att = {
      id: Math.max(0, ...db.map((x) => x.id)) + 1, assessmentId: a.id, studentId: me.id, studentName: me.fullName,
      attemptNo: mine.length + 1, status: 'in_progress', startedAt: startedAt.toISOString(),
      deadlineAt: Number.isFinite(deadline) ? new Date(deadline).toISOString() : null,
      answers: {},
      layout: Object.fromEntries(a.sections.map((s) => [s.id, a.randomizeQuestions ? shuffle(s.questions.map((q) => q.id)) : s.questions.map((q) => q.id)])),
      optionOrder: a.shuffleOptions
        ? Object.fromEntries(allQuestions(a).filter((q) => q.questionType === 'multiple_choice').map((q) => [q.id, shuffle(q.contentSnapshot.options.map((o) => o.id))]))
        : {},
    };
    db.push(att);
    save();
    return delay(studentView(a, att));
  },

  async get(attemptId) {
    const att = findOwn(attemptId);
    await finalizeExpired(att);
    return delay(studentView(await assessmentsMock.get(att.assessmentId), att));
  },

  /** Autosave một câu (upsert). */
  async saveAnswer(attemptId, assessmentQuestionId, answer) {
    const att = findOwn(attemptId);
    if (att.status !== 'in_progress') throw err(409, 'ATTEMPT_ALREADY_SUBMITTED', 'Bài đã nộp.');
    if (att.deadlineAt && Date.now() > new Date(att.deadlineAt).getTime() + GRACE_MS) {
      await finalizeExpired(att);
      throw err(409, 'ATTEMPT_EXPIRED', 'Đã hết giờ làm bài.');
    }
    att.answers[assessmentQuestionId] = { answer, savedAt: new Date().toISOString() };
    save();
    return delay({ assessmentQuestionId: Number(assessmentQuestionId), savedAt: att.answers[assessmentQuestionId].savedAt });
  },

  /** Nộp bài — gọi lại nhiều lần vẫn trả cùng kết quả. */
  async submit(attemptId) {
    const att = findOwn(attemptId);
    await finalizeExpired(att);
    if (att.status === 'in_progress') {
      // Server tự quyết: nộp lúc đã chạm hạn (đồng hồ FE về 0) = tự nộp; trước hạn = học viên nộp.
      const late = att.deadlineAt && Date.now() >= new Date(att.deadlineAt).getTime();
      await finalize(att, late ? 'auto_submitted' : 'submitted');
      save();
    }
    return delay({ id: att.id, status: att.status, submittedAt: att.submittedAt });
  },

  /** Kết quả theo chính sách công bố. Chưa được xem -> chỉ trạng thái. */
  async result(attemptId) {
    const att = findOwn(attemptId);
    await finalizeExpired(att);
    const a = await assessmentsMock.get(att.assessmentId);
    const base = {
      id: att.id, assessmentId: a.id, title: a.title, attemptNo: att.attemptNo, status: att.status,
      startedAt: att.startedAt, submittedAt: att.submittedAt ?? null, timeSpentSeconds: att.timeSpentSeconds ?? null,
      gradingStatus: att.gradingStatus ?? null, releasePolicy: a.releasePolicy, maxScore: att.maxScore ?? null,
    };
    if (!isReleased(a, att)) return delay({ ...base, released: false });
    return delay({
      ...base,
      released: true,
      objectiveScore: att.objectiveScore, teacherScore: att.teacherScore, totalScore: att.totalScore,
      overallFeedback: att.overallFeedback ?? null,
      sections: a.sections.map((s) => ({
        id: s.id, skill: s.skill, title: s.title,
        questions: s.questions.map((q) => ({
          id: q.id, questionType: q.questionType, points: q.points, content: q.contentSnapshot,
          answer: att.answers[q.id]?.answer ?? null,
          // Đã công bố kết quả mới gửi đáp án đúng + giải thích.
          answerKey: q.answerKeySnapshot, explanation: q.explanationSnapshot ?? null,
          ...att.graded[q.id],
        })),
      })),
    });
  },

  /** Lịch sử các lượt của chính học viên. */
  async mine() {
    const me = requireStudent();
    const rows = [];
    for (const att of db.filter((x) => x.studentId === me.id).sort((x, y) => y.id - x.id)) {
      await finalizeExpired(att);
      const a = await assessmentsMock.get(att.assessmentId).catch(() => null);
      if (!a) continue;
      const released = isReleased(a, att);
      rows.push({
        id: att.id, assessmentId: a.id, title: a.title, assessmentType: a.assessmentType, attemptNo: att.attemptNo,
        status: att.status, startedAt: att.startedAt, submittedAt: att.submittedAt ?? null, gradingStatus: att.gradingStatus ?? null,
        released, totalScore: released ? att.totalScore : null, objectiveScore: released ? att.objectiveScore : null, maxScore: att.maxScore ?? null,
      });
    }
    return delay(rows);
  },
};

// Dùng cho màn chấm bài của giáo viên (bước sau) — export dữ liệu nội bộ cho mock khác.
// Dùng chung cho gradingMock (màn chấm bài của giáo viên): đọc/ghi cùng dữ liệu lượt làm bài.
export const __attemptsDb = { all: () => db, save, finalizeExpired };
