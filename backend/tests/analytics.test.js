'use strict';
/**
 * M10: thống kê (tổng quan, lớp, dashboard học viên, tình trạng nộp bài tập).
 * Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1): cùng một bộ test chứng minh hai bản cho cùng số liệu.
 *
 * Các quy tắc đã chốt cần được bảo vệ (PRD 13.2):
 *  - lượt TỐT NHẤT theo % cho mỗi (học viên, đề); hòa thì lấy lượt mới hơn;
 *  - lượt còn câu chờ chấm KHÔNG vào trung bình (chỉ đếm riêng);
 *  - học viên chỉ thấy số liệu của lượt ĐÃ CÔNG BỐ (không lộ điểm sớm hơn trang kết quả);
 *  - giáo viên chỉ thấy lớp mình; học viên đã rút khỏi lớp không còn trong thống kê lớp;
 *  - không có band, chỉ điểm thô và %.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools } = require('./helpers/testApp');
const agg = require('../src/modules/analytics/aggregate');
const { T0, MIN, at, assertNoLeak, mc, mkQ, tf, fb, mkPublished, world, SECRET_EXPLANATION, SECRET_FILL } = require('./helpers/attemptKit');

test.after(closeAllPools);

const near = (actual, expected, label = '') => assert.ok(actual !== null && Math.abs(actual - expected) <= 0.11, `${label}: ${actual} != ${expected}`);
const DAY = 86_400_000;

// Bộ 4 câu Reading, tổng 7 điểm: mc1 (1đ, đáp án B), mc2 (2đ, đáp án B), tf (1đ, TRUE), fb (3đ).
const questions = () => [
  mc({ points: 1 }), mc({ points: 2, content: { ...mc().content, prompt: 'Second pick?' } }), tf({ points: 1 }),
  fb({ points: 3, answerKey: { answer: SECRET_FILL, acceptedAnswers: [SECRET_FILL], maxWords: 2, gradingMethod: 'normalized_exact' } }),
];
const publish = (w, over = {}) => mkPublished(w, { releasePolicy: 'after_submit', ...over }, { questions: questions() });
// answers: theo thứ tự câu trong đề (undefined = bỏ trống).
async function sit(w, t, answers, who = 'student1') {
  const att = (await w.start(t.id, who)).body.data;
  for (let i = 0; i < answers.length; i += 1) if (answers[i] !== undefined) await w.ok(w.save(att.id, t.aq[i], answers[i], who), 200);
  await w.ok(w.submit(att.id, who), 200);
  return att;
}
const enrollStudent2 = (w) => w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
const classStats = (w, who = 'teacherA', classId = w.classA.id) => w.call('get', `/classes/${classId}/analytics`, w.tokens[who]);
const dashboard = (w, who = 'student1') => w.call('get', '/me/dashboard', w.tokens[who]);

// ============================================================================================
test('Thống kê lớp: lấy lượt TỐT NHẤT của mỗi học viên; trung bình, theo đề, theo học viên, theo kỹ năng đều đúng', async () => {
  const w = await world();
  await enrollStudent2(w);
  const t = await publish(w, { maxAttempts: 2 });
  await sit(w, t, ['B', 'A']);                              // student1 lượt 1: 1/7
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);         // student1 lượt 2: 7/7 -> lượt tốt nhất
  await sit(w, t, ['B', 'B', 'TRUE'], 'student2');          // student2: 4/7

  const res = await classStats(w);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.deepEqual([d.studentCount, d.gradedAssessmentCount, d.pendingGradingCount], [2, 2, 0]);
  near(d.averageBestPercentage, 78.6, 'trung bình lớp = (100 + 57.1)/2');
  // Kỹ năng gộp theo ĐIỂM: (7 + 4) / (7 + 7) = 78.6%, chỉ tính lượt tốt nhất (lượt 1 của student1 không tính).
  assert.equal(d.skills.length, 1);
  assert.deepEqual([d.skills[0].skillCode, d.skills[0].rawScore, d.skills[0].maxScore, d.skills[0].attemptCount], ['reading', 11, 14, 2]);
  near(d.skills[0].percentage, 78.6, 'kỹ năng reading');
  const a = d.assessments[0];
  assert.deepEqual([a.id, a.studentCount, a.attemptedStudents, a.gradedStudents, a.pendingGradingCount], [t.id, 2, 2, 2, 0]);
  const byId = Object.fromEntries(d.students.map((s) => [s.id, s]));
  const s1 = byId[w.users.student1.userId]; const s2 = byId[w.users.student2.userId];
  assert.deepEqual([s1.gradedAssessments, s1.averageBestPercentage], [1, 100]);
  near(s2.averageBestPercentage, 57.1, 'student2');
  assert.ok(s1.lastSubmittedAt);
  // Không có band trong payload.
  assert.ok(!JSON.stringify(d).toLowerCase().includes('band'));
});

test('Lượt còn câu chờ chấm KHÔNG vào trung bình (chỉ đếm riêng); chấm xong thì mới được tính', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  // Đề full: Reading 1 câu (1 điểm) + Writing 2 essay (9 + 9 điểm).
  const e = (pts, prompt) => ({ skillCode: 'writing', type: 'essay', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION, points: pts,
    content: { prompt, responseType: 'long_text', minWords: 150 } });
  const [q1, e1, e2] = [await mkQ(w, mc()), await mkQ(w, e(9, 'Task 1?')), await mkQ(w, e(9, 'Task 2?'))];
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Full', type: 'mock_test', timeLimitMinutes: 90, maxAttempts: 2, releasePolicy: 'after_grading' }));
  const s1 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'R' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s1}/questions`, A, { questionIds: [q1] }));
  const s2 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'writing', title: 'W' }))).sections[1].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s2}/questions`, A, { questionIds: [e1, e2] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = await w.ok(w.call('get', `/assessments/${a.id}`, A), 200);
  const aq = staff.sections.flatMap((s) => s.questions).map((x) => x.id);

  const att = (await w.start(a.id)).body.data;
  await w.ok(w.save(att.id, aq[0], 'B'), 200);
  await w.ok(w.save(att.id, aq[1], 'word '.repeat(160)), 200);
  await w.ok(w.save(att.id, aq[2], 'word '.repeat(160)), 200);
  await w.ok(w.submit(att.id), 200);

  let d = (await classStats(w)).body.data;
  assert.equal(d.pendingGradingCount, 1);
  assert.equal(d.gradedAssessmentCount, 0);
  assert.equal(d.averageBestPercentage, null, 'chưa chấm xong: không có trung bình');
  assert.deepEqual(d.skills, []);
  assert.deepEqual([d.assessments[0].gradedStudents, d.assessments[0].pendingGradingCount, d.assessments[0].averageBestPercentage], [0, 1, null]);
  const ov1 = (await w.call('get', '/analytics/overview', w.tokens.admin)).body.data;
  assert.equal(ov1.pendingGradingCount, 1);
  assert.deepEqual(ov1.skills, [], 'tổng quan cũng không tính lượt chờ chấm');
  // Học viên cũng không thấy điểm nào (chưa công bố + chưa chấm).
  const st = (await dashboard(w)).body.data;
  assert.deepEqual([st.countedAssessmentCount, st.averageBestPercentage, st.awaitingResultCount], [0, null, 1]);

  // Giáo viên chấm đủ hai essay (rubric 9 điểm cả 4 tiêu chí = trọn điểm) -> lượt thành `graded`, bắt đầu được tính.
  const queue = (await w.call('get', '/grading/queue', A)).body.data;
  assert.equal(queue.length, 2);
  for (const item of queue) {
    const g = await w.call('patch', `/answers/${item.answerId}/grade`, A, { rubricScores: { task_response: 9, coherence_cohesion: 9, lexical_resource: 9, grammatical_range_accuracy: 9 } });
    assert.equal(g.status, 200, JSON.stringify(g.body));
  }
  d = (await classStats(w)).body.data;
  assert.deepEqual([d.pendingGradingCount, d.gradedAssessmentCount], [0, 1]);
  assert.equal(d.averageBestPercentage, 100);
  const bySkill = Object.fromEntries(d.skills.map((s) => [s.skillCode, s]));
  assert.deepEqual([bySkill.reading.rawScore, bySkill.reading.maxScore, bySkill.writing.rawScore, bySkill.writing.maxScore], [1, 1, 18, 18]);
  assert.deepEqual(d.skills.map((s) => s.skillCode), ['reading', 'writing'], 'thứ tự kỹ năng cố định');
  const ov2 = (await w.call('get', '/analytics/overview', w.tokens.manager)).body.data;
  assert.deepEqual([ov2.pendingGradingCount, ov2.skills.map((x) => [x.skillCode, x.rawScore, x.maxScore])], [0, [['reading', 1, 1], ['writing', 18, 18]]]);
  const st2 = (await dashboard(w)).body.data;
  assert.deepEqual([st2.countedAssessmentCount, st2.averageBestPercentage, st2.awaitingResultCount], [1, 100, 0]);
});

test('Dashboard học viên chỉ dùng lượt ĐÃ CÔNG BỐ: manual -> chưa thấy điểm; mở công bố -> thấy; không lộ đáp án', async () => {
  const w = await world();
  const t = await publish(w, { releasePolicy: 'manual' });
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  let d = (await dashboard(w)).body.data;
  assert.deepEqual([d.countedAssessmentCount, d.averageBestPercentage, d.awaitingResultCount, d.assessments, d.skills], [0, null, 1, [], []]);
  assert.ok(!JSON.stringify(d).includes('"percentage"'), 'chưa công bố mà lộ tỉ lệ');
  // Staff vẫn thấy điểm thật (không phụ thuộc công bố).
  assert.equal((await classStats(w)).body.data.averageBestPercentage, 100);

  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { resultsReleased: true }), 200);
  d = (await dashboard(w)).body.data;
  assert.deepEqual([d.countedAssessmentCount, d.averageBestPercentage, d.awaitingResultCount], [1, 100, 0]);
  assert.deepEqual([d.assessments[0].id, d.assessments[0].best.rawScore, d.assessments[0].best.maxScore, d.assessments[0].countedAttempts], [t.id, 7, 7, 1]);
  assert.deepEqual(d.skills.map((s) => [s.skillCode, s.percentage]), [['reading', 100]]);
  assertNoLeak(d, 'dashboard học viên');
});

test('Học viên chỉ thấy số liệu của CHÍNH mình; học viên khác không có dữ liệu', async () => {
  const w = await world();
  await enrollStudent2(w);
  const t = await publish(w);
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  const other = (await dashboard(w, 'student2')).body.data;
  assert.deepEqual([other.countedAssessmentCount, other.averageBestPercentage, other.awaitingResultCount, other.assessments], [0, null, 0, []]);
  assert.equal((await dashboard(w)).body.data.countedAssessmentCount, 1);
});

test('Tình trạng nộp bài tập (LESSON-05): đã nộp / đang làm / chưa làm / quá hạn theo closesAt của đề assignment', async () => {
  const w = await world();
  await enrollStudent2(w);
  const closes = at(T0, 120 * MIN);
  const t = await mkPublished(w, { type: 'assignment', releasePolicy: 'after_submit', closesAt: closes.toISOString(), timeLimitMinutes: 30 }, { questions: questions() });
  const att = (await w.start(t.id)).body.data;                       // student1 nộp bài
  await w.ok(w.save(att.id, t.aq[0], 'B'), 200);
  await w.ok(w.submit(att.id), 200);

  let d = (await classStats(w)).body.data;
  assert.equal(d.assignments.length, 1);
  assert.deepEqual(d.assignments[0].counts, { submitted: 1, inProgress: 0, notStarted: 1, overdue: 0 });
  const stateOf = (arr, uid) => arr.find((s) => s.id === uid).state;
  assert.equal(stateOf(d.assignments[0].students, w.users.student2.userId), 'not_started');
  // Học viên 2 bắt đầu làm dở -> in_progress.
  await w.start(t.id, 'student2');
  d = (await classStats(w)).body.data;
  assert.deepEqual(d.assignments[0].counts, { submitted: 1, inProgress: 1, notStarted: 0, overdue: 0 });
  // Qua hạn mà học viên 2 chưa nộp -> overdue; học viên 1 vẫn là đã nộp.
  w.setNow(at(closes, 5 * MIN));
  d = (await classStats(w)).body.data;
  assert.deepEqual(d.assignments[0].counts, { submitted: 1, inProgress: 0, notStarted: 0, overdue: 1 });
  // Dashboard học viên 1 thấy bài tập của mình đã nộp, kèm lớp.
  const me = (await dashboard(w)).body.data;
  assert.deepEqual([me.assignments[0].id, me.assignments[0].state, me.assignments[0].className], [t.id, 'submitted', 'Lớp A']);
  // Đề không phải assignment thì không vào danh sách bài tập.
  const practice = await publish(w);
  d = (await classStats(w)).body.data;
  assert.equal(d.assignments.length, 1);
  assert.ok(d.assessments.some((x) => x.id === practice.id));
});

test('Học viên đã rút khỏi lớp không còn trong thống kê lớp; đề chưa publish không xuất hiện', async () => {
  const w = await world();
  const enrol = await enrollStudent2(w);
  const t = await publish(w);
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL], 'student2');
  assert.equal((await classStats(w)).body.data.studentCount, 2);
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enrol.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  const d = (await classStats(w)).body.data;
  assert.equal(d.studentCount, 1);
  assert.ok(!d.students.some((s) => s.id === w.users.student2.userId));
  assert.equal(d.gradedAssessmentCount, 0, 'lượt của học viên đã rút không tính vào lớp');
  // Đề nháp không vào báo cáo.
  await w.ok(w.call('post', '/assessments', w.tokens.teacherA, { classId: w.classA.id, title: 'Draft only', type: 'practice' }));
  assert.equal((await classStats(w)).body.data.assessments.length, 1);
});

test('Đề ĐÃ LƯU TRỮ (còn lượt làm) rời khỏi báo cáo lớp: không còn trong bảng theo đề và không góp vào trung bình/kỹ năng', async () => {
  const w = await world();
  const t = await publish(w);
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  assert.equal((await classStats(w)).body.data.gradedAssessmentCount, 1);
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { status: 'archived' }), 200);
  const d = (await classStats(w)).body.data;
  assert.deepEqual([d.assessments.length, d.gradedAssessmentCount, d.averageBestPercentage, d.skills], [0, 0, null, []]);
  assert.equal(d.students[0].gradedAssessments, 0);
});

test('Tổng quan Admin/Manager: số người dùng theo vai trò, lớp đang hoạt động, lượt nộp 30 ngày, bài chờ chấm, % theo kỹ năng', async () => {
  const w = await world();
  const t = await publish(w);
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  for (const who of ['admin', 'manager']) {
    const res = await w.call('get', '/analytics/overview', w.tokens[who]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const d = res.body.data;
    assert.deepEqual(d.users, { total: 6, byRole: { admin: 1, manager: 1, teacher: 2, student: 2 } });
    assert.equal(d.activeClasses, 2);
    assert.deepEqual(d.recentSubmissions, { days: 30, count: 1 });
    assert.equal(d.pendingGradingCount, 0);
    assert.deepEqual(d.skills.map((s) => [s.skillCode, s.percentage, s.rawScore, s.maxScore]), [['reading', 100, 7, 7]]);
  }
  // Qua 31 ngày: lượt nộp rơi khỏi cửa sổ 30 ngày nhưng vẫn nằm trong thống kê kỹ năng.
  w.setNow(at(T0, 31 * DAY));
  const later = (await w.call('get', '/analytics/overview', w.tokens.admin)).body.data;
  assert.equal(later.recentSubmissions.count, 0);
  assert.equal(later.skills.length, 1);
});

test('Phân quyền thống kê: tổng quan chỉ Admin/Manager; lớp chỉ staff có quyền với lớp đó; dashboard chỉ học viên', async () => {
  const w = await world();
  const none = (url) => request401(w, url);
  // Chưa đăng nhập.
  for (const url of ['/analytics/overview', `/classes/${w.classA.id}/analytics`, '/me/dashboard']) assert.equal((await none(url)).status, 401, url);
  // Tổng quan.
  for (const [who, code] of [['admin', 200], ['manager', 200], ['teacherA', 403], ['student1', 403]]) assert.equal((await w.call('get', '/analytics/overview', w.tokens[who])).status, code, `overview ${who}`);
  // Lớp A: giáo viên lớp B và học viên bị chặn, kể cả học viên CỦA lớp.
  for (const [who, code] of [['admin', 200], ['manager', 200], ['teacherA', 200], ['teacherB', 403], ['student1', 403], ['student2', 403]]) assert.equal((await classStats(w, who)).status, code, `class ${who}`);
  assert.equal((await classStats(w, 'teacherB', w.classB.id)).status, 200);
  assert.equal((await classStats(w, 'admin', 999999)).status, 404);
  assert.equal((await w.call('get', '/classes/abc/analytics', w.tokens.admin)).status, 422);
  // Dashboard chỉ học viên.
  for (const [who, code] of [['student1', 200], ['student2', 200], ['admin', 403], ['manager', 403], ['teacherA', 403]]) assert.equal((await dashboard(w, who)).status, code, `dashboard ${who}`);
});
const request401 = (w, url) => w.call('get', url, undefined);

// ============================================================================================
// Hàm thuần: bảng chân trị nhỏ, không cần dựng hệ thống.
test('aggregate: lượt tính được, lượt tốt nhất (hòa thì lấy lượt mới), tổng hợp kỹ năng theo điểm, trạng thái nộp', () => {
  const base = { studentId: 1, assessmentId: 1, status: 'submitted', gradingStatus: 'not_required', totalScore: 5, maxScore: 10, submittedAt: null };
  assert.equal(agg.isCountable({ ...base }), true);
  for (const bad of [{ status: 'in_progress' }, { gradingStatus: 'pending' }, { gradingStatus: 'partial' }, { totalScore: null }, { maxScore: 0 }]) assert.equal(agg.isCountable({ ...base, ...bad }), false, JSON.stringify(bad));
  assert.equal(agg.isCountable({ ...base, status: 'graded', gradingStatus: 'completed' }), true);
  assert.equal(agg.isPendingGrading({ ...base, gradingStatus: 'partial' }), true);
  assert.equal(agg.isPendingGrading({ ...base, status: 'in_progress', gradingStatus: 'pending' }), false);

  const list = [
    { ...base, attemptId: 1, attemptNo: 1, totalScore: 6 }, { ...base, attemptId: 2, attemptNo: 2, totalScore: 8 }, { ...base, attemptId: 3, attemptNo: 3, totalScore: 8 },
    { ...base, attemptId: 4, attemptNo: 1, studentId: 2, totalScore: 3 },
  ];
  const picked = agg.pickBestPerStudentAssessment(list);
  assert.equal(picked.get('1:1').best.attemptId, 3, 'hòa 80% thì lấy lượt mới hơn');
  assert.deepEqual([picked.get('1:1').latest.attemptId, picked.get('1:1').attemptCount, picked.get('2:1').best.attemptId], [3, 3, 4]);

  // Trọng số theo ĐIỂM: reading = (1 + 0) / (1 + 9) = 10%; nếu lấy trung bình cộng các % (100% và 0%) sẽ ra 50% — sai.
  const merged = agg.mergeSkillRows([{ skillCode: 'speaking', score: 9, max: 9 }, { skillCode: 'reading', score: 1, max: 1 }, { skillCode: 'reading', score: 0, max: 9 }]);
  assert.deepEqual(merged.map((m) => [m.skillCode, m.percentage, m.rawScore, m.maxScore]), [['reading', 10, 1, 10], ['speaking', 100, 9, 9]]);

  const at0 = new Date('2026-12-01T10:00:00Z'); const asg = { closesAt: '2026-12-01T09:00:00Z' };
  assert.equal(agg.submissionState([], asg, at0), 'overdue');
  assert.equal(agg.submissionState([], { closesAt: null }, at0), 'not_started');
  assert.equal(agg.submissionState([{ status: 'in_progress' }], { closesAt: '2026-12-01T11:00:00Z' }, at0), 'in_progress');
  assert.equal(agg.submissionState([{ status: 'in_progress' }, { status: 'auto_submitted' }], asg, at0), 'submitted');
  assert.equal(agg.percentOf(1, 0), null);
});

test('Tổng quan: chuỗi lượt nộp 14 ngày UTC (điền 0 cho ngày trống), trượt theo đồng hồ server', async () => {
  const w = await world();
  const t = await publish(w, { maxAttempts: 3 });
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]); // 2026-12-01 09:00Z
  await sit(w, t, ['B']);
  w.setNow(at(T0, 2 * DAY));
  await sit(w, t, ['B']); // 2026-12-03

  const series = (await w.call('get', '/analytics/overview', w.tokens.admin)).body.data.dailySubmissions;
  assert.equal(series.days, 14);
  assert.equal(series.series.length, 14);
  assert.equal(series.series.at(-1).date, '2026-12-03', 'ngày cuối là hôm nay (theo đồng hồ server)');
  assert.equal(series.series[0].date, '2026-11-20');
  const byDate = Object.fromEntries(series.series.map((d) => [d.date, d.count]));
  assert.deepEqual([byDate['2026-12-01'], byDate['2026-12-02'], byDate['2026-12-03']], [2, 0, 1]);
  assert.equal(series.series.reduce((n, d) => n + d.count, 0), 3);

  // Qua 20 ngày: các lượt cũ rơi khỏi cửa sổ 14 ngày, chuỗi vẫn đủ 14 phần tử toàn số 0.
  w.setNow(at(T0, 20 * DAY));
  const later = (await w.call('get', '/analytics/overview', w.tokens.manager)).body.data.dailySubmissions;
  assert.equal(later.series.length, 14);
  assert.equal(later.series.reduce((n, d) => n + d.count, 0), 0);
});

test('Thống kê lớp: số lượt đã nộp (theo lớp và theo đề) và phân bố % của các lượt tốt nhất', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const t = await publish(w, { maxAttempts: 2 });
  await sit(w, t, ['B']); // 1/7 = 14.3% (lượt 1 của student1)
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]); // 100% => lượt tốt nhất của student1
  await sit(w, t, ['B', 'B'], 'student2'); // 3/7 = 42.9%

  const d = (await classStats(w)).body.data;
  assert.equal(d.submittedAttempts, 3, 'đếm LƯỢT, không phải học viên');
  const row = d.assessments.find((a) => a.id === t.id);
  assert.deepEqual([row.submittedAttempts, row.attemptedStudents, row.gradedStudents], [3, 2, 2]);
  assert.deepEqual(d.scoreDistribution.map((b) => [b.label, b.count]), [['<50%', 1], ['50-64%', 0], ['65-79%', 0], ['80-100%', 1]]);
  assert.equal(d.scoreDistribution.reduce((n, b) => n + b.count, 0), d.gradedAssessmentCount, 'phân bố cùng tập với trung bình lượt tốt nhất');
  // Lớp chưa có dữ liệu: vẫn đủ 4 khoảng toàn 0.
  const empty = (await classStats(w, 'teacherB', w.classB.id)).body.data;
  assert.deepEqual(empty.scoreDistribution.map((b) => b.count), [0, 0, 0, 0]);
  assert.equal(empty.submittedAttempts, 0);
});

test('aggregate.scoreBands: biên khoảng đúng (50 vào khoảng 50-64, 100 vào khoảng cuối), bỏ qua null', () => {
  const bands = agg.scoreBands([0, 49.9, 50, 64.9, 65, 79.9, 80, 100, null]);
  assert.deepEqual(bands.map((b) => b.count), [2, 2, 2, 2]);
});
