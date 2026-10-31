/**
 * API GIẢ cho trang Thống kê (PRD 5.9 PROGRESS-03, API_CONTRACT mục 8: GET /analytics/overview).
 * Tắt bằng VITE_USE_MOCK_ANALYTICS=false.
 *
 * Số liệu là THẬT, không bịa (PRD AI-02):
 *  - Khóa học, lớp, sĩ số, % hoàn thành bài học: gọi API thật (/courses, /classes, /classes/:id/progress).
 *  - Đề, lượt làm, điểm: lấy từ dữ liệu giả của đề/lượt làm (localStorage), vì 2 module đó BE chưa có.
 * Backend thật nên tính toàn bộ bằng SQL (GROUP BY) và trả đúng hình dạng dưới đây.
 */
import { api, ApiError } from '../client';
import { assessmentsMock } from './assessmentsMock';
import { __attemptsDb, getMockActor } from './attemptsMock';

const round1 = (n) => Math.round(n * 10) / 10;
const pct = (got, max) => (max ? round1((got / max) * 100) : null);
const avg = (xs) => (xs.length ? round1(xs.reduce((t, x) => t + x, 0) / xs.length) : null);
const SKILLS = ['listening', 'reading', 'writing', 'speaking'];
const BANDS = [
  { label: 'Dưới 50%', min: 0, max: 50 },
  { label: '50–64%', min: 50, max: 65 },
  { label: '65–79%', min: 65, max: 80 },
  { label: '80–100%', min: 80, max: 101 },
];
const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/** Gọi đủ các trang của một API danh sách. */
async function all(path, query = {}) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const res = await api.get(path, { ...query, page, pageSize: 100 });
    out.push(...res.data);
    if (page >= (res.pagination?.totalPages || 1)) return out;
  }
}

export const analyticsMock = {
  /** query = { courseId?, classId? } — lọc phạm vi. */
  async overview({ courseId, classId } = {}) {
    const me = getMockActor();
    if (!me || !['admin', 'manager'].includes(me.role)) {
      throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Chỉ Admin và Cán bộ quản lý xem thống kê.' });
    }

    // ---- 1. Phạm vi lớp (API thật) ----
    const [courses, allClasses] = await Promise.all([all('/courses'), all('/classes')]);
    const classes = allClasses.filter((c) => (!courseId || c.courseId === Number(courseId)) && (!classId || c.id === Number(classId)));
    const classIds = new Set(classes.map((c) => c.id));
    const progress = await Promise.all(classes.map((c) => api.get(`/classes/${c.id}/progress`).then((r) => r.data).catch(() => null)));

    // ---- 2. Đề và lượt làm trong phạm vi (dữ liệu giả) ----
    const assessments = (await assessmentsMock.list({ pageSize: 1000 })).data.filter((a) => a.status !== 'draft' && classIds.has(a.classId));
    const full = new Map();
    for (const a of assessments) full.set(a.id, await assessmentsMock.get(a.id));
    const attempts = [];
    for (const att of __attemptsDb.all()) {
      if (!full.has(att.assessmentId)) continue;
      await __attemptsDb.finalizeExpired(att);
      if (att.status !== 'in_progress') attempts.push(att);
    }
    const scorePct = (att) => (att.totalScore != null ? pct(att.totalScore, att.maxScore) : null); // null = còn chờ chấm
    const pendingOf = (list) => list.filter((x) => x.gradingStatus === 'pending' || x.gradingStatus === 'partial').length;

    // ---- 3. Học viên & hoàn thành bài học ----
    const students = new Map(); // studentId -> % hoàn thành cao nhất trong các lớp
    progress.forEach((p) => p?.students.forEach((s) => students.set(s.student.id, Math.max(students.get(s.student.id) ?? 0, s.percent))));
    const completion = [...students.values()];

    // ---- 4. Điểm theo kỹ năng: tổng điểm đạt / tổng điểm tối đa của các câu đã có điểm ----
    const skillAcc = Object.fromEntries(SKILLS.map((s) => [s, { got: 0, max: 0, answers: 0 }]));
    for (const att of attempts) {
      for (const sec of full.get(att.assessmentId).sections) {
        for (const q of sec.questions) {
          const g = att.graded?.[q.id];
          if (g?.finalScore == null) continue; // câu tự luận chưa chấm: bỏ qua
          const acc = skillAcc[sec.skill];
          acc.got += Number(g.finalScore);
          acc.max += Number(q.points);
          acc.answers += 1;
        }
      }
    }

    const scored = attempts.map(scorePct).filter((x) => x != null);
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - 13);
    const perDay = new Map();
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(since);
      d.setDate(d.getDate() + i);
      perDay.set(dayKey(d), 0);
    }
    attempts.forEach((att) => { const k = dayKey(att.submittedAt); if (perDay.has(k)) perDay.set(k, perDay.get(k) + 1); });

    return {
      generatedAt: new Date().toISOString(),
      scope: { courseId: courseId ? Number(courseId) : null, classId: classId ? Number(classId) : null },
      totals: {
        courses: courseId ? 1 : courses.filter((c) => c.status === 'published').length,
        classes: classes.length,
        activeClasses: classes.filter((c) => c.status === 'active').length,
        students: students.size,
        publishedAssessments: assessments.length,
        submittedAttempts: attempts.length,
        pendingGrading: pendingOf(attempts),
      },
      learning: {
        averageCompletion: avg(completion) ?? 0,
        completedStudents: completion.filter((x) => x >= 100).length,
        notStartedStudents: completion.filter((x) => x === 0).length,
      },
      scores: {
        averagePercent: avg(scored),
        gradedAttempts: scored.length,
        bySkill: SKILLS.map((s) => ({ skill: s, answers: skillAcc[s].answers, averagePercent: pct(skillAcc[s].got, skillAcc[s].max) })),
        distribution: BANDS.map((b) => ({ label: b.label, count: scored.filter((x) => x >= b.min && x < b.max).length })),
      },
      activity: [...perDay].map(([date, submitted]) => ({ date, submitted })),
      classes: classes.map((c, i) => {
        const mineA = assessments.filter((a) => a.classId === c.id);
        const mine = attempts.filter((att) => mineA.some((a) => a.id === att.assessmentId));
        return {
          classId: c.id, code: c.code, name: c.name, courseTitle: c.courseTitle, status: c.status,
          studentCount: progress[i]?.studentCount ?? c.activeStudentCount ?? 0,
          averageCompletion: progress[i]?.averagePercent ?? null,
          assessments: mineA.length, submittedAttempts: mine.length,
          averageScorePercent: avg(mine.map(scorePct).filter((x) => x != null)),
          pendingGrading: pendingOf(mine),
        };
      }),
      assessments: assessments.map((a) => {
        const mine = attempts.filter((att) => att.assessmentId === a.id);
        const cls = classes.find((c) => c.id === a.classId);
        const idx = classes.indexOf(cls);
        return {
          assessmentId: a.id, title: a.title, assessmentType: a.assessmentType, classId: a.classId, className: cls?.name ?? null,
          studentCount: progress[idx]?.studentCount ?? cls?.activeStudentCount ?? 0,
          studentsSubmitted: new Set(mine.map((x) => x.studentId)).size,
          submittedAttempts: mine.length,
          averageScorePercent: avg(mine.map(scorePct).filter((x) => x != null)),
          pendingGrading: pendingOf(mine),
          closesAt: a.closesAt ?? null,
        };
      }),
    };
  },
};
