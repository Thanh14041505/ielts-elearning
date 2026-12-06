'use strict';
/**
 * M9d: dạng câu TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN (`multiple_select`, IELTS "Choose TWO letters").
 * Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1).
 *
 * Điều cần chứng minh:
 *  - Soạn câu: cấu trúc chặt (N đáp án đúng khác nhau, N < số lựa chọn), điểm mặc định = N.
 *  - Làm bài: câu trả lời là MẢNG; chuẩn hóa theo thứ tự lựa chọn; chọn QUÁ N bị chặn; chọn ít hơn N được phép.
 *  - Chấm: mỗi đáp án đúng được points/N, KHÔNG trừ điểm đáp án sai, thứ tự/trùng lặp không ảnh hưởng; isCorrect chỉ khi trọn điểm.
 *  - Kết quả: có điểm một phần, correctAnswers; số câu hiển thị chiếm N số (number..numberEnd).
 *  - Không lộ đáp án; snapshot bất biến; không bị trộn lựa chọn; import/export Excel khứ hồi.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools, request, bearer } = require('./helpers/testApp');
const { opts, mc, fb, mkPublished, world, questionsOf, assertNoLeak, SECRET_EXPLANATION } = require('./helpers/attemptKit');
const { buildWorld } = require('./helpers/world');
const { validateQuestionPayload } = require('../src/modules/questionBank/questionSchemas');
const { gradeAnswer, gradeAttempt } = require('../src/modules/grading/autoGrade');
const { makeXlsx } = require('./helpers/xlsxKit');
const { readWorkbook } = require('../src/modules/importExport/safeXlsx');
const { QUESTION_COLUMNS } = require('../src/modules/importExport/questionExcel');

test.after(closeAllPools);

const ms = (o = {}) => ({
  skillCode: 'reading', type: 'multiple_select', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'Which TWO facts does the writer mention?', responseType: 'multi_choice', options: opts('A', 'B', 'C', 'D', 'E'), selectCount: 2 },
  answerKey: { answers: ['B', 'D'], gradingMethod: 'normalized_exact' }, ...o,
});

// ============================================================================================
// A. Schema (hàm thuần)
// ============================================================================================
test('Schema multiple_select: hợp lệ; N từ 2-5 và < số lựa chọn; đúng N đáp án khác nhau, đều nằm trong lựa chọn; không nhận field của dạng khác', () => {
  const ok = validateQuestionPayload({ type: 'multiple_select', content: ms().content, answerKey: ms().answerKey });
  assert.equal(ok.ok, true, JSON.stringify(ok.issues));
  assert.equal(ok.rubric, null);
  const bad = (content, answerKey) => validateQuestionPayload({ type: 'multiple_select', content: { ...ms().content, ...content }, answerKey: { ...ms().answerKey, ...answerKey } });
  const paths = (r) => r.issues.map((i) => i.path).sort();
  assert.ok(paths(bad({ selectCount: 1 }, {})).includes('content.selectCount'), 'N tối thiểu 2');
  assert.ok(paths(bad({ selectCount: 6, options: opts('A', 'B', 'C', 'D', 'E', 'F', 'G') }, { answers: ['A', 'B', 'C', 'D', 'E', 'F'] })).includes('content.selectCount'), 'N tối đa 5');
  assert.ok(paths(bad({ options: opts('A', 'B'), selectCount: 2 }, { answers: ['A', 'B'] })).includes('content.options'), 'cần ít nhất 3 lựa chọn');
  assert.ok(paths(bad({ options: opts('A', 'B', 'C'), selectCount: 3 }, { answers: ['A', 'B', 'C'] })).includes('content.selectCount'), 'N phải nhỏ hơn số lựa chọn');
  assert.ok(paths(bad({}, { answers: ['B'] })).includes('answerKey.answers'), 'thiếu đáp án (1 ≠ selectCount 2)');
  assert.ok(paths(bad({}, { answers: ['B', 'D', 'E'] })).includes('answerKey.answers'), 'thừa đáp án');
  assert.ok(paths(bad({}, { answers: ['B', 'B'] })).includes('answerKey.answers'), 'đáp án trùng');
  assert.ok(paths(bad({}, { answers: ['B', 'Z'] })).includes('answerKey.answers'), 'đáp án ngoài lựa chọn');
  assert.ok(paths(bad({ options: [...opts('A', 'B', 'C'), { value: 'a', text: 'dup' }] }, {})).includes('content.options'), 'nhãn lựa chọn trùng (không phân biệt hoa/thường)');
  // .strict(): các khóa của dạng khác bị từ chối (chặn lẫn đáp án vào phần học viên thấy, và chặn nhầm với dạng một đáp án).
  assert.equal(bad({ responseType: 'single_choice' }, {}).ok, false);
  assert.equal(bad({}, { answer: 'B', acceptedAnswers: ['B'] }).ok, false);
  assert.equal(validateQuestionPayload({ type: 'multiple_select', content: { ...ms().content, correct: 'B' }, answerKey: ms().answerKey }).ok, false);
});

// ============================================================================================
// B. Chấm điểm (hàm thuần)
// ============================================================================================
test('Chấm multiple_select: điểm một phần points/N, KHÔNG trừ điểm sai, thứ tự và trùng lặp không ảnh hưởng, isCorrect chỉ khi trọn điểm', () => {
  const item = (o = {}) => ({ type: 'multiple_select', points: 2, answerKey: { answers: ['B', 'D'] }, ...o });
  const g = (v, o) => { const r = gradeAnswer(item(o), v); return [r.score, r.isCorrect, r.auto, r.needsTeacher]; };
  assert.deepEqual(g(['B', 'D']), [2, true, true, false], 'đúng cả hai = trọn điểm');
  assert.deepEqual(g(['D', 'B']), [2, true, true, false], 'thứ tự không quan trọng');
  assert.deepEqual(g(['B']), [1, false, true, false], 'chọn đúng 1/2 = nửa điểm');
  assert.deepEqual(g(['B', 'A']), [1, false, true, false], 'đúng 1 + sai 1 = nửa điểm, KHÔNG bị trừ vì chọn sai');
  assert.deepEqual(g(['A', 'C']), [0, false, true, false]);
  assert.deepEqual(g(['B', 'B']), [1, false, true, false], 'chọn lặp một giá trị chỉ tính một lần');
  assert.deepEqual(g(['B', 'D', 'A']), [0, false, true, false], 'chọn QUÁ N (dữ liệu sửa tay, API đã chặn) không được điểm: không thể "bao trọn" bằng cách chọn hết');
  assert.deepEqual(g(['A', 'B', 'C', 'D', 'E']), [0, false, true, false], 'chọn tất cả không được điểm');
  assert.deepEqual(g([]), [0, false, true, false]);
  assert.deepEqual(g(null), [0, false, true, false]);
  assert.deepEqual(g(undefined), [0, false, true, false]);
  assert.deepEqual(g('B'), [0, false, true, false], 'giá trị không phải mảng (dữ liệu hỏng) không được điểm');
  assert.deepEqual(g([' b ', 'D']), [2, true, true, false], 'chuẩn hóa hoa/thường và khoảng trắng như các dạng khác');
  assert.deepEqual(g(['B'], { points: 3 }), [1.5, false, true, false], 'points tùy chỉnh: mỗi đáp án đúng = points/N');
  assert.deepEqual(g(['B'], { points: 1, answerKey: { answers: ['A', 'B', 'C'] } }), [0.33, false, true, false], 'làm tròn 2 chữ số');
  assert.deepEqual(g(['A', 'B'], { points: 1, answerKey: { answers: ['A', 'B', 'C'] } }), [0.67, false, true, false]);
  // Cả lượt: tổng điểm tối đa và tổng điểm cộng đúng; lượt chỉ có câu tự chấm nên không cần giáo viên.
  const r = gradeAttempt({
    items: [{ assessmentQuestionId: 1, ...item() }, { assessmentQuestionId: 2, type: 'multiple_choice', points: 1, answerKey: { answer: 'B', acceptedAnswers: ['B'] } }],
    answers: new Map([[1, ['B', 'A']], [2, 'B']]),
  });
  assert.deepEqual([r.objectiveScore, r.maxScore, r.gradingStatus], [2, 3, 'not_required']);
});

// ============================================================================================
// C. Soạn câu qua API
// ============================================================================================
test('Soạn multiple_select qua API: điểm mặc định = N, giữ điểm tùy chỉnh, lọc theo dạng, lỗi cấu trúc 422 chỉ rõ chỗ sai, sai kỹ năng bị chặn', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const post = (body, who = A) => w.call('post', '/questions', who, body);
  const a = await post(ms()); assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.data.type, 'multiple_select');
  assert.equal(a.body.data.points, 2, 'mặc định = số đáp án phải chọn (mỗi đáp án đúng 1 điểm như IELTS)');
  assert.deepEqual(a.body.data.answerKey.answers, ['B', 'D']);
  assert.equal(a.body.data.content.selectCount, 2);
  const three = await post(ms({ content: { ...ms().content, selectCount: 3 }, answerKey: { answers: ['A', 'C', 'E'], gradingMethod: 'normalized_exact' } }));
  assert.equal(three.status, 201); assert.equal(three.body.data.points, 3);
  const custom = await post(ms({ points: 4 })); assert.equal(custom.body.data.points, 4);

  const wrong = await post(ms({ answerKey: { answers: ['B'], gradingMethod: 'normalized_exact' } }));
  assert.equal(wrong.status, 422); assert.ok(wrong.body.error.details.some((d) => /answerKey\.answers/.test(d.field ?? d.path ?? JSON.stringify(d))), JSON.stringify(wrong.body.error.details));
  assert.equal((await post(ms({ skillCode: 'writing' }))).status, 422, 'chỉ dùng cho Listening/Reading');
  assert.equal((await w.call('get', '/questions?type=multiple_select', A)).body.data.length, 3, 'lọc theo dạng mới');
  assert.equal((await w.call('post', '/questions', w.tokens.student1, ms())).status, 403);
  // PATCH giữ ràng buộc chéo: đổi selectCount mà không đổi đáp án => 422; đổi cả hai cho nhất quán => 200.
  const id = a.body.data.id;
  assert.equal((await w.call('patch', `/questions/${id}`, A, { content: { ...ms().content, selectCount: 3 } })).status, 422);
  assert.equal((await w.call('patch', `/questions/${id}`, A, { content: { ...ms().content, selectCount: 3 }, answerKey: { answers: ['A', 'B', 'C'], gradingMethod: 'normalized_exact' } })).status, 200);
});

// ============================================================================================
// D. Làm bài: autosave, chuẩn hóa, giới hạn N
// ============================================================================================
test('Autosave multiple_select: chuẩn hóa theo thứ tự lựa chọn; chọn QUÁ N, trùng, giá trị lạ, sai kiểu đều 422; ít hơn N và xóa đều được; mảng không lọt vào dạng khác', async () => {
  const w = await world();
  const p = await mkPublished(w, {}, { questions: [ms(), mc(), fb()] });
  const att = (await w.start(p.id)).body.data;
  const [qMs, qMc, qFb] = questionsOf(att);
  const save = (aq, answer) => w.save(att.id, aq.id, answer);
  assert.equal(qMs.type, 'multiple_select');

  assert.equal((await save(qMs, ['D', 'B'])).status, 200);
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data)[0].answer, ['B', 'D'], 'lưu theo thứ tự lựa chọn của câu, bất kể thứ tự gửi lên');
  assert.equal((await save(qMs, ['C'])).status, 200, 'chọn ít hơn N được phép (điểm một phần)');
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data)[0].answer, ['C']);

  const reject = async (aq, answer, why) => { const r = await save(aq, answer); assert.equal(r.status, 422, why); assert.equal(r.body.error.details[0].field, 'answer', why); return r; };
  const over = await reject(qMs, ['A', 'B', 'C'], 'chọn quá N=2');
  assert.match(over.body.error.details[0].message, /at most 2/);
  await reject(qMs, ['A', 'A'], 'trùng giá trị');
  await reject(qMs, ['A', 'Z'], 'giá trị không có trong lựa chọn');
  await reject(qMs, 'B', 'chuỗi cho câu chọn nhiều');
  await reject(qMc, ['B'], 'mảng cho câu một đáp án (không được làm 500)');
  await reject(qFb, ['x'], 'mảng cho câu điền từ (nếu lọt xuống .trim() sẽ thành lỗi 500)');
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${qMs.id}`, w.tokens.student1, { answer: { a: 1 } })).status, 422, 'object không hợp lệ');
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${qMs.id}`, w.tokens.student1, { answer: ['A', 'B', 'C', 'D', 'E', 'A', 'B', 'C', 'D', 'E', 'A'] })).status, 422, 'mảng quá dài bị chặn từ validator');
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data)[0].answer, ['C'], 'các lần bị từ chối không làm đổi câu trả lời đã lưu');

  assert.equal((await save(qMs, [])).status, 200, 'mảng rỗng = xóa câu trả lời');
  assert.equal(questionsOf((await w.getAttempt(att.id)).body.data)[0].answer, null);
  await save(qMs, ['B']); assert.equal((await save(qMs, null)).status, 200);
  assert.equal(questionsOf((await w.getAttempt(att.id)).body.data)[0].answer, null);
});

// ============================================================================================
// E. Luồng đầy đủ: nộp, điểm một phần, kết quả, số câu chiếm N số
// ============================================================================================
test('Luồng đầy đủ: nộp -> điểm một phần -> kết quả (correctAnswers, isCorrect chỉ khi trọn điểm); số câu hiển thị chiếm N số; lượt sau đúng hết được trọn điểm', async () => {
  const w = await world();
  const p = await mkPublished(w, { releasePolicy: 'after_submit', maxAttempts: 2 }, { questions: [ms(), mc(), ms({ content: { ...ms().content, selectCount: 3, prompt: 'Which THREE?' }, answerKey: { answers: ['A', 'C', 'E'], gradingMethod: 'normalized_exact' } })] });
  const att = (await w.start(p.id)).body.data;
  const qs = questionsOf(att);
  assert.deepEqual(qs.map((q) => [q.type, q.number, q.numberEnd ?? null]), [['multiple_select', 1, 2], ['multiple_choice', 3, null], ['multiple_select', 4, 6]], 'câu chọn nhiều chiếm N số: 1-2, 3, 4-6');
  assert.equal(qs[0].content.selectCount, 2); assert.equal(qs[2].content.selectCount, 3);
  assert.deepEqual([qs[0].points, qs[1].points, qs[2].points], [2, 1, 3]);

  await w.save(att.id, qs[0].id, ['B', 'A']);          // 1 đúng + 1 sai: 1/2 điểm
  await w.save(att.id, qs[1].id, 'B');                 // đúng: 1 điểm
  await w.save(att.id, qs[2].id, ['A', 'C', 'E']);     // đúng cả 3: 3 điểm
  assert.equal((await w.submit(att.id)).status, 200);

  const res = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  assert.equal(res.released, true);
  assert.deepEqual([res.score.rawScore, res.score.maxScore, res.score.percentage, res.score.complete], [5, 6, 83.3, true]);
  const r = res.sections[0].questions;
  assert.deepEqual([r[0].number, r[0].numberEnd, r[1].number, r[2].number, r[2].numberEnd], [1, 2, 3, 4, 6]);
  assert.deepEqual([r[0].isCorrect, r[0].score, r[0].maxScore], [false, 1, 2], 'điểm một phần: score > 0 nhưng isCorrect = false');
  assert.deepEqual(r[0].answer, ['A', 'B']);
  assert.deepEqual(r[0].correctAnswers, ['B', 'D']); assert.equal(r[0].selectedCorrectCount, 1);
  assert.ok(!('correctAnswer' in r[0]), 'câu chọn nhiều có correctAnswers (mảng), không có correctAnswer đơn');
  assert.deepEqual([r[2].isCorrect, r[2].score, r[2].selectedCorrectCount], [true, 3, 3]);
  assert.equal(r[1].correctAnswer, 'B'); assert.ok(!('correctAnswers' in r[1]), 'dạng cũ không đổi');
  assert.equal(res.score.correctCount, 2, 'correctCount chỉ đếm câu đạt TRỌN điểm');
  assert.equal(res.score.totalQuestions, 3, 'totalQuestions đếm theo câu trong đề (số hiển thị mới chiếm N số)');
  assert.deepEqual([res.sections[0].score.rawScore, res.sections[0].score.maxScore], [5, 6]);

  // Lịch sử có điểm đúng.
  const hist = (await w.call('get', '/me/attempts', w.tokens.student1)).body.data;
  assert.equal(hist[0].score.rawScore, 5);

  // Lượt 2: chọn đúng hết -> trọn điểm, isCorrect true.
  const att2 = (await w.start(p.id)).body.data; const q2 = questionsOf(att2);
  await w.save(att2.id, q2[0].id, ['D', 'B']); await w.save(att2.id, q2[1].id, 'B'); await w.save(att2.id, q2[2].id, ['E', 'C', 'A']);
  await w.submit(att2.id);
  const res2 = (await w.call('get', `/attempts/${att2.id}/result`, w.tokens.student1)).body.data;
  assert.deepEqual([res2.score.rawScore, res2.score.percentage, res2.score.correctCount], [6, 100, 3]);
  assert.equal(res2.sections[0].questions[0].isCorrect, true);
});

test('Bỏ trống câu chọn nhiều: 0 điểm, isCorrect false, không chặn việc chốt lượt', async () => {
  const w = await world();
  const p = await mkPublished(w, { releasePolicy: 'after_submit' }, { questions: [ms()] });
  const att = (await w.start(p.id)).body.data;
  assert.equal((await w.submit(att.id)).status, 200);
  const res = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  const q = res.sections[0].questions[0];
  assert.deepEqual([res.score.rawScore, res.score.maxScore, q.score, q.isCorrect, q.answer, q.selectedCorrectCount], [0, 2, 0, false, null, 0]);
  assert.deepEqual(q.correctAnswers, ['B', 'D']);
});

// ============================================================================================
// F. Bảo mật, snapshot, trộn
// ============================================================================================
test('Không lộ đáp án: payload làm bài và kết quả chưa công bố không có answers/correctAnswers/answerKey; selectCount (hướng dẫn) thì có', async () => {
  const w = await world();
  const p = await mkPublished(w, { releasePolicy: 'manual' }, { questions: [ms(), mc()] });
  const att = (await w.start(p.id)).body.data;
  const text = (b) => JSON.stringify(b);
  assertNoLeak(att, 'attempt');
  for (const k of ['"answers"', '"correctAnswers"', '"selectedCorrectCount"', '"gradingMethod"']) assert.ok(!text(att).includes(k), `lộ ${k} khi đang làm bài`);
  assert.ok(text(att).includes('"selectCount":2'), 'học viên cần biết phải chọn mấy đáp án');
  const qs = questionsOf(att);
  await w.save(att.id, qs[0].id, ['B', 'D']); await w.submit(att.id);
  const pending = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  assert.equal(pending.released, false);
  for (const k of ['"answers"', '"correctAnswers"', '"score"', '"isCorrect"', 'EXPLAIN-SECRET']) assert.ok(!text(pending).includes(k), `lộ ${k} khi chưa công bố`);
  assert.ok(!text(await w.getAttempt(att.id).then((r) => r.body)).includes('"correctAnswers"'));
});

test('Snapshot bất biến: sửa/đổi đáp án câu gốc sau khi publish KHÔNG đổi cách chấm và selectCount của đề đã giao', async () => {
  const w = await world();
  const p = await mkPublished(w, { releasePolicy: 'after_submit' }, { questions: [ms()] });
  const att = (await w.start(p.id)).body.data; const q = questionsOf(att)[0];
  await w.ok(w.call('patch', `/questions/${p.srcIds[0]}`, w.tokens.teacherA, { content: { ...ms().content, selectCount: 3 }, answerKey: { answers: ['A', 'C', 'E'], gradingMethod: 'normalized_exact' } }), 200);
  assert.equal(questionsOf((await w.getAttempt(att.id)).body.data)[0].content.selectCount, 2, 'đề đã giao vẫn là N=2');
  assert.equal((await w.save(att.id, q.id, ['A', 'C', 'E'])).status, 422, 'vẫn bị chặn theo snapshot (chọn quá 2)');
  await w.save(att.id, q.id, ['B', 'D']); await w.submit(att.id);
  const res = (await w.call('get', `/attempts/${att.id}/result`, w.tokens.student1)).body.data;
  assert.deepEqual([res.score.rawScore, res.sections[0].questions[0].correctAnswers], [2, ['B', 'D']], 'chấm theo đáp án lúc publish');
});

test('Không trộn lựa chọn của câu chọn nhiều (nhãn A-E được tham chiếu trong đề), kể cả khi đề bật shuffleOptions', async () => {
  const w = await world();
  const p = await mkPublished(w, { shuffleOptions: true }, { questions: [ms(), mc()] });
  const att = (await w.start(p.id)).body.data;
  assert.deepEqual(questionsOf(att).find((q) => q.type === 'multiple_select').content.options.map((o) => o.value), ['A', 'B', 'C', 'D', 'E']);
  // Tải lại cho cùng kết quả (thứ tự dẫn xuất từ seed đã lưu, không đổi).
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data).find((q) => q.type === 'multiple_select').content.options.map((o) => o.value), ['A', 'B', 'C', 'D', 'E']);
});

// ============================================================================================
// G. Import / Export Excel
// ============================================================================================
test('Excel: import multiple_select (answer "B|D", nhãn viết thường được chuẩn hóa, điểm bỏ trống = N), lỗi theo dòng/cột, xuất rồi import lại ổn định', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const header = QUESTION_COLUMNS.map((c) => c.key);
  const row = (o) => header.map((k) => (o[k] === undefined ? null : o[k]));
  const OPTS = 'A: It is free | B: It has a cafe | C: It opens at 9 am | D: It is closed on Mondays | E: It has a gift shop';
  const upload = async (rows) => {
    const buf = await makeXlsx({ Questions: [header, ...rows.map(row)] });
    const res = await request(w.app).post('/api/v1/files').set(bearer(A)).field('purpose', 'import').attach('file', buf, { filename: 'q.xlsx' });
    assert.equal(res.status, 201, JSON.stringify(res.body)); return res.body.data.id;
  };
  const base = { skillCode: 'reading', type: 'multiple_select', prompt: 'Which TWO facts?', options: OPTS };

  const good = await upload([{ ...base, externalId: 'MS-1', answer: 'b | D' }, { ...base, externalId: 'MS-2', answer: 'A|C|E', points: '1,5' }]);
  const imp = await w.call('post', '/questions/import', A, { fileId: good });
  assert.equal(imp.status, 201, JSON.stringify(imp.body));
  assert.equal(imp.body.data.summary.questionsCreated, 2);
  const list = (await w.call('get', '/questions?type=multiple_select&pageSize=50', A)).body.data;
  const by = Object.fromEntries(list.map((q) => [q.externalId, q]));
  assert.deepEqual([by['MS-1'].content.selectCount, by['MS-1'].answerKey.answers, by['MS-1'].points], [2, ['B', 'D'], 2], 'nhãn "b" -> "B", điểm bỏ trống = số đáp án');
  assert.deepEqual([by['MS-2'].content.selectCount, by['MS-2'].answerKey.answers, by['MS-2'].points], [3, ['A', 'C', 'E'], 1.5], 'điểm tùy chỉnh được giữ');

  // Lỗi theo dòng/cột (cả tệp không ghi gì).
  const bad = await upload([{ ...base, externalId: 'MS-3', answer: 'B' }, { ...base, externalId: 'MS-4', answer: 'B|Z' }, { ...base, externalId: 'MS-5', answer: 'B|B' }, { ...base, externalId: 'MS-6', answer: 'B|D', options: null }]);
  const fail = await w.call('post', '/questions/import', A, { fileId: bad });
  assert.equal(fail.status, 422);
  const where = fail.body.error.details.map((d) => `${d.row}:${d.field}`);
  assert.ok(['2:answer', '3:answer', '4:answer', '5:options'].every((k) => where.includes(k)), JSON.stringify(where));
  assert.equal((await w.call('get', '/questions?type=multiple_select&pageSize=50', A)).body.data.length, 2, 'không dòng nào được ghi');

  // Xuất: answer ghi dạng "B|D" (import lại được) và import lại không đổi gì.
  const exp = await request(w.app).get('/api/v1/questions/export?type=multiple_select').set(bearer(A)).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(exp.status, 200);
  const sheet = (await readWorkbook(exp.body)).find((s) => s.sheet === 'Questions').data;
  const [hdr, ...rows] = sheet; const ix = (k) => hdr.indexOf(k);
  const ex = Object.fromEntries(rows.map((r) => [r[ix('externalId')], r]));
  assert.equal(ex['MS-1'][ix('answer')], 'B|D'); assert.equal(ex['MS-2'][ix('answer')], 'A|C|E');
  const again = await w.call('post', '/questions/import', A, { fileId: await (async () => {
    const res = await request(w.app).post('/api/v1/files').set(bearer(A)).field('purpose', 'import').attach('file', exp.body, { filename: 'exp.xlsx' }); return res.body.data.id; })() });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.deepEqual([again.body.data.summary.questionsCreated, again.body.data.summary.questionsUpdated], [0, 2]);
});
