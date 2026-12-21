'use strict';
const { studentUsername, isInternalEmail } = require('../utils/studentIdentity');
const { errors } = require('../utils/errors');
const { iso } = require('../utils/dto');
const agg = require('../modules/analytics/aggregate');

const DAY_MS = 86_400_000;
const DAILY_DAYS = 14; // chuỗi "lượt nộp theo ngày" của tổng quan
const RECENT_DAYS = 30; // "lượt nộp gần đây" = 30 ngày gần nhất (PRD 13.2 mục 3)
const ROLES = ['admin', 'manager', 'teacher', 'student'];

/**
 * Thống kê (M10). Chỉ ĐỌC, không audit (không đổi dữ liệu).
 *
 * Phân quyền (PRD mục 3): tổng quan Admin/Manager; thống kê lớp Admin/Manager + giáo viên CỦA LỚP đó; dashboard chỉ của chính học viên.
 * Route đã chặn thô theo vai trò; ở đây kiểm tra thêm theo tài nguyên (giáo viên lớp khác nhận 403) — đúng mô hình các service khác.
 */
function createAnalyticsService({ analyticsRepo, classRepo, assessmentRepo, access, now = () => new Date() }) {
  const group = (rows, keyFn) => { const m = new Map(); for (const r of rows) { const k = keyFn(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

  return {
    /** Tổng quan toàn hệ thống (Admin/Manager). */
    async overview() {
      const at = now();
      const since = new Date(at.getTime() - RECENT_DAYS * DAY_MS);
      // Chuỗi theo ngày: DAILY_DAYS ngày UTC gần nhất, ngày cuối là hôm nay; ngày không có lượt vẫn có mặt với số 0.
      const dayStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - (DAILY_DAYS - 1) * DAY_MS);
      const [counts, skillRows, byDay] = await Promise.all([
        analyticsRepo.overviewCounts({ since }), analyticsRepo.skillRowsAll(), analyticsRepo.submissionsByDay({ since: dayStart }),
      ]);
      const dayMap = new Map(byDay.map((d) => [d.day, d.count]));
      const dailySeries = Array.from({ length: DAILY_DAYS }, (_, i) => {
        const date = new Date(dayStart.getTime() + i * DAY_MS).toISOString().slice(0, 10);
        return { date, count: dayMap.get(date) ?? 0 };
      });
      const byRole = Object.fromEntries(ROLES.map((r) => [r, 0]));
      for (const u of counts.usersByRole) if (u.roleCode in byRole) byRole[u.roleCode] = u.count;
      return {
        generatedAt: iso(at),
        users: { total: Object.values(byRole).reduce((s, n) => s + n, 0), byRole },
        activeClasses: counts.activeClasses,
        recentSubmissions: { days: RECENT_DAYS, count: counts.submissionsSince },
        dailySubmissions: { days: DAILY_DAYS, series: dailySeries },
        pendingGradingCount: counts.pendingGradingCount,
        // Gộp trên MỌI lượt đã chấm xong (không chỉ lượt tốt nhất): tổng điểm / tổng điểm tối đa của kỹ năng đó.
        skills: agg.mergeSkillRows(skillRows),
      };
    },

    /** Thống kê một lớp (Admin/Manager/giáo viên của lớp). Học viên bị chặn ở route và ở assertCanViewClassRoster. */
    async classAnalytics(actor, classId, { internals = false } = {}) {
      const cls = await classRepo.findById(classId);
      if (!cls) throw errors.notFound('Class not found.');
      await access.assertCanViewClassRoster(actor, cls);
      const at = now();

      const [roster, assessments, allAttempts] = await Promise.all([
        analyticsRepo.rosterOfClass(classId), analyticsRepo.publishedAssessmentsOfClass(classId), analyticsRepo.listAttemptsOfClass(classId),
      ]);
      // Chỉ xét đề đang published: đề lưu trữ không còn nằm trong báo cáo hiện hành.
      const published = new Set(assessments.map((a) => a.assessmentId));
      const attempts = allAttempts.filter((r) => published.has(r.attempt.assessmentId)).map((r) => r.attempt);

      const countable = attempts.filter(agg.isCountable);
      const bests = agg.pickBestPerStudentAssessment(countable); // staff thấy mọi lượt đã chấm xong, không phụ thuộc công bố
      const bestPct = (b) => agg.percentOf(b.best.totalScore, b.best.maxScore);

      const attemptsByAssessment = group(attempts, (a) => a.assessmentId);
      const attemptsByStudent = group(attempts, (a) => a.studentId);

      const byAssessment = assessments.map((a) => {
        const mine = attemptsByAssessment.get(a.assessmentId) ?? [];
        const done = [...bests.entries()].filter(([k]) => k.endsWith(`:${a.assessmentId}`)).map(([, b]) => b);
        return {
          id: a.assessmentId, title: a.title, type: a.type, closesAt: iso(a.closesAt),
          studentCount: roster.length,
          attemptedStudents: new Set(mine.filter(agg.isFinished).map((x) => x.studentId)).size,
          submittedAttempts: mine.filter(agg.isFinished).length, // số LƯỢT đã chốt (khác attemptedStudents là số học viên)
          gradedStudents: done.length,
          pendingGradingCount: mine.filter(agg.isPendingGrading).length,
          averageBestPercentage: agg.average(done.map(bestPct)),
        };
      });

      const students = roster.map((s) => {
        const mine = attemptsByStudent.get(s.studentId) ?? [];
        const done = [...bests.entries()].filter(([k]) => k.startsWith(`${s.studentId}:`)).map(([, b]) => b);
        const submitted = mine.filter(agg.isFinished).map((x) => x.submittedAt).filter(Boolean).sort((x, y) => new Date(y) - new Date(x));
        return {
          id: s.studentId, fullName: s.fullName, email: s.email,
          username: studentUsername(s.studentId), hasContactEmail: !isInternalEmail(s.email),
          gradedAssessments: done.length, averageBestPercentage: agg.average(done.map(bestPct)),
          pendingGradingCount: mine.filter(agg.isPendingGrading).length, lastSubmittedAt: iso(submitted[0] ?? null),
        };
      });

      const bestIds = [...bests.values()].map((b) => b.best.attemptId);
      const skillRows = bestIds.length ? await analyticsRepo.skillBreakdown(bestIds) : [];

      // Tình trạng nộp bài tập (LESSON-05): mỗi đề `assignment`, mỗi học viên một trạng thái.
      const assignments = assessments.filter((a) => a.type === 'assignment').map((a) => {
        const mine = group(attemptsByAssessment.get(a.assessmentId) ?? [], (x) => x.studentId);
        const rows = roster.map((s) => ({ id: s.studentId, fullName: s.fullName, state: agg.submissionState(mine.get(s.studentId) ?? [], a, at) }));
        const count = (st) => rows.filter((r) => r.state === st).length;
        return {
          id: a.assessmentId, title: a.title, closesAt: iso(a.closesAt),
          counts: { submitted: count('submitted'), inProgress: count('in_progress'), notStarted: count('not_started'), overdue: count('overdue') },
          students: rows,
        };
      });

      const data = {
        generatedAt: iso(at),
        class: { id: cls.classId, code: cls.code, name: cls.name, status: cls.status },
        studentCount: roster.length,
        gradedAssessmentCount: bests.size,
        pendingGradingCount: attempts.filter(agg.isPendingGrading).length,
        submittedAttempts: attempts.filter(agg.isFinished).length,
        averageBestPercentage: agg.average([...bests.values()].map(bestPct)),
        // Phân bố % của các lượt TỐT NHẤT (mỗi học viên × đề một phần tử), cùng tập với averageBestPercentage.
        scoreDistribution: agg.scoreBands([...bests.values()].map(bestPct)),
        skills: agg.mergeSkillRows(skillRows),
        assessments: byAssessment, students, assignments,
      };
      // internals: dùng lại các phép tính trung gian cho việc XUẤT Excel (classResultsExport) mà không truy vấn/tính lại lần hai.
      return internals ? { data, roster, assessments, attempts, bests } : data;
    },

    /**
     * Bảng kết quả của MỘT đề (Admin/Manager/giáo viên của lớp): mỗi học viên còn ghi danh một dòng với lượt tốt nhất,
     * số lượt và trạng thái. Dùng lại đúng phép tính của thống kê lớp (classAnalytics) nên hai nơi không bao giờ lệch số:
     * lượt chờ chấm không có điểm, học viên đã rút khỏi lớp không xuất hiện, không quy đổi band.
     * Chỉ đề đã publish của một LỚP (đề luyện tập công khai không có danh sách học viên để đối chiếu).
     * `state`: graded | pending_grading | in_progress | not_started | no_score (cùng nghĩa với xuất Excel).
     */
    async assessmentResults(actor, assessmentId) {
      const a = await assessmentRepo.findById(assessmentId);
      if (!a || a.status === 'draft') throw errors.notFound('Assessment not found.');
      if (a.classId == null) throw errors.notFound('Results by student are only available for class assessments.');
      if (a.status !== 'published') throw errors.conflict('Results are only available for published assessments.', 'ASSESSMENT_NOT_PUBLISHED');
      const { data, roster, attempts, bests } = await this.classAnalytics(actor, a.classId, { internals: true });
      const mineAll = attempts.filter((x) => x.assessmentId === assessmentId);
      const byStudent = group(mineAll, (x) => x.studentId);
      const students = roster.map((s) => {
        const mine = byStudent.get(s.studentId) ?? [];
        const b = bests.get(`${s.studentId}:${assessmentId}`);
        const finished = mine.filter(agg.isFinished);
        const state = b ? 'graded' : mine.some(agg.isPendingGrading) ? 'pending_grading' : mine.some((x) => x.status === 'in_progress') ? 'in_progress' : finished.length ? 'no_score' : 'not_started';
        const last = finished.map((x) => x.submittedAt).filter(Boolean).sort((x, y) => new Date(y) - new Date(x))[0] ?? null;
        return {
          id: s.studentId, fullName: s.fullName, email: s.email, state,
          attemptCount: mine.length, finishedCount: finished.length, pendingGradingCount: mine.filter(agg.isPendingGrading).length,
          // Lượt chờ chấm cũ nhất (để màn hình dẫn thẳng tới trang chấm); null nếu không có lượt nào chờ chấm.
          pendingAttemptId: mine.filter(agg.isPendingGrading).sort((x, y) => x.attemptNo - y.attemptNo)[0]?.attemptId ?? null,
          // gradingStatus của lượt tốt nhất: 'completed' = có câu giáo viên đã chấm, 'not_required' = chỉ có câu máy chấm.
          best: b ? { attemptId: b.best.attemptId, attemptNo: b.best.attemptNo, rawScore: b.best.totalScore, maxScore: b.best.maxScore, percentage: agg.percentOf(b.best.totalScore, b.best.maxScore), gradingStatus: b.best.gradingStatus } : null,
          lastSubmittedAt: iso(last),
        };
      });
      const summary = data.assessments.find((x) => x.id === assessmentId);
      return {
        generatedAt: data.generatedAt,
        assessment: { id: a.assessmentId, title: a.title, type: a.type, classId: a.classId, className: a.className, closesAt: iso(a.closesAt), releasePolicy: a.releasePolicy, resultsReleased: a.resultsReleased },
        summary: {
          studentCount: summary.studentCount, attemptedStudents: summary.attemptedStudents, gradedStudents: summary.gradedStudents,
          pendingGradingCount: summary.pendingGradingCount, averageBestPercentage: summary.averageBestPercentage,
        },
        students,
      };
    },

    /**
     * Dữ liệu để XUẤT kết quả lớp ra Excel (IO-02): mỗi (học viên, đề đang published) một dòng với điểm của LƯỢT TỐT NHẤT (điểm thô, tối đa, %).
     * Cùng quyền và cùng quy tắc tính với thống kê lớp (lượt chờ chấm không có điểm, chỉ học viên còn ghi danh, không band).
     * `state`: graded (có điểm) | pending_grading | in_progress | not_started | no_score (đã nộp nhưng đề không có điểm tối đa).
     */
    async classResultsExport(actor, classId) {
      const { data, roster, assessments, attempts, bests } = await this.classAnalytics(actor, classId, { internals: true });
      const cells = [];
      for (const s of roster) {
        for (const a of assessments) {
          const mine = attempts.filter((x) => x.studentId === s.studentId && x.assessmentId === a.assessmentId);
          const b = bests.get(`${s.studentId}:${a.assessmentId}`);
          const state = b ? 'graded' : mine.some(agg.isPendingGrading) ? 'pending_grading' : mine.some((x) => x.status === 'in_progress') ? 'in_progress' : mine.some(agg.isFinished) ? 'no_score' : 'not_started';
          cells.push({
            studentId: s.studentId, assessmentId: a.assessmentId, state,
            bestRaw: b ? b.best.totalScore : null, bestMax: b ? b.best.maxScore : null, bestPercentage: b ? agg.percentOf(b.best.totalScore, b.best.maxScore) : null,
            submittedAttempts: mine.filter(agg.isFinished).length,
          });
        }
      }
      return { class: data.class, students: data.students, assessments: data.assessments, cells };
    },

    /**
     * Dashboard của CHÍNH học viên (id lấy từ token, không nhận từ client nên không xem được người khác).
     * Chỉ dùng lượt đã được CÔNG BỐ (cùng quy tắc trang kết quả M8): thống kê không bao giờ lộ điểm sớm hơn kết quả.
     */
    async myDashboard(actor) {
      const at = now();
      const [rows, assigned] = await Promise.all([analyticsRepo.listAttemptsOfStudent(actor.userId), analyticsRepo.publishedAssessmentsForStudent(actor.userId)]);
      const finished = rows.filter((r) => agg.isFinished(r.attempt));
      const visible = rows.filter((r) => agg.isVisibleToStudent(r.attempt, r.assessment, at));
      const bests = agg.pickBestPerStudentAssessment(visible.map((r) => r.attempt));
      const info = new Map(rows.map((r) => [r.assessment.assessmentId, r.assessment]));

      const assessments = [...bests.values()].map(({ best, latest, attemptCount }) => {
        const a = info.get(best.assessmentId);
        return {
          id: best.assessmentId, title: a.title, type: a.type,
          best: { attemptNo: best.attemptNo, rawScore: best.totalScore, maxScore: best.maxScore, percentage: agg.percentOf(best.totalScore, best.maxScore) },
          latest: { attemptNo: latest.attemptNo, percentage: agg.percentOf(latest.totalScore, latest.maxScore), submittedAt: iso(latest.submittedAt) },
          // Số lượt đã tính + số lượt đã nộp của chính học viên (dữ liệu của họ, không lộ gì của người khác).
          countedAttempts: attemptCount, submittedAttempts: finished.filter((f) => f.attempt.assessmentId === best.assessmentId).length,
        };
      }).sort((x, y) => x.id - y.id);

      const bestIds = [...bests.values()].map((b) => b.best.attemptId);
      const skillRows = bestIds.length ? await analyticsRepo.skillBreakdown(bestIds) : [];

      const attemptsByAssessment = group(rows.map((r) => r.attempt), (a) => a.assessmentId);
      const assignments = assigned.filter((a) => a.type === 'assignment').map((a) => {
        const mine = attemptsByAssessment.get(a.assessmentId) ?? [];
        const shown = bests.get(`${actor.userId}:${a.assessmentId}`);
        return {
          id: a.assessmentId, title: a.title, className: a.className, closesAt: iso(a.closesAt), state: agg.submissionState(mine, a, at),
          bestPercentage: shown ? agg.percentOf(shown.best.totalScore, shown.best.maxScore) : null,
        };
      });

      return {
        generatedAt: iso(at),
        averageBestPercentage: agg.average(assessments.map((a) => a.best.percentage)),
        countedAssessmentCount: assessments.length,
        // Lượt đã nộp nhưng CHƯA được tính: chờ công bố hoặc chờ giáo viên chấm (chỉ báo số lượng, không kèm điểm).
        awaitingResultCount: finished.length - visible.length,
        skills: agg.mergeSkillRows(skillRows),
        assessments, assignments,
      };
    },
  };
}

module.exports = { createAnalyticsService };
