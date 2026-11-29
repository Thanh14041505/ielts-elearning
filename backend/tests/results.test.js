'use strict';
/**
 * M8: tự chấm khi chốt lượt + kết quả theo releasePolicy + lịch sử `GET /me/attempts`.
 * Chạy trên repository giả lập (mặc định) và trên MySQL thật (TEST_DB=1).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools, request } = require('./helpers/testApp');
const { createAttemptService } = require('../src/services/attemptService');
const { T0, MIN, SEC, at, iso, SECRET_EXPLANATION, SECRET_FILL, opts, mc, tf, fb, mkPublished, world, questionsOf } = require('./helpers/attemptKit');

test.after(closeAllPools);

// Bộ 4 câu có điểm khác nhau: mc1 (1đ, đáp án B), mc2 (2đ, đáp án B), tf (1đ, đáp án TRUE), fb (3đ, chấp nhận 2 đáp án). Tổng 7 điểm.
const questions = () => [
  mc({ points: 1 }),
  mc({ points: 2, content: { ...mc().content, prompt: 'Second pick?' } }),
  tf({ points: 1 }),
  fb({ points: 3, answerKey: { answer: SECRET_FILL, acceptedAnswers: [SECRET_FILL, 'zanzibar island'], maxWords: 2, gradingMethod: 'normalized_exact' } }),
];
const publish = (w, over = {}) => mkPublished(w, { releasePolicy: 'after_submit', ...over }, { questions: questions() });

// Làm bài: answers là mảng theo thứ tự trong đề (undefined = bỏ trống). Trả { att, aq }.
async function attempt(w, t, answers, { submit = true, who = 'student1' } = {}) {
  const att = (await w.start(t.id, who)).body.data;
  for (let i = 0; i < answers.length; i += 1) if (answers[i] !== undefined) await w.ok(w.save(att.id, t.aq[i], answers[i], who), 200);
  if (submit) await w.ok(w.submit(att.id, who), 200);
  return att;
}
const result = (w, id, who = 'student1') => w.call('get', `/attempts/${id}/result`, w.tokens[who]);

const RELEASED_ONLY_KEYS = ['score', 'rawScore', 'isCorrect', 'correctAnswer', 'acceptedAnswers', 'explanation', 'answerKey', 'sections', 'questions', 'percentage'];
function assertStatusOnly(body, label) {
  const text = JSON.stringify(body);
  for (const k of RELEASED_ONLY_KEYS) assert.ok(!text.includes(`"${k}"`), `${label}: chưa công bố mà lộ khóa ${k}`);
  assert.ok(!text.includes(SECRET_EXPLANATION), `${label}: lộ giải thích`);
  assert.ok(!text.toLowerCase().includes('zanzibar'), `${label}: lộ đáp án điền`);
}

// ============================================================================================
test('Tự chấm khi nộp: điểm từng câu, tổng điểm, tỉ lệ đúng; câu bỏ trống = 0; đáp án + giải thích có trong kết quả đã công bố', async () => {
  const w = await world();
  const t = await publish(w);
  // mc1 đúng (1đ), mc2 sai (0/2), tf bỏ trống, fb đúng với đáp án chấp nhận thứ hai viết hoa và thừa khoảng trắng (3đ)
  const att = await attempt(w, t, ['B', 'A', undefined, '  ZANZIBAR   island ']);
  const res = await result(w, att.id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = res.body.data;
  assert.deepEqual([r.released, r.status, r.releasePolicy, r.releaseReason], [true, 'submitted', 'after_submit', 'after_submit']);
  assert.deepEqual(r.score, { rawScore: 4, maxScore: 7, percentage: 57.1, correctCount: 2, answeredCount: 3, totalQuestions: 4, complete: true, pendingCount: 0 });
  assert.equal('band' in r || 'bandScore' in r || JSON.stringify(r).includes('band'), false, 'không quy đổi band');
  const qs = questionsOf(r);
  const byId = Object.fromEntries(qs.map((q) => [q.id, q]));
  const [q1, q2, q3, q4] = t.aq.map((id) => byId[id]);
  assert.deepEqual([q1.answer, q1.isCorrect, q1.score, q1.maxScore, q1.correctAnswer], ['B', true, 1, 1, 'B']);
  assert.deepEqual([q2.answer, q2.isCorrect, q2.score, q2.maxScore, q2.correctAnswer], ['A', false, 0, 2, 'B']);
  assert.deepEqual([q3.answer, q3.isCorrect, q3.score, q3.maxScore, q3.correctAnswer], [null, false, 0, 1, 'TRUE']);
  assert.deepEqual([q4.answer, q4.isCorrect, q4.score, q4.maxScore, q4.correctAnswer], ['ZANZIBAR   island', true, 3, 3, SECRET_FILL]);
  assert.deepEqual(q4.acceptedAnswers, [SECRET_FILL, 'zanzibar island']);
  assert.equal(q1.explanation, SECRET_EXPLANATION);
  assert.deepEqual(r.sections[0].score, { rawScore: 4, maxScore: 7 });
  assert.deepEqual(r.assessment, { id: t.id, title: 'Reading mock', type: 'mock_test' });
  assert.deepEqual(qs.map((q) => q.number), [1, 2, 3, 4]);
  // Cùng kết quả khi gọi lại
  assert.deepEqual((await result(w, att.id)).body.data, r);
});

test('Điểm tuyệt đối / bằng 0 / tỉ lệ đúng làm tròn', async () => {
  const w = await world();
  const t = await publish(w, { maxAttempts: 3 });
  const perfect = await attempt(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  assert.deepEqual((await result(w, perfect.id)).body.data.score, { rawScore: 7, maxScore: 7, percentage: 100, correctCount: 4, answeredCount: 4, totalQuestions: 4, complete: true, pendingCount: 0 });
  const zero = await attempt(w, t, []);
  assert.deepEqual((await result(w, zero.id)).body.data.score, { rawScore: 0, maxScore: 7, percentage: 0, correctCount: 0, answeredCount: 0, totalQuestions: 4, complete: true, pendingCount: 0 });
  // Chọn rồi bỏ chọn = bỏ trống
  const cleared = await attempt(w, t, ['B', null, 'FALSE', '   ']);
  assert.deepEqual((await result(w, cleared.id)).body.data.score, { rawScore: 1, maxScore: 7, percentage: 14.3, correctCount: 1, answeredCount: 2, totalQuestions: 4, complete: true, pendingCount: 0 });
});

test('Công bố theo releasePolicy: after_submit / after_grading / after_close / manual (đồng hồ giả, đúng ranh giới)', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  const closes = at(T0, 120 * MIN);

  // after_submit: đang làm thì chưa; nộp xong thì có
  const t1 = await publish(w, { releasePolicy: 'after_submit' });
  const a1 = await attempt(w, t1, ['B'], { submit: false });
  const midway = (await result(w, a1.id)).body.data;
  assert.deepEqual([midway.released, midway.status, midway.releaseReason], [false, 'in_progress', 'not_submitted']);
  assertStatusOnly(midway, 'đang làm dở');
  await w.ok(w.submit(a1.id), 200);
  assert.equal((await result(w, a1.id)).body.data.released, true);

  // after_grading: mọi câu tự chấm nên xong ngay khi nộp
  const t2 = await publish(w, { releasePolicy: 'after_grading' });
  const a2 = await attempt(w, t2, ['B']);
  assert.deepEqual([(await result(w, a2.id)).body.data.released, (await result(w, a2.id)).body.data.releaseReason], [true, 'after_grading']);

  // after_close: chưa tới giờ đóng thì chưa; đúng giờ đóng thì có
  const t3 = await publish(w, { releasePolicy: 'after_close', closesAt: iso(closes) });
  const a3 = await attempt(w, t3, ['B', 'B']);
  const before = (await result(w, a3.id)).body.data;
  assert.deepEqual([before.released, before.releaseReason, before.releasesAt], [false, 'waiting_for_close', iso(closes)]);
  assertStatusOnly(before, 'after_close trước giờ đóng');
  w.setNow(at(closes, -1 * SEC));
  assert.equal((await result(w, a3.id)).body.data.released, false, 'trước closesAt 1 giây vẫn chưa');
  w.setNow(closes);
  const open = (await result(w, a3.id)).body.data;
  assert.equal(open.released, true, 'đúng closesAt thì công bố'); assert.equal(open.score.rawScore, 3);

  // after_close mà đề không có closesAt: không bao giờ tự công bố
  w.setNow(T0);
  const t4 = await publish(w, { releasePolicy: 'after_close' });
  const a4 = await attempt(w, t4, ['B']);
  w.setNow(at(T0, 1000 * 24 * 60 * MIN));
  const never = (await result(w, a4.id)).body.data;
  assert.deepEqual([never.released, never.releaseReason, never.releasesAt], [false, 'no_close_time', null]);
  assertStatusOnly(never, 'after_close không có closesAt');

  // manual: chỉ khi giáo viên bật resultsReleased; tắt lại thì ẩn lại
  w.setNow(T0);
  const t5 = await publish(w, { releasePolicy: 'manual' });
  const a5 = await attempt(w, t5, ['B']);
  const waiting = (await result(w, a5.id)).body.data;
  assert.deepEqual([waiting.released, waiting.releaseReason], [false, 'waiting_for_teacher']);
  assertStatusOnly(waiting, 'manual');
  await w.ok(w.call('patch', `/assessments/${t5.id}`, A, { resultsReleased: true }), 200);
  assert.deepEqual([(await result(w, a5.id)).body.data.released, (await result(w, a5.id)).body.data.score.rawScore], [true, 1]);
  await w.ok(w.call('patch', `/assessments/${t5.id}`, A, { resultsReleased: false }), 200);
  assertStatusOnly((await result(w, a5.id)).body.data, 'manual sau khi thu hồi');

  // resultsReleased công bố sớm cho cả after_close
  const t6 = await publish(w, { releasePolicy: 'after_close', closesAt: iso(at(T0, 500 * MIN)) });
  const a6 = await attempt(w, t6, ['B']);
  assert.equal((await result(w, a6.id)).body.data.released, false);
  await w.ok(w.call('patch', `/assessments/${t6.id}`, A, { resultsReleased: true }), 200);
  assert.equal((await result(w, a6.id)).body.data.released, true);
});

test('Chưa công bố: payload CHỈ có trạng thái, và GET attempt / me/attempts cũng không lộ điểm hay đáp án', async () => {
  const w = await world();
  const t = await publish(w, { releasePolicy: 'manual' });
  // Câu điền trả lời SAI để chuỗi đáp án đúng chỉ có thể xuất hiện nếu server làm lộ (câu trả lời của chính học viên không chứa nó)
  const att = await attempt(w, t, ['B', 'B', 'TRUE', 'a wrong guess']);
  const res = await result(w, att.id);
  assert.equal(res.status, 200);
  assertStatusOnly(res.body, 'result');
  assert.deepEqual(Object.keys(res.body.data).sort(), ['assessmentId', 'attemptNo', 'id', 'releasePolicy', 'releaseReason', 'released', 'releasesAt', 'startedAt', 'status', 'submittedAt', 'timeSpentSeconds']);
  // GET /attempts/:id của lượt đã nộp: không có điểm, đáp án đúng, giải thích
  const got = (await w.getAttempt(att.id)).body.data;
  const text = JSON.stringify(got);
  for (const k of ['rawScore', 'isCorrect', 'correctAnswer', 'acceptedAnswers', 'explanation', 'answerKey', 'objectiveScore', 'totalScore']) assert.ok(!text.includes(`"${k}"`), `GET attempt lộ ${k}`);
  assert.ok(!text.includes(SECRET_EXPLANATION)); assert.ok(!text.toLowerCase().includes('zanzibar'));
  // Response nộp bài không có điểm
  const sub = await w.submit(att.id);
  for (const k of ['rawScore', 'score', 'totalScore', 'objectiveScore', 'maxScore']) assert.ok(!JSON.stringify(sub.body).includes(`"${k}"`), `submit lộ ${k}`);
  // Lịch sử: có lượt, nhưng score = null
  const list = (await w.call('get', '/me/attempts', w.tokens.student1)).body;
  assert.equal(list.data.length, 1); assert.equal(list.data[0].released, false); assert.equal(list.data[0].score, null);
  assertStatusOnly({ ...list, data: list.data.map(({ score, ...rest }) => rest) }, 'me/attempts');
});

test('Lượt tự chốt khi hết giờ cũng được chấm; câu trả lời gửi sau hạn không được tính', async () => {
  const w = await world();
  const t = await publish(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.save(att.id, t.aq[0], 'B'), 200);                   // đúng, trong hạn
  w.setNow(at(T0, 30 * MIN + 4 * SEC));                              // trong ân hạn: vẫn nhận
  await w.ok(w.save(att.id, t.aq[1], 'B'), 200);                   // đúng (2đ), trễ trong ân hạn
  w.setNow(at(T0, 31 * MIN));                                        // quá ân hạn
  assert.equal((await w.save(att.id, t.aq[2], 'TRUE')).status, 409); // không được tính
  const r = (await result(w, att.id)).body.data;
  assert.deepEqual([r.status, r.released, r.submittedAt], ['auto_submitted', true, iso(at(T0, 30 * MIN))]);
  assert.deepEqual(r.score, { rawScore: 3, maxScore: 7, percentage: 42.9, correctCount: 2, answeredCount: 2, totalQuestions: 4, complete: true, pendingCount: 0 });

  // Chỉ gọi result khi đã quá hạn (không ai chạm tới trước đó): vẫn chốt + chấm
  w.setNow(T0);
  const t2 = await publish(w);
  const a2 = (await w.start(t2.id)).body.data;
  await w.ok(w.save(a2.id, t2.aq[0], 'B'), 200);
  w.setNow(at(T0, 90 * MIN));
  const r2 = (await result(w, a2.id)).body.data;
  assert.deepEqual([r2.status, r2.released, r2.score.rawScore], ['auto_submitted', true, 1]);
});

test('Kết quả BẤT BIẾN: sửa/lưu trữ câu hỏi gốc sau khi nộp không đổi điểm, đáp án, giải thích', async () => {
  const w = await world();
  const t = await publish(w);
  const att = await attempt(w, t, ['B', 'A', 'TRUE', SECRET_FILL]);
  const before = (await result(w, att.id)).body.data;
  const A = w.tokens.teacherA;
  // Đổi đáp án đúng của câu 1 sang A, đổi điểm câu 2, đổi giải thích, lưu trữ câu 3
  await w.ok(w.call('patch', `/questions/${t.srcIds[0]}`, A, { answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' }, explanation: 'ĐÃ SỬA GIẢI THÍCH', points: 9 }), 200);
  await w.ok(w.call('patch', `/questions/${t.srcIds[1]}`, A, { points: 9 }), 200);
  await w.ok(w.call('patch', `/questions/${t.srcIds[2]}`, A, { status: 'archived' }), 200);
  const after = (await result(w, att.id)).body.data;
  assert.deepEqual(after, before);
  assert.ok(!JSON.stringify(after).includes('ĐÃ SỬA'));
  // Lượt MỚI sau khi sửa câu gốc vẫn chấm theo snapshot của đề (đáp án cũ B)
  const t2 = await publish(w);
  await w.ok(w.call('patch', `/questions/${t2.srcIds[0]}`, A, { answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } }), 200);
  const a2 = await attempt(w, t2, ['B']);
  assert.equal((await result(w, a2.id)).body.data.score.rawScore, 1, 'chấm theo snapshot, không theo câu gốc đã sửa');
});

test('Kết quả giữ đúng thứ tự, số câu và thứ tự lựa chọn đã trộn lúc làm bài', async () => {
  const w = await world();
  const t = await publish(w, { randomizeQuestions: true, shuffleOptions: true, maxAttempts: 6 });
  const seen = new Set();
  for (let n = 0; n < 5; n += 1) {
    const att = (await w.start(t.id)).body.data;
    for (const q of questionsOf(att)) if (q.type === 'multiple_choice') await w.ok(w.save(att.id, q.id, 'B'), 200);
    await w.ok(w.submit(att.id), 200);
    const r = (await result(w, att.id)).body.data;
    assert.deepEqual(questionsOf(r).map((q) => [q.id, q.number]), questionsOf(att).map((q) => [q.id, q.number]));
    assert.deepEqual(questionsOf(r).map((q) => q.content.options?.map((o) => o.value).join('')), questionsOf(att).map((q) => q.content.options?.map((o) => o.value).join('')));
    assert.equal(r.score.rawScore, 3, 'chấm theo GIÁ TRỊ lựa chọn, không theo vị trí đã trộn');
    seen.add(questionsOf(att).map((q) => q.id).join(','));
  }
  assert.ok(seen.size > 1, 'các lượt có thứ tự khác nhau');
});

test('Quyền xem kết quả: chỉ chủ lượt; staff/ẩn danh bị chặn; lượt không tồn tại 404', async () => {
  const w = await world();
  const t = await publish(w);
  const att = await attempt(w, t, ['B']);
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  assert.equal((await result(w, att.id, 'student2')).status, 404, 'học viên khác (kể cả cùng lớp)');
  for (const who of ['admin', 'manager', 'teacherA', 'teacherB']) assert.equal((await result(w, att.id, who)).status, 403, who);
  assert.equal((await request(w.app).get(`/api/v1/attempts/${att.id}/result`)).status, 401);
  assert.equal((await result(w, 99999)).status, 404);
  assert.equal((await w.call('get', '/attempts/abc/result', w.tokens.student1)).status, 422);
});

test('GET /me/attempts: chỉ lượt của mình, mới nhất trước, phân trang, lọc theo đề; điểm chỉ ở lượt đã công bố', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const open = await publish(w, { releasePolicy: 'after_submit', maxAttempts: 5, title: 'Open results' });
  const hidden = await publish(w, { releasePolicy: 'manual', title: 'Hidden results' });
  const a1 = await attempt(w, open, ['B']);                 // 1đ
  const a2 = await attempt(w, open, ['B', 'B']);            // 3đ
  const a3 = await attempt(w, hidden, ['B']);               // ẩn
  const a4 = await attempt(w, open, ['A'], { submit: false }); // đang làm dở
  await attempt(w, open, ['B', 'B', 'TRUE', SECRET_FILL], { who: 'student2' }); // của người khác

  const list = (await w.call('get', '/me/attempts', w.tokens.student1)).body;
  assert.deepEqual(list.data.map((x) => x.id), [a4.id, a3.id, a2.id, a1.id], 'mới nhất trước');
  assert.deepEqual(list.pagination, { page: 1, pageSize: 20, totalItems: 4, totalPages: 1 });
  const byId = Object.fromEntries(list.data.map((x) => [x.id, x]));
  assert.deepEqual([byId[a4.id].status, byId[a4.id].released, byId[a4.id].score], ['in_progress', false, null]);
  assert.deepEqual([byId[a3.id].released, byId[a3.id].score, byId[a3.id].releaseReason], [false, null, 'waiting_for_teacher']);
  assert.deepEqual(byId[a2.id].score, { rawScore: 3, maxScore: 7, percentage: 42.9, complete: true });
  assert.deepEqual(byId[a1.id].score, { rawScore: 1, maxScore: 7, percentage: 14.3, complete: true });
  assert.deepEqual(byId[a2.id].assessment, { id: open.id, title: 'Open results', type: 'mock_test' });
  assert.equal(byId[a2.id].attemptNo, 2);
  assert.ok(!JSON.stringify(list).includes('correctAnswer') && !JSON.stringify(list).includes(SECRET_EXPLANATION));

  const p1 = (await w.call('get', '/me/attempts?pageSize=3', w.tokens.student1)).body;
  assert.deepEqual([p1.data.length, p1.pagination.totalItems, p1.pagination.totalPages], [3, 4, 2]);
  const p2 = (await w.call('get', '/me/attempts?pageSize=3&page=2', w.tokens.student1)).body;
  assert.deepEqual(p2.data.map((x) => x.id), [a1.id]);
  const filtered = (await w.call('get', `/me/attempts?assessmentId=${hidden.id}`, w.tokens.student1)).body;
  assert.deepEqual(filtered.data.map((x) => x.id), [a3.id]);
  const other = (await w.call('get', '/me/attempts', w.tokens.student2)).body;
  assert.equal(other.data.length, 1, 'chỉ thấy lượt của chính mình'); assert.equal(other.data[0].score.rawScore, 7);
  assert.equal((await w.call('get', '/me/attempts?pageSize=101', w.tokens.student1)).status, 422);
  assert.equal((await w.call('get', '/me/attempts?assessmentId=0', w.tokens.student1)).status, 422);
  for (const who of ['admin', 'manager', 'teacherA']) assert.equal((await w.call('get', '/me/attempts', w.tokens[who])).status, 403, who);
  assert.equal((await w.call('get', '/me/attempts', null)).status, 401);
});

test('Chấm tự động ghi điểm vào DB khi chốt: audit không chứa đáp án; nộp lần hai không chấm lại', async () => {
  const w = await world();
  const t = await publish(w);
  const att = await attempt(w, t, ['B', 'B', 'TRUE', SECRET_FILL]);
  const first = (await result(w, att.id)).body.data;
  await w.ok(w.submit(att.id), 200); // nộp lần hai
  assert.deepEqual((await result(w, att.id)).body.data, first);
  const audits = JSON.stringify(await w.audits());
  assert.ok(!audits.toLowerCase().includes('zanzibar') && !audits.includes(SECRET_EXPLANATION), 'audit không chứa đáp án/giải thích');
});

test('Lệnh quét định kỳ cũng CHẤM lượt quá hạn (không chỉ đổi trạng thái)', async () => {
  const w = await world();
  const t = await publish(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.save(att.id, t.aq[0], 'B'), 200); await w.ok(w.save(att.id, t.aq[3], ' zanzibar island '), 200);
  w.setNow(at(T0, 45 * MIN));
  const sweeper = createAttemptService({ ...w.repos, graceSeconds: 5, now: w.now });
  assert.deepEqual(await sweeper.finalizeExpired(), { scanned: 1, finalized: 1 });
  const r = (await result(w, att.id)).body.data; // chỉ ĐỌC kết quả, lượt đã được quét chốt từ trước
  assert.deepEqual([r.status, r.released, r.score.rawScore, r.score.correctCount], ['auto_submitted', true, 4, 2]);
});
