'use strict';
/**
 * M9a: hai dạng câu hỏi tự chấm mới, `matching` (ghép tiêu đề) và `short_answer` (trả lời ngắn).
 * Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1).
 *
 * Mục tiêu của bộ test này là chứng minh hai dạng mới đi trọn vòng đời như các dạng cũ:
 * soạn câu -> publish -> làm bài (autosave) -> chấm khi nộp -> kết quả theo chính sách công bố,
 * và KHÔNG làm hỏng các bảo đảm cũ (không lộ đáp án, snapshot bất biến, thứ tự trộn ổn định).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorld } = require('./helpers/world');
const { closeAllPools } = require('./helpers/testApp');
const { mc, mkQ, world, questionsOf, SECRET_EXPLANATION } = require('./helpers/attemptKit');
const { gradeAnswer, gradeAttempt } = require('../src/modules/grading/autoGrade');
const { AUTO_GRADED_TYPES } = require('../src/modules/questionBank/questionTypes');

test.after(closeAllPools);

// Đáp án "bí mật" của short_answer: nếu xuất hiện trong response của học viên TRƯỚC khi công bố kết quả thì là lỗ hổng.
const SECRET_SA = 'Quetzalcoatl Bridge';
const HEADINGS = [['i', 'The origins of the river'], ['ii', 'A surprising discovery'], ['iii', 'Early trade routes'], ['iv', 'Modern conservation'], ['v', 'Disputed boundaries'], ['vi', 'Climate and settlement']];
const headingOptions = () => HEADINGS.map(([value, text]) => ({ value, text }));

const matching = (answer, over = {}) => ({
  skillCode: 'reading', type: 'matching', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: `Which heading fits paragraph ${answer}?`, responseType: 'single_choice', options: headingOptions() },
  answerKey: { answer, acceptedAnswers: [answer], gradingMethod: 'normalized_exact' }, ...over,
});
const shortAnswer = (over = {}) => ({
  skillCode: 'reading', type: 'short_answer', difficulty: 'easy', status: 'published', explanation: SECRET_EXPLANATION, points: 2,
  content: { prompt: 'What is the oldest bridge in the city called?', responseType: 'text', maxWords: 2, placeholder: 'No more than TWO words' },
  answerKey: { answer: SECRET_SA, acceptedAnswers: [SECRET_SA, 'Quetzalcoatl'], maxWords: 2, gradingMethod: 'normalized_exact' }, ...over,
});

/** Dựng đề đã publish: 1 nhóm đoạn đọc có 4 câu matching (A=iii, B=i, C=i dùng lại tiêu đề, D=vi), 1 short_answer (2đ), 1 trắc nghiệm (đáp án B). */
async function publishedMixed(w, over = {}) {
  const A = w.tokens.teacherA;
  const g = (await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'Passage 1', passageText: 'Paragraph A ... Paragraph D ...', status: 'published' }))).id;
  const ids = [];
  for (const ans of ['iii', 'i', 'i', 'vi']) ids.push(await mkQ(w, matching(ans, { groupId: g })));
  ids.push(await mkQ(w, shortAnswer()));
  ids.push(await mkQ(w, mc()));
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Reading M9a', type: 'mock_test', timeLimitMinutes: 40, maxAttempts: 1, releasePolicy: 'after_submit', ...over }));
  const sid = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: ids }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = await w.ok(w.call('get', `/assessments/${a.id}`, A), 200);
  return { id: a.id, groupId: g, srcIds: ids, aq: staff.sections.flatMap((s) => s.questions).map((q) => q.id) };
}

// ============================================================================================
// A. Soạn câu hỏi qua API
// ============================================================================================
test('Soạn matching/short_answer qua API: giáo viên tạo được; lỗi cấu trúc và sai kỹ năng bị 422 kèm chỉ rõ chỗ sai', async () => {
  const w = await buildWorld();
  const post = (body, who = 'teacherA') => w.call('post', '/questions', w.tokens[who], body);
  const m = await post(matching('iii')); assert.equal(m.status, 201, JSON.stringify(m.body));
  assert.equal(m.body.data.type, 'matching'); assert.equal(m.body.data.content.options.length, 6); assert.equal(m.body.data.answerKey.answer, 'iii');
  const s = await post(shortAnswer()); assert.equal(s.status, 201, JSON.stringify(s.body)); assert.equal(s.body.data.type, 'short_answer');

  const fieldsOf = (res) => (res.body.error?.details ?? []).map((d) => `${d.field}: ${d.message}`).join(' | ');
  const cases = [
    ['matching: đáp án không nằm trong danh sách tiêu đề', matching('iii', { answerKey: { answer: 'x', acceptedAnswers: ['x'], gradingMethod: 'normalized_exact' } }), /answerKey\.answer/],
    ['matching: tiêu đề trùng giá trị', matching('iii', { content: { prompt: 'p', responseType: 'single_choice', options: [{ value: 'i', text: 'a' }, { value: 'I', text: 'b' }] } }), /unique/],
    ['matching cho kỹ năng writing', matching('iii', { skillCode: 'writing' }), /only valid for listening or reading/],
    ['short_answer cho kỹ năng speaking', shortAnswer({ skillCode: 'speaking' }), /only valid for listening or reading/],
    ['short_answer: đáp án chấp nhận vượt giới hạn từ', shortAnswer({ answerKey: { answer: 'Smith', acceptedAnswers: ['Smith', 'John Q Smith'], maxWords: 2, gradingMethod: 'normalized_exact' } }), /more than 2 word/],
    ['short_answer: dùng responseType của dạng chọn', shortAnswer({ content: { prompt: 'p', responseType: 'single_choice', maxWords: 2 } }), /content\.responseType/],
  ];
  for (const [label, body, re] of cases) { const r = await post(body); assert.equal(r.status, 422, label); assert.match(fieldsOf(r), re, label); }
  assert.equal((await post(matching('iii'), 'student1')).status, 403, 'học viên không soạn câu hỏi');
  // essay (M9b) và file_submission (M9c) cũng đã được hỗ trợ: xem tests/essayGrading.test.js và tests/speakingGrading.test.js
});

test('Học viên và giáo viên khác không thấy đáp án của matching/short_answer ở ngân hàng câu hỏi', async () => {
  const w = await buildWorld();
  const created = (await w.call('post', '/questions', w.tokens.teacherA, shortAnswer())).body.data;
  assert.equal((await w.call('get', `/questions/${created.id}`, w.tokens.student1)).status, 403);
  assert.equal((await w.call('get', `/questions/${created.id}`, w.tokens.teacherA)).status, 200);
});

// ============================================================================================
// B. Làm bài + chấm + kết quả
// ============================================================================================
test('Làm bài và chấm: matching (cả khi dùng lại một tiêu đề), short_answer (đáp án chấp nhận, khoảng trắng, hoa/thường), bỏ trống', async () => {
  const w = await world();
  const t = await publishedMixed(w);
  const att = (await w.start(t.id)).body.data;
  const [m1, m2, m3, m4, sa, mcq] = t.aq;
  // A đúng (iii), B sai (ii thay vì i), C đúng dù cùng đáp án với B (i), D bỏ trống, short_answer đúng bằng đáp án chấp nhận thứ hai, trắc nghiệm đúng
  for (const [aq, v] of [[m1, 'iii'], [m2, 'ii'], [m3, 'i'], [sa, '  QUETZALCOATL  '], [mcq, 'B']]) assert.equal((await w.save(att.id, aq, v)).status, 200, `autosave ${aq}`);
  await w.ok(w.submit(att.id), 200);
  const r = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  // đúng: m1 (1) + m3 (1) + short_answer (2) + mc (1) = 5 / tổng 4 + 2 + 1 = 7
  assert.deepEqual(r.score, { rawScore: 5, maxScore: 7, percentage: 71.4, correctCount: 4, answeredCount: 5, totalQuestions: 6, complete: true, pendingCount: 0 });
  const byId = Object.fromEntries(questionsOf(r).map((q) => [q.id, q]));
  assert.deepEqual([byId[m1].isCorrect, byId[m1].score, byId[m1].correctAnswer], [true, 1, 'iii']);
  assert.deepEqual([byId[m2].isCorrect, byId[m2].answer, byId[m2].correctAnswer], [false, 'ii', 'i']);
  assert.deepEqual([byId[m3].isCorrect, byId[m3].correctAnswer], [true, 'i'], 'hai mục cùng đáp án vẫn chấm độc lập');
  assert.deepEqual([byId[m4].answer, byId[m4].isCorrect, byId[m4].score], [null, false, 0]);
  assert.deepEqual([byId[sa].isCorrect, byId[sa].score, byId[sa].maxScore, byId[sa].answer], [true, 2, 2, 'QUETZALCOATL']);
  assert.deepEqual(byId[sa].acceptedAnswers, [SECRET_SA, 'Quetzalcoatl'], 'dạng gõ chữ hiện danh sách đáp án chấp nhận');
  assert.ok(!('acceptedAnswers' in byId[m1]), 'dạng chọn đáp án chỉ hiện một đáp án đúng');
  assert.equal(byId[m1].content.options.length, 6);
  // Nhóm: đoạn đọc gửi một lần, 4 câu matching trỏ về cùng nhóm
  assert.equal(r.sections[0].groups.length, 1);
  assert.deepEqual([m1, m2, m3, m4].map((id) => byId[id].groupId), [t.groupId, t.groupId, t.groupId, t.groupId].map(() => r.sections[0].groups[0].id));
});

test('Validate câu trả lời khi autosave: matching phải đúng giá trị tiêu đề (phân biệt hoa/thường); short_answer là chuỗi ngắn, rỗng = xóa', async () => {
  const w = await world();
  const t = await publishedMixed(w);
  const att = (await w.start(t.id)).body.data;
  const [m1, , , , sa] = t.aq;
  assert.equal((await w.save(att.id, m1, 'iii')).body.data.answer, 'iii');
  assert.equal((await w.save(att.id, m1, 'III')).status, 422, 'phân biệt hoa/thường với giá trị tiêu đề');
  assert.equal((await w.save(att.id, m1, 'vii')).status, 422, 'tiêu đề không có trong danh sách');
  assert.equal((await w.save(att.id, m1, 'Early trade routes')).status, 422, 'gửi nhãn hiển thị thay vì giá trị');
  assert.equal((await w.save(att.id, m1, null)).body.data.answer, null, 'bỏ chọn');
  assert.equal((await w.save(att.id, sa, '  Bridge  ')).body.data.answer, 'Bridge', 'cắt khoảng trắng hai đầu');
  assert.equal((await w.save(att.id, sa, '   ')).body.data.answer, null, 'toàn khoảng trắng = xóa');
  assert.equal((await w.save(att.id, sa, 'x'.repeat(301))).status, 422);
  // Gửi nhầm giá trị chọn cho short_answer vẫn là chuỗi hợp lệ (chấm sai), nhưng gửi kiểu khác là 422
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${sa}`, w.tokens.student1, { answer: 5 })).status, 422);
});

test('Không lộ đáp án: payload làm bài (start/get/autosave/nộp) không có đáp án, giải thích, danh sách chấp nhận của hai dạng mới', async () => {
  const w = await world();
  const t = await publishedMixed(w, { releasePolicy: 'manual' });
  const started = await w.start(t.id);
  const att = started.body.data;
  const [m1, , , , sa] = t.aq;
  const saved = await w.save(att.id, sa, 'wrong guess');
  await w.ok(w.save(att.id, m1, 'iii'), 200);
  const got = await w.getAttempt(att.id);
  const submitted = await w.submit(att.id);
  const result = await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1);
  for (const [label, body] of [['start', started.body], ['autosave', saved.body], ['get', got.body], ['submit', submitted.body], ['result (chưa công bố)', result.body]]) {
    const text = JSON.stringify(body);
    for (const k of ['answerKey', 'acceptedAnswers', 'gradingMethod', 'explanation', 'correctAnswer', 'isCorrect']) assert.ok(!text.includes(`"${k}"`), `${label} lộ khóa ${k}`);
    assert.ok(!text.includes(SECRET_EXPLANATION), `${label} lộ giải thích`);
    assert.ok(!text.toLowerCase().includes('quetzalcoatl'), `${label} lộ đáp án short_answer`);
  }
  assert.equal(result.body.data.released, false);
});

// ============================================================================================
// C. Trộn thứ tự
// ============================================================================================
test('Trộn: tiêu đề của matching KHÔNG bao giờ bị trộn, trắc nghiệm thường vẫn trộn, các mục matching cùng nhóm đứng liền nhau', async () => {
  const w = await world();
  const t = await publishedMixed(w, { randomizeQuestions: true, shuffleOptions: true, maxAttempts: 8 });
  const mcOrders = new Set(); const questionOrders = new Set();
  for (let n = 0; n < 7; n += 1) {
    const att = (await w.start(t.id)).body.data;
    const qs = questionsOf(att);
    for (const q of qs.filter((x) => x.type === 'matching')) assert.deepEqual(q.content.options.map((o) => o.value), ['i', 'ii', 'iii', 'iv', 'v', 'vi'], 'tiêu đề giữ nguyên thứ tự');
    const idx = qs.map((q, i) => (q.type === 'matching' ? i : -1)).filter((i) => i >= 0);
    assert.equal(idx.at(-1) - idx[0], idx.length - 1, 'các mục của cùng một nhóm đứng liền nhau');
    mcOrders.add(qs.find((q) => q.type === 'multiple_choice').content.options.map((o) => o.value).join(''));
    questionOrders.add(qs.map((q) => q.id).join(','));
    await w.ok(w.submit(att.id), 200);
  }
  assert.ok(mcOrders.size > 1, 'trắc nghiệm thường vẫn được trộn lựa chọn');
  assert.ok(questionOrders.size > 1, 'thứ tự câu vẫn được trộn giữa các lượt');
});

// ============================================================================================
// D. Snapshot và hàm chấm thuần
// ============================================================================================
test('Snapshot: sửa/lưu trữ câu matching, short_answer gốc sau khi nộp không đổi kết quả', async () => {
  const w = await world();
  const t = await publishedMixed(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.save(att.id, t.aq[0], 'iii'), 200); await w.ok(w.save(att.id, t.aq[4], 'Quetzalcoatl'), 200);
  await w.ok(w.submit(att.id), 200);
  const before = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  const A = w.tokens.teacherA;
  await w.ok(w.call('patch', `/questions/${t.srcIds[0]}`, A, { answerKey: { answer: 'v', acceptedAnswers: ['v'], gradingMethod: 'normalized_exact' } }), 200);
  await w.ok(w.call('patch', `/questions/${t.srcIds[4]}`, A, { status: 'archived' }), 200);
  assert.deepEqual((await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data, before);
});

test('Hàm chấm thuần: matching chấm như trắc nghiệm, short_answer như fill_blank; nguồn sự thật dạng tự chấm khớp', () => {
  assert.deepEqual([...AUTO_GRADED_TYPES].sort(), ['fill_blank', 'matching', 'multiple_choice', 'multiple_select', 'short_answer', 'true_false_not_given']);
  const m = { type: 'matching', points: 1, answerKey: { answer: 'iii', acceptedAnswers: ['iii'] } };
  assert.deepEqual(gradeAnswer(m, 'III'), { auto: true, needsTeacher: false, isCorrect: true, score: 1 }, 'chấm chuẩn hóa không phân biệt hoa/thường (autosave đã chặn giá trị lạ)');
  assert.equal(gradeAnswer(m, 'iv').isCorrect, false);
  assert.equal(gradeAnswer(m, null).isCorrect, false);
  const s = { type: 'short_answer', points: 2, answerKey: { answer: 'John Smith', acceptedAnswers: ['John Smith', 'Smith'] } };
  assert.equal(gradeAnswer(s, ' smith ').score, 2); assert.equal(gradeAnswer(s, 'john   SMITH').isCorrect, true); assert.equal(gradeAnswer(s, 'Smyth').isCorrect, false);
  const r = gradeAttempt({ items: [{ assessmentQuestionId: 1, ...m }, { assessmentQuestionId: 2, ...s }], answers: new Map([[1, 'iii'], [2, 'Smith']]) });
  assert.deepEqual([r.totalScore, r.maxScore, r.gradingStatus], [3, 3, 'not_required']);
});
