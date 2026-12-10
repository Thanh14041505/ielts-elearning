/**
 * Trang Thống kê (Admin/Manager): dựng `analyticsApi.overview` của FE từ các API thật.
 *
 * BE có GET /analytics/overview (tổng quan hệ thống, hình dạng KHÁC FE) và GET /classes/:id/analytics (chi tiết từng lớp).
 * Page FE cần: totals, learning, scores{bySkill, distribution}, activity, classes[], assessments[]. Ta ghép như sau:
 *  - Khóa học/lớp/tiến độ bài học: /courses, /classes, /classes/:id/progress (như bản mock đã làm).
 *  - Điểm, đề, chờ chấm: /classes/:id/analytics của từng lớp trong phạm vi lọc (BE tính sẵn, lượt tốt nhất của mỗi học viên).
 *  - Phân bố điểm: cộng `scoreDistribution` của từng lớp (BE tính trên lượt TỐT NHẤT của mỗi học viên × đề), không phải theo lượt như bản mock.
 *  - "Lượt nộp": cộng `submittedAttempts` của các lớp trong phạm vi lọc (số LƯỢT đã chốt của đề đã publish thuộc lớp).
 *  - `activity` (14 ngày): chuỗi của BE là TOÀN HỆ THỐNG nên chỉ dùng khi không lọc; có lọc khóa/lớp thì để rỗng
 *    (page hiển thị "chưa có số liệu") thay vì hiện số của cả hệ thống như thể là của lớp.
 */
import { api } from '../client';
import { allPages, unwrap } from './common';

const round1 = (n) => Math.round(n * 10) / 10;
const avg = (xs) => (xs.length ? round1(xs.reduce((t, x) => t + x, 0) / xs.length) : null);
const pct = (got, max) => (max ? round1((got / max) * 100) : null);
const SKILLS = ['listening', 'reading', 'writing', 'speaking'];
const BAND_LABELS = { '<50%': 'Dưới 50%', '50-64%': '50–64%', '65-79%': '65–79%', '80-100%': '80–100%' };

export const analyticsReal = {
  async overview({ courseId, classId } = {}) {
    const filtered = !!(courseId || classId);
    const [courses, allClasses, sys] = await Promise.all([
      allPages('/courses'), allPages('/classes'), unwrap(api.get('/analytics/overview')),
    ]);
    const classes = allClasses.filter((c) => (!courseId || c.courseId === Number(courseId)) && (!classId || c.id === Number(classId)));
    const [progress, stats] = await Promise.all([
      Promise.all(classes.map((c) => api.get(`/classes/${c.id}/progress`).then((r) => r.data).catch(() => null))),
      Promise.all(classes.map((c) => api.get(`/classes/${c.id}/analytics`).then((r) => r.data).catch(() => null))),
    ]);

    const students = new Map();
    progress.forEach((p) => p?.students.forEach((s) => students.set(s.student.id, Math.max(students.get(s.student.id) ?? 0, s.percent))));
    const completion = [...students.values()];

    const skillAcc = Object.fromEntries(SKILLS.map((s) => [s, { got: 0, max: 0, n: 0 }]));
    const studentPcts = [];
    const bands = new Map();
    const assessments = [];
    stats.forEach((st, i) => {
      if (!st) return;
      st.skills.forEach((s) => { const a = skillAcc[s.skillCode]; if (a) { a.got += s.rawScore; a.max += s.maxScore; a.n += s.attemptCount; } });
      st.students.forEach((s) => { if (s.averageBestPercentage != null) studentPcts.push(s.averageBestPercentage); });
      st.scoreDistribution.forEach((b) => bands.set(b.label, (bands.get(b.label) ?? 0) + b.count));
      st.assessments.forEach((a) => assessments.push({
        assessmentId: a.id, title: a.title, assessmentType: a.type, classId: classes[i].id, className: classes[i].name,
        studentCount: a.studentCount, studentsSubmitted: a.attemptedStudents, submittedAttempts: a.submittedAttempts,
        averageScorePercent: a.averageBestPercentage, pendingGrading: a.pendingGradingCount, closesAt: a.closesAt ?? null,
      }));
    });

    const sum = (f) => stats.reduce((t, st) => t + (st ? f(st) : 0), 0);
    const submittedAttempts = sum((st) => st.submittedAttempts);
    const pendingGrading = filtered ? sum((st) => st.pendingGradingCount) : sys.pendingGradingCount;

    return {
      generatedAt: new Date().toISOString(),
      scope: { courseId: courseId ? Number(courseId) : null, classId: classId ? Number(classId) : null },
      totals: {
        courses: courseId ? 1 : courses.filter((c) => c.status === 'published').length,
        classes: classes.length, activeClasses: classes.filter((c) => c.status === 'active').length,
        students: students.size, publishedAssessments: assessments.length, submittedAttempts, pendingGrading,
      },
      learning: {
        averageCompletion: avg(completion) ?? 0,
        completedStudents: completion.filter((x) => x >= 100).length,
        notStartedStudents: completion.filter((x) => x === 0).length,
      },
      scores: {
        averagePercent: avg(studentPcts), gradedAttempts: studentPcts.length,
        bySkill: SKILLS.map((s) => ({ skill: s, answers: skillAcc[s].n, averagePercent: pct(skillAcc[s].got, skillAcc[s].max) })),
        distribution: [...bands].map(([label, count]) => ({ label: BAND_LABELS[label] ?? label, count })),
      },
      activity: filtered ? [] : sys.dailySubmissions.series.map((d) => ({ date: d.date, submitted: d.count })),
      classes: classes.map((c, i) => ({
        classId: c.id, code: c.code, name: c.name, courseTitle: c.courseTitle, status: c.status,
        studentCount: progress[i]?.studentCount ?? c.activeStudentCount ?? 0, averageCompletion: progress[i]?.averagePercent ?? null,
        assessments: stats[i]?.assessments.length ?? 0, submittedAttempts: stats[i]?.submittedAttempts ?? 0,
        averageScorePercent: stats[i]?.averageBestPercentage ?? null, pendingGrading: stats[i]?.pendingGradingCount ?? 0,
      })),
      assessments,
    };
  },
};
