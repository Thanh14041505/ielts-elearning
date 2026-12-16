'use strict';
/**
 * M9b: câu essay (Writing) + hàng đợi chấm + chấm tay theo rubric + `graded` + công bố `after_grading`.
 * Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1).
 *
 * Bộ test này chứng minh vòng đời đầy đủ của một bài Writing: soạn câu -> publish -> học viên viết (autosave) -> nộp ->
 * vào hàng đợi đúng giáo viên -> chấm theo rubric -> điểm lượt được tính lại -> kết quả chỉ mở theo chính sách,
 * và không làm hỏng các bảo đảm cũ (không lộ đáp án/điểm, snapshot bất biến, quyền theo lớp).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorld } = require('./helpers/world');
const { closeAllPools, request } = require('./helpers/testApp');
const { MIN, T0, at, mc, mkQ, world, questionsOf, SECRET_EXPLANATION } = require('./helpers/attemptKit');

test.after(closeAllPools);

const words = (n, tag = 'w') => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(' ');
const essay = (over = {}) => ({
  skillCode: 'writing', type: 'essay', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'Summarise the information in the chart.', responseType: 'long_text', minWords: 150, placeholder: 'Write at least 150 words' }, ...over,
});
const sc = (a, b, c, d) => ({ task_response: a, coherence_cohesion: b, lexical_resource: c, grammatical_range_accuracy: d });

/**
 * Đề đã publish: section Reading (1 câu trắc nghiệm, đáp án B, 1 điểm) + section Writing (essay Task 1 = 9 điểm, essay Task 2 = 18 điểm).
 * aq = [mc, essay1, essay2] (id câu TRONG ĐỀ). Mặc định chính sách `after_grading`.
 */
async function writingTest(w, over = {}) {
  const A = w.tokens.teacherA;
  const [mcId, e1, e2] = [await mkQ(w, mc()), await mkQ(w, essay({ points: 9 })), await mkQ(w, essay({ points: 18, content: { prompt: 'Discuss both views.', responseType: 'long_text', minWords: 250 } }))];
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Full mock', type: 'mock_test', timeLimitMinutes: 90, maxAttempts: 4, releasePolicy: 'after_grading', ...over }));
  const s1 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s1}/questions`, A, { questionIds: [mcId] }));
  const s2 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'writing', title: 'Writing' }))).sections[1].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s2}/questions`, A, { questionIds: [e1, e2] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = await w.ok(w.call('get', `/assessments/${a.id}`, A), 200);
  return { id: a.id, srcIds: [mcId, e1, e2], aq: staff.sections.flatMap((s) => s.questions).map((q) => q.id) };
}
/** Học viên làm bài: mcAnswer cho câu trắc nghiệm, e1/e2 là văn bản (undefined = bỏ trống); submit mặc định true. */
async function sit(w, t, { mcAnswer = 'B', e1, e2, who = 'student1', submit = true } = {}) {
  const att = (await w.start(t.id, who)).body.data;
  const put = async (aq, v) => { if (v !== undefined) await w.ok(w.save(att.id, aq, v, who), 200); };
  await put(t.aq[0], mcAnswer); await put(t.aq[1], e1); await put(t.aq[2], e2);
  if (submit) await w.ok(w.submit(att.id, who), 200);
  return att;
}
const queue = (w, who, qs = '') => w.call('get', `/grading/queue${qs}`, w.tokens[who]);
const grade = (w, answerId, who, body) => w.call('patch', `/answers/${answerId}/grade`, w.tokens[who], body);
const result = (w, attemptId, who = 'student1') => w.call('get', `/attempts/${attemptId}/result`, w.tokens[who]);
const answerIds = async (w, who = 'teacherA', qs = '') => { const items = (await queue(w, who, qs)).body.data; return Object.fromEntries(items.map((i) => [`${i.attemptId}:${i.question.assessmentQuestionId}`, i.answerId])); };

// ============================================================================================
// A. Soạn câu essay
// ============================================================================================
test('Soạn essay: điểm mặc định 9, rubric 4 tiêu chí do server gắn, không có đáp án chuẩn; lỗi cấu trúc/kỹ năng/answerKey đều 422', async () => {
  const w = await buildWorld();
  const post = (body, who = 'teacherA') => w.call('post', '/questions', w.tokens[who], body);
  const ok = await post(essay());
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const q = ok.body.data;
  assert.deepEqual([q.type, q.points, q.answerKey], ['essay', 9, null]);
  assert.deepEqual(q.rubric.criteria.map((c) => c.key), ['task_response', 'coherence_cohesion', 'lexical_resource', 'grammatical_range_accuracy']);
  assert.deepEqual(q.rubric.scale, { min: 0, max: 9, step: 0.5 });
  assert.equal((await post(essay({ points: 18 }))).body.data.points, 18, 'points tự đặt được');
  const fields = (r) => (r.body.error?.details ?? []).map((d) => `${d.field}: ${d.message}`).join(' | ');
  const bad = [
    ['essay cho kỹ năng reading', essay({ skillCode: 'reading' }), /only valid for writing/],
    ['thiếu minWords', essay({ content: { prompt: 'p', responseType: 'long_text' } }), /content\.minWords/],
    ['minWords = 0', essay({ content: { prompt: 'p', responseType: 'long_text', minWords: 0 } }), /content\.minWords/],
    ['maxWords nhỏ hơn minWords', essay({ content: { prompt: 'p', responseType: 'long_text', minWords: 250, maxWords: 100 } }), /maxWords must not be less than minWords/],
    ['responseType sai', essay({ content: { prompt: 'p', responseType: 'text', minWords: 150 } }), /content\.responseType/],
    ['có options (field của dạng chọn)', essay({ content: { prompt: 'p', responseType: 'long_text', minWords: 150, options: [] } }), /content/],
    ['essay mà có answerKey', essay({ answerKey: { answer: 'x', acceptedAnswers: ['x'], gradingMethod: 'normalized_exact' } }), /must not have an answerKey/],
    ['rubric do client tự gửi', { ...essay(), rubric: { criteria: [] } }, /rubric|Unrecognized/],
  ];
  for (const [label, body, re] of bad) { const r = await post(body); assert.equal(r.status, 422, label); assert.match(fields(r) || JSON.stringify(r.body), re, label); }
  // Dạng tự chấm không dùng được cho Writing (quy tắc kỹ năng theo dạng) và ngược lại
  assert.equal((await post(mc({ skillCode: 'writing' }))).status, 422);
  assert.equal((await post(essay(), 'student1')).status, 403);
  // Sửa essay: đổi nội dung được; gửi answerKey thật bị từ chối
  const upd = await w.call('patch', `/questions/${q.id}`, w.tokens.teacherA, { content: { prompt: 'New prompt', responseType: 'long_text', minWords: 250 }, points: 12 });
  assert.equal(upd.status, 200, JSON.stringify(upd.body)); assert.deepEqual([upd.body.data.content.minWords, upd.body.data.points, upd.body.data.answerKey], [250, 12, null]);
  assert.equal((await w.call('patch', `/questions/${q.id}`, w.tokens.teacherA, { answerKey: { answer: 'x', acceptedAnswers: ['x'], gradingMethod: 'normalized_exact' } })).status, 422);
});

// ============================================================================================
// B. Làm bài với essay
// ============================================================================================
test('Học viên viết essay: payload có minWords nhưng KHÔNG có rubric/điểm; autosave giữ nguyên văn, trả wordCount; kiểm tra độ dài/kiểu', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = (await w.start(t.id)).body.data;
  const qs = questionsOf(att);
  const e1 = qs.find((q) => q.id === t.aq[1]);
  assert.deepEqual([e1.type, e1.content.responseType, e1.content.minWords, e1.points], ['essay', 'long_text', 150, 9]);
  const text = JSON.stringify(att);
  for (const k of ['rubric', 'criteria', 'rubricScores', 'answerKey', 'explanation', 'feedback']) assert.ok(!text.includes(`"${k}"`), `payload làm bài lộ ${k}`);
  assert.ok(!text.includes(SECRET_EXPLANATION));

  const body = `Paragraph one.\n\nParagraph two with  double  spaces.\n${words(148)}`;
  const saved = await w.save(att.id, t.aq[1], body);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.answer, body, 'giữ NGUYÊN văn: xuống dòng và khoảng trắng đôi');
  assert.equal(saved.body.data.wordCount, 'Paragraph one. Paragraph two with double spaces.'.split(/\s+/).length + 148, 'wordCount do server đếm');
  assert.equal((await w.getAttempt(att.id)).body.data.sections[1].questions[0].answer, body, 'tải lại thấy đúng văn bản');
  assert.equal((await w.save(att.id, t.aq[1], '  \n\t ')).body.data.answer, null, 'toàn khoảng trắng = bỏ trống');
  assert.equal((await w.save(att.id, t.aq[1], '')).body.data.wordCount, 0);
  assert.equal((await w.save(att.id, t.aq[1], 'x'.repeat(20000))).status, 200, 'đúng trần 20.000 ký tự');
  assert.equal((await w.save(att.id, t.aq[1], 'x'.repeat(20001))).status, 422);
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${t.aq[1]}`, w.tokens.student1, { answer: 5 })).status, 422);
  assert.equal((await w.save(att.id, t.aq[0], 'x'.repeat(500))).status, 422, 'câu trắc nghiệm vẫn phải đúng giá trị lựa chọn');
  assert.ok(!('wordCount' in (await w.save(att.id, t.aq[0], 'B')).body.data), 'wordCount chỉ có cho essay');
});

test('Nộp bài có essay: chấm tự động phần trắc nghiệm, essay chờ giáo viên; essay bỏ trống = 0 điểm và không chờ ai', async () => {
  const w = await world();
  const t = await writingTest(w, { releasePolicy: 'after_submit', maxAttempts: 3 });
  // Có bài ở cả hai essay
  const full = await sit(w, t, { e1: words(160), e2: words(300) });
  const r = (await result(w, full.id)).body.data;
  assert.equal(r.released, true, 'after_submit: mở ngay (kèm trạng thái chờ chấm)');
  assert.deepEqual(r.score, { rawScore: 1, maxScore: 28, percentage: null, complete: false, correctCount: 1, answeredCount: 3, totalQuestions: 3, pendingCount: 2 });
  const byId = Object.fromEntries(questionsOf(r).map((q) => [q.id, q]));
  assert.deepEqual([byId[t.aq[1]].gradingStatus, byId[t.aq[1]].score, byId[t.aq[1]].isCorrect, byId[t.aq[1]].maxScore], ['pending', null, null, 9]);
  assert.ok(!('correctAnswer' in byId[t.aq[1]]) && !('rubricScores' in byId[t.aq[1]]), 'essay không có đáp án chuẩn; chưa có điểm tiêu chí');
  assert.equal(byId[t.aq[1]].answer.split(' ').length, 160); assert.equal(byId[t.aq[1]].wordCount, 160);
  // Chỉ viết essay 1, bỏ trống essay 2: essay 2 = 0 điểm ngay, chỉ còn 1 câu chờ
  const half = await sit(w, t, { e1: words(120) });
  const rh = (await result(w, half.id)).body.data;
  assert.deepEqual([rh.score.pendingCount, rh.score.complete, rh.score.rawScore], [1, false, 1]);
  const q2 = questionsOf(rh).find((q) => q.id === t.aq[2]);
  assert.deepEqual([q2.answer, q2.score, q2.gradingStatus, q2.wordCount], [null, 0, 'not_required', 0]);
  // Bỏ trống cả hai essay: không có gì để chấm => hoàn tất ngay, kể cả chính sách after_grading
  const tg = await writingTest(w, { releasePolicy: 'after_grading' });
  const blank = await sit(w, tg, {});
  const rb = (await result(w, blank.id)).body.data;
  assert.deepEqual([rb.released, rb.score.complete, rb.score.rawScore, rb.score.pendingCount, rb.score.percentage], [true, true, 1, 0, 3.6]);
  assert.equal((await queue(w, 'teacherA', `?assessmentId=${tg.id}`)).body.pagination.totalItems, 0, 'bài trống không vào hàng đợi');
});

// ============================================================================================
// C. Hàng đợi chấm
// ============================================================================================
test('Hàng đợi: đúng giáo viên của lớp, cũ nhất trước, phân trang, lọc theo lớp/đề, chỉ bài đã chốt; học viên/ẩn danh bị chặn', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const t = await writingTest(w);
  const doing = await sit(w, t, { e1: words(50), submit: false });   // student1 bắt đầu lúc T0 nhưng CHƯA nộp
  assert.equal((await queue(w, 'teacherA')).body.pagination.totalItems, 0, 'lượt đang làm dở chưa được vào hàng đợi');
  w.setNow(at(T0, 5 * MIN)); await w.ok(w.submit(doing.id), 200);      // student1 nộp lúc T0+5'
  w.setNow(at(T0, 10 * MIN)); const late = await sit(w, t, { who: 'student2', e1: words(80), e2: words(90) }); // student2 nộp lúc T0+10'

  const q = (await queue(w, 'teacherA')).body;
  // Cũ nhất trước theo thời điểm NỘP: student1 (T0+5') trước student2 (T0+10'); student1 có 1 essay (essay 2 bỏ trống), student2 có 2
  assert.deepEqual(q.data.map((i) => [i.attemptId, i.question.assessmentQuestionId]), [[doing.id, t.aq[1]], [late.id, t.aq[1]], [late.id, t.aq[2]]]);
  const first = q.data[0];
  assert.deepEqual([first.gradingStatus, first.score, first.wordCount, first.question.type, first.question.minWords, first.question.maxScore], ['pending', null, 50, 'essay', 150, 9]);
  assert.equal(first.student.fullName.length > 0, true); assert.equal(first.assessment.id, t.id); assert.equal(first.class.id, w.classA.id);
  assert.ok(!JSON.stringify(q).includes(words(50)), 'hàng đợi không chứa toàn văn bài viết');
  assert.deepEqual(q.pagination, { page: 1, pageSize: 20, totalItems: 3, totalPages: 1 });

  const p = (await queue(w, 'teacherA', '?pageSize=2&page=2')).body;
  assert.deepEqual([p.data.length, p.pagination.totalPages], [1, 2]);
  assert.equal((await queue(w, 'teacherA', `?assessmentId=${t.id}`)).body.data.length, 3);
  assert.equal((await queue(w, 'teacherA', '?assessmentId=999999')).body.data.length, 0);
  assert.equal((await queue(w, 'teacherA', `?classId=${w.classA.id}`)).body.data.length, 3);
  assert.equal((await queue(w, 'teacherA', '?status=graded')).body.data.length, 0);
  // Phạm vi theo vai trò
  assert.equal((await queue(w, 'teacherB')).body.data.length, 0, 'giáo viên lớp khác không thấy bài này');
  assert.equal((await queue(w, 'admin')).body.pagination.totalItems, 3);
  assert.equal((await queue(w, 'manager')).body.pagination.totalItems, 3, 'manager xem được');
  assert.equal((await queue(w, 'student1')).status, 403);
  assert.equal((await request(w.app).get('/api/v1/grading/queue')).status, 401);
  for (const bad of ['?status=whatever', '?pageSize=101', '?classId=0', '?assessmentId=abc']) assert.equal((await queue(w, 'teacherA', bad)).status, 422, bad);
});

test('Hàng đợi: đề luyện tập công khai (không thuộc lớp) chỉ Admin chấm; giáo viên không thấy và không chấm được', async () => {
  const w = await world();
  const A = w.tokens.admin;
  const e = await mkQ(w, essay());
  const a = await w.ok(w.call('post', '/assessments', A, { isPublicPractice: true, title: 'Public writing', type: 'practice', releasePolicy: 'after_submit' }));
  const s = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'writing', title: 'W' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s}/questions`, A, { questionIds: [e] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = await w.ok(w.call('get', `/assessments/${a.id}`, A), 200);
  const aq = staff.sections[0].questions[0].id;
  const att = (await w.start(a.id)).body.data;
  await w.ok(w.save(att.id, aq, words(200)), 200); await w.ok(w.submit(att.id), 200);
  assert.equal((await queue(w, 'teacherA')).body.data.length, 0);
  const adminItems = (await queue(w, 'admin')).body.data; assert.equal(adminItems.length, 1); assert.equal(adminItems[0].class, null);
  const id = adminItems[0].answerId;
  assert.equal((await grade(w, id, 'teacherA', { rubricScores: sc(6, 6, 6, 6) })).status, 403);
  assert.equal((await w.call('get', `/answers/${id}`, w.tokens.teacherA)).status, 403);
  assert.equal((await grade(w, id, 'admin', { rubricScores: sc(6, 6, 6, 6) })).status, 200);
});

// ============================================================================================
// D. Xem bài và chấm
// ============================================================================================
test('Xem bài để chấm: văn bản, số từ, rubric, trạng thái chấm; chỉ giáo viên lớp/Admin/Manager (Manager canGrade=false)', async () => {
  const w = await world();
  const t = await writingTest(w);
  const text = `Line one\nLine two ${words(158)}`;
  const att = await sit(w, t, { e1: text });
  const id = (await answerIds(w))[`${att.id}:${t.aq[1]}`];
  const res = await w.call('get', `/answers/${id}`, w.tokens.teacherA);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.deepEqual([d.answerId, d.attemptId, d.attemptStatus, d.canGrade], [id, att.id, 'submitted', true]);
  assert.deepEqual(d.answer, { text, wordCount: 162, savedAt: d.answer.savedAt, files: [] });
  assert.deepEqual([d.question.type, d.question.minWords, d.question.maxScore, d.question.explanation], ['essay', 150, 9, SECRET_EXPLANATION]);
  assert.equal(d.question.rubric.criteria.length, 4);
  assert.deepEqual(d.grading, { feedbackFiles: [], status: 'pending', rubricScores: null, score: null, feedback: null, gradedBy: null, gradedAt: null });
  // Điểm cả lượt cho trang chấm: phần tự chấm (1 câu trắc nghiệm trượt/đúng) + tối đa 28 = 1 + 9 + 18.
  assert.deepEqual([d.attemptScores.objectiveScore, d.attemptScores.maxScore], [1, 28]);
  assert.equal(d.class.id, w.classA.id); assert.equal(d.assessment.id, t.id);
  assert.equal((await w.call('get', `/answers/${id}`, w.tokens.manager)).body.data.canGrade, false);
  assert.equal((await w.call('get', `/answers/${id}`, w.tokens.admin)).status, 200);
  assert.equal((await w.call('get', `/answers/${id}`, w.tokens.teacherB)).status, 403, 'giáo viên lớp khác');
  assert.equal((await w.call('get', `/answers/${id}`, w.tokens.student1)).status, 403);
  assert.equal((await request(w.app).get(`/api/v1/answers/${id}`)).status, 401);
  assert.equal((await w.call('get', '/answers/999999', w.tokens.teacherA)).status, 404);
  assert.equal((await w.call('get', '/answers/abc', w.tokens.teacherA)).status, 422);
});

test('Chấm theo rubric: điểm câu quy theo points; lượt đi pending -> partial -> completed/graded; điểm tổng = tự chấm + giáo viên', async () => {
  const w = await world();
  const t = await writingTest(w); // after_grading
  const att = await sit(w, t, { mcAnswer: 'B', e1: words(160), e2: words(300) });
  const ids = await answerIds(w);
  const id1 = ids[`${att.id}:${t.aq[1]}`]; const id2 = ids[`${att.id}:${t.aq[2]}`];
  // Chưa chấm: after_grading chưa mở
  let r = (await result(w, att.id)).body.data;
  assert.deepEqual([r.released, r.releaseReason], [false, 'waiting_for_grading']);

  // Chấm Task 1 (9 điểm): trung bình (7+6.5+6.5+7)/4 = 6.75
  const g1 = await grade(w, id1, 'teacherA', { rubricScores: sc(7, 6.5, 6.5, 7), feedback: '  Good structure. Watch the tenses.  ' });
  assert.equal(g1.status, 200, JSON.stringify(g1.body));
  assert.deepEqual([g1.body.data.grading.status, g1.body.data.grading.score, g1.body.data.grading.feedback], ['graded', 6.75, 'Good structure. Watch the tenses.']);
  assert.deepEqual(g1.body.data.grading.rubricScores, sc(7, 6.5, 6.5, 7));
  // Điểm cả lượt cộng dồn theo từng câu đã chấm: 1 (tự chấm) + 6.75; tối đa 28.
  assert.deepEqual(g1.body.data.attemptScores, { objectiveScore: 1, teacherScore: 6.75, totalScore: 7.75, maxScore: 28 });
  assert.equal(g1.body.data.grading.gradedBy.fullName.length > 0, true);
  r = (await result(w, att.id)).body.data;
  assert.equal(r.released, false, 'còn Task 2 chưa chấm: vẫn chưa mở (partial)');
  assert.equal((await w.call('get', '/me/attempts', w.tokens.student1)).body.data[0].status, 'submitted', 'chưa xong hết nên chưa graded');
  assert.equal((await queue(w, 'teacherA')).body.pagination.totalItems, 1, 'còn 1 câu chờ');
  assert.equal((await queue(w, 'teacherA', '?status=graded')).body.pagination.totalItems, 1, 'câu vừa chấm sang danh sách đã chấm');

  // Chấm Task 2 (18 điểm): trung bình 6.75 -> 13.5 điểm
  const g2 = await grade(w, id2, 'teacherA', { rubricScores: sc(7, 6.5, 6.5, 7) });
  assert.equal(g2.status, 200); assert.equal(g2.body.data.grading.score, 13.5);
  assert.deepEqual(g2.body.data.attemptScores, { objectiveScore: 1, teacherScore: 20.25, totalScore: 21.25, maxScore: 28 }, 'chấm đủ: tổng khớp điểm học viên thấy');
  // GET chi tiết cho cùng số liệu (không chỉ phản hồi của lệnh chấm).
  assert.deepEqual((await w.call('get', `/answers/${id1}`, w.tokens.teacherA)).body.data.attemptScores, g2.body.data.attemptScores);
  r = (await result(w, att.id)).body.data;
  assert.deepEqual([r.released, r.releaseReason, r.status], [true, 'after_grading', 'graded']);
  // 1 (trắc nghiệm) + 6.75 + 13.5 = 21.25 / (1 + 9 + 18 = 28) = 75.9%
  assert.deepEqual(r.score, { rawScore: 21.25, maxScore: 28, percentage: 75.9, complete: true, correctCount: 1, answeredCount: 3, totalQuestions: 3, pendingCount: 0 });
  const e1 = questionsOf(r).find((q) => q.id === t.aq[1]);
  assert.deepEqual([e1.gradingStatus, e1.score, e1.maxScore, e1.isCorrect, e1.feedback], ['graded', 6.75, 9, null, 'Good structure. Watch the tenses.']);
  assert.deepEqual(e1.rubricScores.map((c) => [c.key, c.score, c.maxScore]), [['task_response', 7, 9], ['coherence_cohesion', 6.5, 9], ['lexical_resource', 6.5, 9], ['grammatical_range_accuracy', 7, 9]]);
  assert.equal(e1.rubricScores[0].label, 'Task Achievement / Response');
  assert.deepEqual(r.sections.map((s) => s.score), [{ rawScore: 1, maxScore: 1 }, { rawScore: 20.25, maxScore: 27 }]);
  assert.equal((await w.getAttempt(att.id)).body.data.status, 'graded');
  const hist = (await w.call('get', '/me/attempts', w.tokens.student1)).body.data[0];
  assert.deepEqual([hist.status, hist.score], ['graded', { rawScore: 21.25, maxScore: 28, percentage: 75.9, complete: true }]);
  assert.equal((await w.save(att.id, t.aq[1], 'late edit')).status, 409, 'lượt đã chấm không sửa được');
  assert.equal((await w.submit(att.id)).body.data.status, 'graded', 'nộp lại vẫn idempotent');
  assert.equal((await queue(w, 'teacherA')).body.pagination.totalItems, 0);
});

test('Chấm lại: ghi đè điểm, tính lại tổng đúng (không cộng dồn), kết quả đã công bố đổi theo; audit ghi điểm trước/sau không kèm nội dung', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = await sit(w, t, { e1: words(160), e2: words(300) });
  const ids = await answerIds(w); const id1 = ids[`${att.id}:${t.aq[1]}`]; const id2 = ids[`${att.id}:${t.aq[2]}`];
  await w.ok(grade(w, id1, 'teacherA', { rubricScores: sc(6, 6, 6, 6) }), 200);
  await w.ok(grade(w, id2, 'teacherA', { rubricScores: sc(6, 6, 6, 6), feedback: 'SECRET-FEEDBACK-TEXT' }), 200); // 6 + 12 + 1 = 19
  assert.equal((await result(w, att.id)).body.data.score.rawScore, 19);
  // Giáo viên khác của lớp (thêm vào lớp) hoặc Admin chấm lại Task 1 thành 8 => 8 + 12 + 1 = 21; không phải 27
  const re = await grade(w, id1, 'admin', { rubricScores: sc(8, 8, 8, 8), feedback: 'Re-marked after review' });
  assert.equal(re.status, 200); assert.equal(re.body.data.grading.score, 8);
  const r = (await result(w, att.id)).body.data;
  assert.deepEqual([r.score.rawScore, r.score.percentage, r.status], [21, 75, 'graded']);
  assert.equal(questionsOf(r).find((q) => q.id === t.aq[1]).feedback, 'Re-marked after review');
  // Lặp lại chính điểm đó: idempotent
  assert.equal((await result(w, att.id)).body.data.score.rawScore, 21);
  await w.ok(grade(w, id1, 'admin', { rubricScores: sc(8, 8, 8, 8), feedback: 'Re-marked after review' }), 200);
  assert.equal((await result(w, att.id)).body.data.score.rawScore, 21);
  // Audit
  const audits = (await w.audits()).filter((x) => x.action === 'grading.grade');
  assert.equal(audits.length, 4);
  const regrade = audits.filter((x) => x.details.regrade);
  assert.equal(regrade.length, 2); assert.deepEqual([regrade[0].details.previousScore, regrade[0].details.score], [6, 8]);
  const text = JSON.stringify(audits);
  assert.ok(!text.includes('SECRET-FEEDBACK-TEXT') && !text.includes('Re-marked') && !text.includes('w10'), 'audit không chứa nhận xét hay bài viết');
});

test('Chấm sai bị từ chối đúng chỗ (422), không để lại điểm nửa vời; quyền chấm: teacher lớp/Admin được, Manager/teacher lớp khác/học viên/ẩn danh không', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = await sit(w, t, { e1: words(160), e2: words(300) });
  const id = (await answerIds(w))[`${att.id}:${t.aq[1]}`];
  const details = (res) => (res.body.error?.details ?? []).map((d) => `${d.field}: ${d.message}`).join(' | ');
  const cases = [
    ['thiếu một tiêu chí', { rubricScores: { task_response: 6, coherence_cohesion: 6, lexical_resource: 6 } }, /rubricScores\.grammatical_range_accuracy: .*required/],
    ['tiêu chí lạ', { rubricScores: { ...sc(6, 6, 6, 6), pronunciation: 6 } }, /rubricScores\.pronunciation/],
    ['quá 9', { rubricScores: sc(9.5, 6, 6, 6) }, /rubricScores\.task_response: .*between 0 and 9/],
    ['âm', { rubricScores: sc(6, -1, 6, 6) }, /rubricScores\.coherence_cohesion/],
    ['sai bước 0,5', { rubricScores: sc(6, 6, 6.3, 6) }, /rubricScores\.lexical_resource: .*multiple of 0\.5/],
    ['không phải số', { rubricScores: sc('6', 6, 6, 6) }, /rubricScores\.task_response: .*number/],
  ];
  for (const [label, body, re] of cases) { const r = await grade(w, id, 'teacherA', body); assert.equal(r.status, 422, label); assert.match(details(r), re, label); }
  for (const [label, body] of [['thiếu rubricScores', {}], ['rubricScores không phải object', { rubricScores: 5 }], ['field lạ', { rubricScores: sc(6, 6, 6, 6), score: 9 }], ['feedback quá dài', { rubricScores: sc(6, 6, 6, 6), feedback: 'x'.repeat(5001) }], ['feedback sai kiểu', { rubricScores: sc(6, 6, 6, 6), feedback: 5 }]]) {
    assert.equal((await grade(w, id, 'teacherA', body)).status, 422, label);
  }
  // Sau toàn bộ lỗi trên: chưa có điểm nào được ghi
  assert.deepEqual((await w.call('get', `/answers/${id}`, w.tokens.teacherA)).body.data.grading, { feedbackFiles: [], status: 'pending', rubricScores: null, score: null, feedback: null, gradedBy: null, gradedAt: null });
  assert.equal((await result(w, att.id)).body.data.released, false);
  const ok = sc(6, 6, 6, 6);
  assert.equal((await grade(w, id, 'manager', { rubricScores: ok })).status, 403, 'manager chỉ xem');
  assert.equal((await grade(w, id, 'teacherB', { rubricScores: ok })).status, 403, 'giáo viên lớp khác');
  assert.equal((await grade(w, id, 'student1', { rubricScores: ok })).status, 403);
  assert.equal((await request(w.app).patch(`/api/v1/answers/${id}/grade`).send({ rubricScores: ok })).status, 401);
  assert.equal((await grade(w, 999999, 'teacherA', { rubricScores: ok })).status, 404);
  assert.equal((await w.call('patch', '/answers/abc/grade', w.tokens.teacherA, { rubricScores: ok })).status, 422);
  assert.equal((await grade(w, id, 'teacherA', { rubricScores: ok, feedback: '   ' })).body.data.grading.feedback, null, 'nhận xét toàn khoảng trắng = không có');
  // Giáo viên được phân công thêm vào lớp thì chấm được
  await w.ok(w.call('post', `/classes/${w.classA.id}/teachers`, w.tokens.admin, { teacherId: w.users.teacherB.userId }));
  assert.equal((await grade(w, id, 'teacherB', { rubricScores: sc(7, 7, 7, 7) })).status, 200);
});

// ============================================================================================
// E. Công bố, riêng tư, snapshot
// ============================================================================================
test('Nhận xét và điểm tiêu chí của giáo viên chỉ hiện khi kết quả được công bố (manual); thu hồi thì ẩn lại', async () => {
  const w = await world();
  const t = await writingTest(w, { releasePolicy: 'manual' });
  const att = await sit(w, t, { e1: words(160), e2: words(300) });
  const ids = await answerIds(w);
  await w.ok(grade(w, ids[`${att.id}:${t.aq[1]}`], 'teacherA', { rubricScores: sc(7, 7, 7, 7), feedback: 'PRIVATE-NOTE' }), 200);
  await w.ok(grade(w, ids[`${att.id}:${t.aq[2]}`], 'teacherA', { rubricScores: sc(5, 5, 5, 5) }), 200);
  const hidden = await result(w, att.id);
  assert.equal(hidden.body.data.released, false);
  for (const text of [JSON.stringify(hidden.body), JSON.stringify((await w.getAttempt(att.id)).body), JSON.stringify((await w.call('get', '/me/attempts', w.tokens.student1)).body)]) {
    for (const k of ['rubricScores', 'feedback', 'rubric', 'criteria']) assert.ok(!text.includes(`"${k}"`), `lộ ${k} khi chưa công bố`);
    assert.ok(!text.includes('PRIVATE-NOTE'));
  }
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { resultsReleased: true }), 200);
  const open = (await result(w, att.id)).body.data;
  assert.equal(questionsOf(open).find((q) => q.id === t.aq[1]).feedback, 'PRIVATE-NOTE');
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { resultsReleased: false }), 200);
  assert.ok(!JSON.stringify((await result(w, att.id)).body).includes('PRIVATE-NOTE'));
});

test('Snapshot: sửa/lưu trữ câu essay gốc sau khi publish không đổi bài đang chấm; rubric lấy từ snapshot', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = await sit(w, t, { e1: words(160), e2: words(300) });
  const id = (await answerIds(w))[`${att.id}:${t.aq[1]}`];
  const before = (await w.call('get', `/answers/${id}`, w.tokens.teacherA)).body.data.question;
  await w.ok(w.call('patch', `/questions/${t.srcIds[1]}`, w.tokens.teacherA, { content: { prompt: 'ĐÃ SỬA SAU KHI NỘP', responseType: 'long_text', minWords: 999 }, points: 99 }), 200);
  await w.ok(w.call('patch', `/questions/${t.srcIds[2]}`, w.tokens.teacherA, { status: 'archived' }), 200);
  assert.deepEqual((await w.call('get', `/answers/${id}`, w.tokens.teacherA)).body.data.question, before);
  const g = await grade(w, id, 'teacherA', { rubricScores: sc(9, 9, 9, 9) });
  assert.equal(g.body.data.grading.score, 9, 'chấm theo points trong snapshot (9), không theo câu gốc đã sửa (99)');
});

test('Lượt tự chốt khi hết giờ vẫn vào hàng đợi và chấm được', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.save(att.id, t.aq[1], words(170)), 200);
  w.setNow(at(T0, 2 * 60 * MIN)); // quá 90 phút
  const r = (await result(w, att.id)).body.data;
  assert.equal(r.status, 'auto_submitted');
  const items = (await queue(w, 'teacherA')).body.data;
  assert.equal(items.length, 1); assert.equal(items[0].wordCount, 170);
  assert.equal((await grade(w, items[0].answerId, 'teacherA', { rubricScores: sc(6, 6, 6, 6) })).status, 200);
  // Lượt đang làm dở: không vào hàng đợi và không có answerId để chấm
  const doing = (await w.start(t.id)).body.data; assert.equal(doing.status, 'in_progress');
});

test('Hàng đợi: mỗi dòng kèm tiến độ chấm của CẢ LƯỢT (đã chấm x/y câu, trạng thái lượt) và cập nhật khi chấm', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = await sit(w, t, { e1: words(150), e2: words(250) });
  const rows = async (status = 'pending') => (await queue(w, 'teacherA', `?status=${status}`)).body.data;

  const first = await rows();
  assert.equal(first.length, 2);
  for (const r of first) assert.deepEqual(r.attempt, { gradingStatus: 'pending', manualCount: 2, gradedCount: 0 });

  const ids = await answerIds(w);
  const e1Id = ids[`${att.id}:${t.aq[1]}`];
  await w.ok(grade(w, e1Id, 'teacherA', { rubricScores: sc(7, 7, 7, 7) }), 200);

  const pending = await rows();
  assert.equal(pending.length, 1, 'câu đã chấm rời khỏi tab chờ chấm');
  assert.deepEqual(pending[0].attempt, { gradingStatus: 'partial', manualCount: 2, gradedCount: 1 });
  const graded = await rows('graded');
  assert.deepEqual(graded[0].attempt, { gradingStatus: 'partial', manualCount: 2, gradedCount: 1 }, 'tiến độ là của cả lượt, giống nhau ở hai tab');

  await w.ok(grade(w, pending[0].answerId, 'teacherA', { rubricScores: sc(6, 6, 6, 6) }), 200);
  const done = await rows('graded');
  assert.equal(done.length, 2);
  for (const r of done) assert.deepEqual(r.attempt, { gradingStatus: 'completed', manualCount: 2, gradedCount: 2 });
});

test('Kết quả theo đề với essay: chờ chấm -> có pendingAttemptId và chưa có điểm; chấm xong -> graded, điểm tổng và gradingStatus completed', async () => {
  const w = await world();
  const t = await writingTest(w);
  const att = await sit(w, t, { e1: words(150), e2: words(250) });
  const res = async () => (await w.call('get', `/assessments/${t.id}/results`, w.tokens.teacherA)).body.data.students.find((s) => s.id === w.users.student1.userId);

  const pending = await res();
  assert.deepEqual([pending.state, pending.pendingGradingCount, pending.pendingAttemptId, pending.best], ['pending_grading', 1, att.id, null]);

  const ids = await answerIds(w);
  await w.ok(grade(w, ids[`${att.id}:${t.aq[1]}`], 'teacherA', { rubricScores: sc(7, 7, 7, 7) }), 200);
  assert.equal((await res()).state, 'pending_grading', 'còn một câu chưa chấm');
  await w.ok(grade(w, ids[`${att.id}:${t.aq[2]}`], 'teacherA', { rubricScores: sc(9, 9, 9, 9) }), 200);

  const done = await res();
  assert.deepEqual([done.state, done.pendingAttemptId, done.best.attemptId, done.best.gradingStatus], ['graded', null, att.id, 'completed']);
  assert.equal(done.best.maxScore, 28, 'mc 1 + essay 9 + essay 18');
});

test('Nhận xét chung cho cả lượt: quyền, đặt/sửa/xóa, không đụng điểm; học viên chỉ thấy khi kết quả đã công bố', async () => {
  const w = await world();
  const t = await writingTest(w);
  const draft = await sit(w, t, { e1: words(150), e2: undefined, submit: false });
  const url = (id) => `/grading/attempts/${id}/overall-feedback`;
  const put = (id, who, body) => w.call('put', url(id), w.tokens[who], body);

  assert.equal((await put(draft.id, 'teacherA', { overallFeedback: 'x' })).status, 409, 'lượt chưa nộp');
  assert.equal((await put(draft.id, 'teacherA', { overallFeedback: 'x' })).body.error.code, 'ATTEMPT_NOT_SUBMITTED');
  await w.ok(w.submit(draft.id, 'student1'), 200);

  // Quyền và dữ liệu sai.
  assert.equal((await put(draft.id, 'manager', { overallFeedback: 'x' })).status, 403, 'Manager chỉ xem');
  assert.equal((await put(draft.id, 'teacherB', { overallFeedback: 'x' })).status, 403, 'giáo viên lớp khác');
  assert.equal((await put(draft.id, 'student1', { overallFeedback: 'x' })).status, 403);
  assert.equal((await w.call('put', url(draft.id), null, { overallFeedback: 'x' })).status, 401);
  assert.equal((await put(999999, 'admin', { overallFeedback: 'x' })).status, 404);
  assert.equal((await put(draft.id, 'teacherA', { overallFeedback: 'a'.repeat(2001) })).status, 422);
  assert.equal((await put(draft.id, 'teacherA', {})).status, 422, 'thiếu trường');
  assert.equal((await put(draft.id, 'teacherA', { overallFeedback: 'x', extra: 1 })).status, 422);

  // Giáo viên đặt nhận xét: được trim, không đổi điểm/trạng thái chấm.
  const before = (await queue(w, 'teacherA')).body.data[0];
  const set = await put(draft.id, 'teacherA', { overallFeedback: '  Bài viết mạch lạc, cần mở rộng từ vựng.  ' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual(set.body.data, { attemptId: draft.id, overallFeedback: 'Bài viết mạch lạc, cần mở rộng từ vựng.' });
  const after = (await queue(w, 'teacherA')).body.data[0];
  assert.deepEqual([after.attempt, after.gradingStatus], [before.attempt, before.gradingStatus], 'không đụng tiến độ chấm');

  // Staff thấy ở màn chấm; học viên CHƯA thấy (kết quả chưa công bố).
  const ids = await answerIds(w);
  const detail = (await w.call('get', `/answers/${ids[`${draft.id}:${t.aq[1]}`]}`, w.tokens.manager)).body.data;
  assert.equal(detail.attemptOverallFeedback, 'Bài viết mạch lạc, cần mở rộng từ vựng.');
  const hidden = (await result(w, draft.id)).body.data;
  assert.equal(hidden.released, false);
  assert.equal(JSON.stringify(hidden).includes('mạch lạc'), false, 'chưa công bố thì không lộ nhận xét');

  // Chấm xong => công bố => học viên thấy nhận xét chung.
  await w.ok(grade(w, ids[`${draft.id}:${t.aq[1]}`], 'teacherA', { rubricScores: sc(7, 7, 7, 7) }), 200);
  const shown = (await result(w, draft.id)).body.data;
  assert.equal(shown.released, true);
  assert.equal(shown.overallFeedback, 'Bài viết mạch lạc, cần mở rộng từ vựng.');

  // Chấm lại không làm mất nhận xét chung; rỗng/null = xóa.
  await w.ok(grade(w, ids[`${draft.id}:${t.aq[1]}`], 'teacherA', { rubricScores: sc(8, 8, 8, 8) }), 200);
  assert.equal((await result(w, draft.id)).body.data.overallFeedback, 'Bài viết mạch lạc, cần mở rộng từ vựng.');
  assert.deepEqual((await put(draft.id, 'admin', { overallFeedback: '   ' })).body.data, { attemptId: draft.id, overallFeedback: null });
  assert.equal((await result(w, draft.id)).body.data.overallFeedback, null);
  assert.equal((await put(draft.id, 'teacherA', { overallFeedback: null })).status, 200);
});
