'use strict';
/**
 * GET /assessments/:id/results — bảng kết quả từng học viên của MỘT đề.
 * Dùng lại phép tính của thống kê lớp nên các quy tắc đã chốt (lượt tốt nhất, lượt chờ chấm không có điểm, học viên rút khỏi lớp không còn)
 * được kiểm tra ở analytics.test.js; ở đây kiểm tra hình dạng, trạng thái, phân quyền và độ khớp với thống kê lớp.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools } = require('./helpers/testApp');
const { mc, tf, fb, mkPublished, world, SECRET_FILL } = require('./helpers/attemptKit');

test.after(closeAllPools);

const questions = () => [
  mc({ points: 1 }), mc({ points: 2, content: { ...mc().content, prompt: 'Second pick?' } }), tf({ points: 1 }),
  fb({ points: 3, answerKey: { answer: SECRET_FILL, acceptedAnswers: [SECRET_FILL], maxWords: 2, gradingMethod: 'normalized_exact' } }),
];
const publish = (w, over = {}) => mkPublished(w, { releasePolicy: 'after_submit', maxAttempts: 2, ...over }, { questions: questions() });
async function sit(w, t, answers, who = 'student1') {
  const att = (await w.start(t.id, who)).body.data;
  for (let i = 0; i < answers.length; i += 1) if (answers[i] !== undefined) await w.ok(w.save(att.id, t.aq[i], answers[i], who), 200);
  await w.ok(w.submit(att.id, who), 200);
  return att;
}
const results = (w, id, who = 'teacherA') => w.call('get', `/assessments/${id}/results`, w.tokens[who]);
const enrollStudent2 = (w) => w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));

test('Kết quả theo đề: lượt tốt nhất, số lượt, trạng thái từng học viên; khớp thống kê lớp', async () => {
  const w = await world();
  await enrollStudent2(w);
  const t = await publish(w);

  // Chưa ai làm: mọi học viên not_started.
  const empty = (await results(w, t.id)).body.data;
  assert.deepEqual(empty.students.map((s) => s.state).sort(), ['not_started', 'not_started']);
  assert.equal(empty.summary.averageBestPercentage, null);

  // student1: lượt 1 thấp (1/7), lượt 2 đủ điểm (7/7) => lượt tốt nhất là lượt 2. student2: bắt đầu nhưng chưa nộp.
  await sit(w, t, ['B']);
  await sit(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  await w.ok(w.start(t.id, 'student2'));

  const res = await results(w, t.id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.deepEqual([d.assessment.id, d.assessment.className, d.assessment.type], [t.id, 'Lớp A', 'mock_test']);
  const s1 = d.students.find((s) => s.id === w.users.student1.userId);
  const s2 = d.students.find((s) => s.id === w.users.student2.userId);
  assert.deepEqual([s1.state, s1.attemptCount, s1.finishedCount], ['graded', 2, 2]);
  assert.deepEqual([s1.best.attemptNo, s1.best.rawScore, s1.best.maxScore, s1.best.percentage], [2, 7, 7, 100]);
  assert.deepEqual([s1.best.gradingStatus, s1.pendingAttemptId, s2.pendingAttemptId], ['not_required', null, null], 'đề toàn câu máy chấm: không có lượt chờ chấm');
  assert.ok(s1.lastSubmittedAt);
  assert.deepEqual([s2.state, s2.attemptCount, s2.finishedCount, s2.best], ['in_progress', 1, 0, null]);
  assert.deepEqual([d.summary.studentCount, d.summary.attemptedStudents, d.summary.gradedStudents, d.summary.averageBestPercentage], [2, 1, 1, 100]);

  // Khớp tuyệt đối với thống kê lớp (cùng phép tính).
  const cls = (await w.call('get', `/classes/${w.classA.id}/analytics`, w.tokens.teacherA)).body.data;
  const row = cls.assessments.find((a) => a.id === t.id);
  assert.deepEqual(d.summary, { studentCount: row.studentCount, attemptedStudents: row.attemptedStudents, gradedStudents: row.gradedStudents, pendingGradingCount: row.pendingGradingCount, averageBestPercentage: row.averageBestPercentage });

  // Không lộ nội dung câu hỏi/đáp án.
  assert.equal(JSON.stringify(res.body).includes(SECRET_FILL), false);
  assert.equal(JSON.stringify(res.body).includes('answerKey'), false);
});

test('Kết quả theo đề: phân quyền và trạng thái đề', async () => {
  const w = await world();
  const t = await publish(w);
  assert.equal((await results(w, t.id, 'admin')).status, 200);
  assert.equal((await results(w, t.id, 'manager')).status, 200);
  assert.equal((await results(w, t.id, 'teacherA')).status, 200);
  assert.equal((await results(w, t.id, 'teacherB')).status, 403, 'giáo viên lớp khác');
  assert.equal((await results(w, t.id, 'student1')).status, 403);
  assert.equal((await w.call('get', `/assessments/${t.id}/results`, null)).status, 401);
  assert.equal((await results(w, 999999, 'admin')).status, 404);
  assert.equal((await w.call('get', '/assessments/abc/results', w.tokens.admin)).status, 422);

  // Nháp: 404. Công khai (không thuộc lớp): 404. Lưu trữ: 409.
  const draft = await w.ok(w.call('post', '/assessments', w.tokens.teacherA, { classId: w.classA.id, title: 'Nháp', type: 'practice' }));
  assert.equal((await results(w, draft.id, 'admin')).status, 404);
  const pub = await w.ok(w.call('post', '/assessments', w.tokens.admin, { isPublicPractice: true, title: 'Công khai', type: 'practice' }));
  assert.equal((await results(w, pub.id, 'admin')).status, 404);
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { status: 'archived' }), 200);
  const archived = await results(w, t.id, 'admin');
  assert.equal(archived.status, 409);
  assert.equal(archived.body.error.code, 'ASSESSMENT_NOT_PUBLISHED');
});
