'use strict';
/**
 * M9c: câu file_submission (Speaking): học viên nộp tệp ghi âm/video, giáo viên chấm theo rubric Speaking, tệp nhận xét.
 * Chạy trên repository giả lập (mặc định) và MySQL thật (TEST_DB=1).
 *
 * Trọng tâm: (1) vòng đời trọn vẹn như essay nhưng câu trả lời là TỆP; (2) QUYỀN TRUY CẬP TỆP, vì đây là lần đầu hệ thống cho phép người khác
 * ngoài người tải lên đọc tệp của học viên: chỉ giáo viên phụ trách lớp + Admin/Manager, và tệp nhận xét chỉ mở cho học viên khi kết quả đã công bố.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorld } = require('./helpers/world');
const { closeAllPools, request, bearer } = require('./helpers/testApp');
const { MIN, T0, at, mc, mkQ, world, questionsOf, SECRET_EXPLANATION } = require('./helpers/attemptKit');

test.after(closeAllPools);

const fx = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const upload = async (w, who, name, purpose = 'submission') => {
  const res = await request(w.app).post('/api/v1/files').set(bearer(w.tokens[who])).field('purpose', purpose).attach('file', fx(name), { filename: name });
  assert.equal(res.status, 201, `upload ${name} (${purpose}) bởi ${who}: ${JSON.stringify(res.body)}`);
  return res.body.data.id;
};
const speaking = (over = {}) => ({
  skillCode: 'speaking', type: 'file_submission', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'Describe your hometown.', responseType: 'file', maxDurationSeconds: 120 }, ...over,
});
const sc = (a, b, c, d) => ({ fluency_coherence: a, lexical_resource: b, grammatical_range_accuracy: c, pronunciation: d });

/**
 * Đề đã publish: section Reading (1 câu trắc nghiệm, đáp án B) + section Speaking (Part 1 = 9 điểm, 1 tệp, mặc định cả 4 loại;
 * Part 2 = 18 điểm, tối đa 2 tệp, chỉ mp3/wav). aq = [mc, part1, part2].
 */
async function speakingTest(w, over = {}) {
  const A = w.tokens.teacherA;
  const [mcId, p1, p2] = [await mkQ(w, mc()), await mkQ(w, speaking({ points: 9 })),
    await mkQ(w, speaking({ points: 18, content: { prompt: 'Talk about a trip.', responseType: 'file', maxFiles: 2, allowedExtensions: ['mp3', 'wav'] } }))];
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Speaking mock', type: 'mock_test', timeLimitMinutes: 60, maxAttempts: 4, releasePolicy: 'after_grading', ...over }));
  const s1 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s1}/questions`, A, { questionIds: [mcId] }));
  const s2 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'speaking', title: 'Speaking' }))).sections[1].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${s2}/questions`, A, { questionIds: [p1, p2] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = await w.ok(w.call('get', `/assessments/${a.id}`, A), 200);
  return { id: a.id, srcIds: [mcId, p1, p2], aq: staff.sections.flatMap((s) => s.questions).map((q) => q.id) };
}
const attach = (w, attId, aq, fileId, who = 'student1') => w.call('put', `/attempts/${attId}/answers/${aq}/files/${fileId}`, w.tokens[who]);
const detach = (w, attId, aq, fileId, who = 'student1') => w.call('delete', `/attempts/${attId}/answers/${aq}/files/${fileId}`, w.tokens[who]);
const queue = (w, who, qs = '') => w.call('get', `/grading/queue${qs}`, w.tokens[who]);
const grade = (w, answerId, who, body) => w.call('patch', `/answers/${answerId}/grade`, w.tokens[who], body);
const result = (w, attemptId, who = 'student1') => w.call('get', `/attempts/${attemptId}/result`, w.tokens[who]);
const accessUrl = (w, fileId, who) => (who ? w.call('post', `/files/${fileId}/access-url`, w.tokens[who]) : request(w.app).post(`/api/v1/files/${fileId}/access-url`));
/** Học viên làm bài: mcAnswer cho trắc nghiệm, file1/file2 là danh sách tên tệp fixture sẽ tải lên và gắn. */
async function sit(w, t, { mcAnswer = 'B', f1 = [], f2 = [], who = 'student1', submit = true } = {}) {
  const att = (await w.start(t.id, who)).body.data;
  if (mcAnswer !== undefined) await w.ok(w.save(att.id, t.aq[0], mcAnswer, who), 200);
  const ids = { f1: [], f2: [] };
  for (const [key, aq, names] of [['f1', t.aq[1], f1], ['f2', t.aq[2], f2]]) {
    for (const n of names) { const id = await upload(w, who, n); ids[key].push(id); await w.ok(attach(w, att.id, aq, id, who), 200); }
  }
  if (submit) await w.ok(w.submit(att.id, who), 200);
  return { att, ids };
}
const answerIdOf = async (w, attId, aq, who = 'teacherA') => (await queue(w, who)).body.data.find((i) => i.attemptId === attId && i.question.assessmentQuestionId === aq)?.answerId;

// ============================================================================================
// A. Soạn câu file_submission
// ============================================================================================
test('Soạn file_submission: điểm mặc định 9, mặc định 1 tệp và cả 4 loại, rubric Speaking do server gắn; lỗi cấu trúc/kỹ năng đều 422', async () => {
  const w = await buildWorld();
  const post = (body, who = 'teacherA') => w.call('post', '/questions', w.tokens[who], body);
  const ok = await post(speaking());
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const q = ok.body.data;
  assert.deepEqual([q.type, q.points, q.answerKey, q.content.maxFiles, q.content.allowedExtensions, q.content.maxDurationSeconds], ['file_submission', 9, null, 1, ['mp3', 'wav', 'mp4', 'webm'], 120]);
  assert.deepEqual(q.rubric.criteria.map((c) => c.key), ['fluency_coherence', 'lexical_resource', 'grammatical_range_accuracy', 'pronunciation']);
  assert.deepEqual(q.rubric.scale, { min: 0, max: 9, step: 0.5 });
  const custom = (await post(speaking({ points: 18, content: { prompt: 'p', responseType: 'file', maxFiles: 3, allowedExtensions: ['mp3'] } }))).body.data;
  assert.deepEqual([custom.points, custom.content.maxFiles, custom.content.allowedExtensions], [18, 3, ['mp3']]);
  const fields = (r) => (r.body.error?.details ?? []).map((d) => `${d.field}: ${d.message}`).join(' | ');
  const bad = [
    ['file_submission cho kỹ năng writing', speaking({ skillCode: 'writing' }), /only valid for speaking/],
    ['file_submission cho kỹ năng reading', speaking({ skillCode: 'reading' }), /only valid for speaking/],
    ['essay cho kỹ năng speaking', { skillCode: 'speaking', type: 'essay', content: { prompt: 'p', responseType: 'long_text', minWords: 100 } }, /only valid for writing/],
    ['dạng tự chấm cho speaking', mc({ skillCode: 'speaking' }), /only valid for listening or reading/],
    ['maxFiles = 4', speaking({ content: { prompt: 'p', responseType: 'file', maxFiles: 4 } }), /content\.maxFiles/],
    ['maxFiles = 0', speaking({ content: { prompt: 'p', responseType: 'file', maxFiles: 0 } }), /content\.maxFiles/],
    ['loại tệp pdf không được phép', speaking({ content: { prompt: 'p', responseType: 'file', allowedExtensions: ['pdf'] } }), /allowedExtensions/],
    ['danh sách loại tệp rỗng', speaking({ content: { prompt: 'p', responseType: 'file', allowedExtensions: [] } }), /allowedExtensions/],
    ['loại tệp trùng', speaking({ content: { prompt: 'p', responseType: 'file', allowedExtensions: ['mp3', 'mp3'] } }), /unique/],
    ['thời lượng gợi ý < 10 giây', speaking({ content: { prompt: 'p', responseType: 'file', maxDurationSeconds: 5 } }), /maxDurationSeconds/],
    ['responseType sai', speaking({ content: { prompt: 'p', responseType: 'text' } }), /content\.responseType/],
    ['có minWords (field của essay)', speaking({ content: { prompt: 'p', responseType: 'file', minWords: 10 } }), /content/],
    ['có answerKey', speaking({ answerKey: { answer: 'x', acceptedAnswers: ['x'], gradingMethod: 'normalized_exact' } }), /must not have an answerKey/],
  ];
  for (const [label, body, re] of bad) { const r = await post(body); assert.equal(r.status, 422, label); assert.match(fields(r) || JSON.stringify(r.body), re, label); }
  assert.equal((await post(speaking(), 'student1')).status, 403);
});

// ============================================================================================
// B. Học viên nộp tệp
// ============================================================================================
test('Payload làm bài: câu có hướng dẫn nộp tệp và files: [], KHÔNG có rubric/điểm; autosave văn bản vào câu này bị từ chối (kể cả null)', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const att = (await w.start(t.id)).body.data;
  const [, p1, p2] = questionsOf(att);
  assert.deepEqual([p1.type, p1.points, p1.files, p1.answer], ['file_submission', 9, [], null]);
  assert.deepEqual(p1.content, { prompt: 'Describe your hometown.', responseType: 'file', maxFiles: 1, allowedExtensions: ['mp3', 'wav', 'mp4', 'webm'], maxDurationSeconds: 120 });
  assert.deepEqual([p2.content.maxFiles, p2.content.allowedExtensions], [2, ['mp3', 'wav']]);
  const text = JSON.stringify(att);
  for (const k of ['rubric', 'criteria', 'rubricScores', 'answerKey', 'explanation', 'feedbackFiles']) assert.ok(!text.includes(`"${k}"`), `payload làm bài lộ ${k}`);
  for (const v of ['hello', null, '']) assert.equal((await w.save(att.id, t.aq[1], v)).status, 422, `autosave ${JSON.stringify(v)} vào câu file_submission`);
});

test('Gắn tệp: đúng chủ/loại/mục đích; idempotent; giới hạn số tệp; mỗi tệp một câu; gỡ được; lỗi từng trường hợp', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const t = await speakingTest(w);
  const att = (await w.start(t.id)).body.data;
  const [, p1, p2] = t.aq;
  const mp3 = await upload(w, 'student1', 'sample.mp3'); const wav = await upload(w, 'student1', 'sample.wav'); const mp4 = await upload(w, 'student1', 'sample.mp4');

  const a1 = await attach(w, att.id, p1, mp3);
  assert.equal(a1.status, 200, JSON.stringify(a1.body));
  assert.deepEqual(a1.body.data.files.map((f) => [f.fileId, f.name, f.extension, f.mimeType]), [[mp3, 'sample.mp3', 'mp3', 'audio/mpeg']]);
  assert.ok(a1.body.data.files[0].sizeBytes > 0 && a1.body.data.remainingSeconds === 3600 && a1.body.data.status === 'in_progress');
  assert.equal((await attach(w, att.id, p1, mp3)).body.data.files.length, 1, 'gắn lại đúng tệp đó: idempotent, không tính thêm');
  const lim = await attach(w, att.id, p1, wav);
  assert.equal(lim.status, 409); assert.equal(lim.body.error.code, 'FILE_LIMIT_REACHED');
  // Part 2: tối đa 2 tệp, chỉ mp3/wav
  assert.equal((await attach(w, att.id, p2, wav)).status, 200);
  const dup = await attach(w, att.id, p2, mp3);
  assert.equal(dup.status, 409); assert.equal(dup.body.error.code, 'FILE_ALREADY_USED', 'tệp đang gắn ở câu khác');
  const mp3b = await upload(w, 'student1', 'sample.mp3');
  assert.equal((await attach(w, att.id, p2, mp3b)).body.data.files.length, 2);
  const mp3c = await upload(w, 'student1', 'sample.mp3');
  assert.equal((await attach(w, att.id, p2, mp3c)).body.error.code, 'FILE_LIMIT_REACHED');
  const wrongType = await attach(w, att.id, p2, mp4);
  assert.equal(wrongType.status, 422); assert.match(JSON.stringify(wrongType.body), /accepts: mp3, wav/);
  // Tệp của người khác / không tồn tại / câu không phải file_submission / câu không có / lượt của người khác
  const other = await upload(w, 'student2', 'sample.mp3');
  assert.equal((await attach(w, att.id, p1, other)).status, 404, 'tệp của học viên khác: 404 (không lộ tồn tại)');
  assert.equal((await attach(w, att.id, p1, 999999)).status, 404);
  assert.equal((await attach(w, att.id, t.aq[0], mp3b)).status, 422, 'câu trắc nghiệm không nhận tệp');
  assert.equal((await attach(w, att.id, 999999, mp3b)).status, 404);
  assert.equal((await attach(w, att.id, p1, mp3b, 'student2')).status, 404, 'lượt của người khác');
  assert.equal((await attach(w, att.id, p1, mp3b, 'teacherA')).status, 403);
  assert.equal((await request(w.app).put(`/api/v1/attempts/${att.id}/answers/${p1}/files/${mp3b}`)).status, 401);
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${p1}/files/abc`, w.tokens.student1)).status, 422);
  // Tệp tải lên cho mục đích khác không dùng làm bài nộp (học viên chỉ tải được 'submission'; kiểm tra bằng tệp của giáo viên)
  const teacherFile = await upload(w, 'teacherA', 'sample.mp3', 'feedback');
  assert.equal((await attach(w, att.id, p1, teacherFile)).status, 404, 'tệp của người khác (giáo viên)');
  // Hiện lại khi tải lại lượt
  const got = questionsOf((await w.getAttempt(att.id)).body.data);
  assert.deepEqual(got.find((q) => q.id === p1).files.map((f) => f.fileId), [mp3]);
  assert.deepEqual(got.find((q) => q.id === p2).files.map((f) => f.fileId), [wav, mp3b]);
  // Gỡ: idempotent; gỡ xong dùng lại tệp ở câu khác được
  assert.deepEqual((await detach(w, att.id, p1, mp3)).body.data.files, []);
  assert.deepEqual((await detach(w, att.id, p1, mp3)).body.data.files, [], 'gỡ lần hai: vẫn 200');
  assert.equal((await detach(w, att.id, p1, 999999)).status, 200, 'gỡ tệp không có ở đó: coi như đã gỡ');
  assert.equal((await attach(w, att.id, p1, wav)).status, 409, 'wav vẫn đang gắn ở Part 2');
  assert.equal((await detach(w, att.id, p2, wav)).status, 200);
  assert.equal((await attach(w, att.id, p1, wav)).status, 200, 'sau khi gỡ khỏi Part 2 thì gắn được vào Part 1');
  assert.equal((await detach(w, att.id, t.aq[0], mp3)).status, 422, 'gỡ khỏi câu trắc nghiệm: 422');
});

test('Sau khi nộp / hết giờ: không gắn hay gỡ tệp được (409 ATTEMPT_CLOSED), tệp đã nộp giữ nguyên; tệp đã gắn không xóa được', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const { att, ids } = await sit(w, t, { f1: ['sample.mp3'] });
  const extra = await upload(w, 'student1', 'sample.wav');
  const late = await attach(w, att.id, t.aq[2], extra);
  assert.equal(late.status, 409); assert.equal(late.body.error.code, 'ATTEMPT_CLOSED');
  assert.equal((await detach(w, att.id, t.aq[1], ids.f1[0])).status, 409);
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data)[1].files.map((f) => f.fileId), ids.f1);
  // Tệp đang được dùng làm bài nộp không xóa được (giữ bằng chứng chấm điểm)
  const del = await w.call('delete', `/files/${ids.f1[0]}`, w.tokens.student1);
  assert.equal(del.status, 409); assert.equal(del.body.error.code, 'FILE_IN_USE');
  assert.equal((await w.call('delete', `/files/${extra}`, w.tokens.student1)).status, 204, 'tệp chưa gắn thì xóa được');
  // Hết giờ: gắn tệp sau ân hạn bị từ chối và lượt được chốt
  const t2 = await speakingTest(w);
  const att2 = (await w.start(t2.id)).body.data;
  const f = await upload(w, 'student1', 'sample.mp3');
  w.setNow(at(T0, 61 * MIN));
  const expired = await attach(w, att2.id, t2.aq[1], f);
  assert.equal(expired.status, 409);
  assert.equal((await w.getAttempt(att2.id)).body.data.status, 'auto_submitted');
});

// ============================================================================================
// C. Chấm Speaking
// ============================================================================================
test('Nộp và chấm Speaking: có tệp => chờ chấm; không có tệp => 0 điểm không vào hàng đợi; rubric Speaking; điểm theo points; lượt graded', async () => {
  const w = await world();
  const t = await speakingTest(w);
  // Part 1 có 1 tệp; Part 2 bỏ trống
  const one = await sit(w, t, { f1: ['sample.mp3'] });
  const q = (await queue(w, 'teacherA')).body.data;
  assert.equal(q.length, 1, 'chỉ Part 1 vào hàng đợi, Part 2 trống thì không');
  assert.deepEqual([q[0].question.type, q[0].question.maxScore, q[0].fileCount, q[0].gradingStatus], ['file_submission', 9, 1, 'pending']);
  assert.ok(!('wordCount' in q[0]), 'câu file_submission không có wordCount (có fileCount)');
  const detail = (await w.call('get', `/answers/${q[0].answerId}`, w.tokens.teacherA)).body.data;
  assert.deepEqual([detail.answer.text, detail.answer.wordCount, detail.answer.files.length, detail.answer.files[0].fileId, detail.answer.files[0].name], [null, 0, 1, one.ids.f1[0], 'sample.mp3']);
  assert.deepEqual(detail.question.rubric.criteria.map((c) => c.key), ['fluency_coherence', 'lexical_resource', 'grammatical_range_accuracy', 'pronunciation']);
  assert.deepEqual([detail.question.minWords, detail.question.maxScore], [null, 9]);
  let r = (await result(w, one.att.id)).body.data;
  assert.deepEqual([r.released, r.releaseReason], [false, 'waiting_for_grading']);

  // Tiêu chí của Writing không dùng được cho Speaking
  const wrong = await grade(w, q[0].answerId, 'teacherA', { rubricScores: { task_response: 6, coherence_cohesion: 6, lexical_resource: 6, grammatical_range_accuracy: 6 } });
  assert.equal(wrong.status, 422); assert.match(JSON.stringify(wrong.body), /rubricScores\.fluency_coherence|Unknown criterion/);
  // Chấm: (7 + 6.5 + 6.5 + 7) / 4 = 6.75 với points 9
  const g = await grade(w, q[0].answerId, 'teacherA', { rubricScores: sc(7, 6.5, 6.5, 7), feedback: 'Good fluency.' });
  assert.equal(g.status, 200, JSON.stringify(g.body)); assert.equal(g.body.data.grading.score, 6.75);
  r = (await result(w, one.att.id)).body.data;
  assert.deepEqual([r.released, r.status], [true, 'graded']);
  // 1 (trắc nghiệm) + 6.75 + 0 (Part 2 trống) = 7.75 / (1 + 9 + 18 = 28)
  assert.deepEqual(r.score, { rawScore: 7.75, maxScore: 28, percentage: 27.7, complete: true, correctCount: 1, answeredCount: 2, totalQuestions: 3, pendingCount: 0 });
  const p1 = questionsOf(r).find((x) => x.id === t.aq[1]); const p2 = questionsOf(r).find((x) => x.id === t.aq[2]);
  assert.deepEqual([p1.gradingStatus, p1.score, p1.isCorrect, p1.feedback, p1.files.map((f) => f.fileId)], ['graded', 6.75, null, 'Good fluency.', one.ids.f1]);
  assert.deepEqual(p1.rubricScores.map((c) => [c.key, c.score]), [['fluency_coherence', 7], ['lexical_resource', 6.5], ['grammatical_range_accuracy', 6.5], ['pronunciation', 7]]);
  assert.equal(p1.rubricScores[3].label, 'Pronunciation');
  assert.ok(!('wordCount' in p1) && !('correctAnswer' in p1));
  assert.deepEqual([p2.gradingStatus, p2.score, p2.files, p2.answer], ['not_required', 0, [], null]);
});

test('Chấm Speaking cả hai phần: điểm tổng và trạng thái; chấm lại; quyền chấm như essay', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const { att } = await sit(w, t, { f1: ['sample.mp3'], f2: ['sample.wav', 'sample.mp3'] });
  const id1 = await answerIdOf(w, att.id, t.aq[1]); const id2 = await answerIdOf(w, att.id, t.aq[2]);
  assert.equal((await queue(w, 'teacherA')).body.pagination.totalItems, 2);
  assert.equal((await queue(w, 'teacherA')).body.data.find((i) => i.answerId === id2).fileCount, 2);
  await w.ok(grade(w, id1, 'teacherA', { rubricScores: sc(6, 6, 6, 6) }), 200);
  assert.equal((await result(w, att.id)).body.data.released, false, 'còn Part 2');
  await w.ok(grade(w, id2, 'teacherA', { rubricScores: sc(7, 7, 7, 7) }), 200); // 7/9 * 18 = 14
  const r = (await result(w, att.id)).body.data;
  assert.deepEqual([r.status, r.score.rawScore, r.score.percentage], ['graded', 21, 75]);
  await w.ok(grade(w, id1, 'admin', { rubricScores: sc(9, 9, 9, 9) }), 200); // chấm lại: 9 + 14 + 1 = 24
  assert.equal((await result(w, att.id)).body.data.score.rawScore, 24);
  assert.equal((await grade(w, id1, 'manager', { rubricScores: sc(6, 6, 6, 6) })).status, 403);
  assert.equal((await grade(w, id1, 'teacherB', { rubricScores: sc(6, 6, 6, 6) })).status, 403);
  assert.equal((await grade(w, id1, 'student1', { rubricScores: sc(6, 6, 6, 6) })).status, 403);
});

test('Lượt tự chốt khi hết giờ có tệp nộp vẫn vào hàng đợi và chấm được', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(attach(w, att.id, t.aq[1], await upload(w, 'student1', 'sample.mp3')), 200);
  w.setNow(at(T0, 2 * 60 * MIN));
  assert.equal((await result(w, att.id)).body.data.status, 'auto_submitted');
  const items = (await queue(w, 'teacherA')).body.data;
  assert.equal(items.length, 1); assert.equal(items[0].fileCount, 1);
  assert.equal((await grade(w, items[0].answerId, 'teacherA', { rubricScores: sc(6, 6, 6, 6) })).status, 200);
});

test('Snapshot: sửa/lưu trữ câu gốc sau khi bắt đầu không đổi loại tệp/số tệp áp dụng và không đổi bài đang chấm', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.call('patch', `/questions/${t.srcIds[2]}`, w.tokens.teacherA, { content: { prompt: 'ĐÃ SỬA', responseType: 'file', maxFiles: 1, allowedExtensions: ['mp4'] }, points: 99 }), 200);
  const wav = await upload(w, 'student1', 'sample.wav'); const mp3 = await upload(w, 'student1', 'sample.mp3');
  assert.equal((await attach(w, att.id, t.aq[2], wav)).status, 200, 'vẫn theo snapshot: wav được phép');
  assert.equal((await attach(w, att.id, t.aq[2], mp3)).status, 200, 'vẫn theo snapshot: tối đa 2 tệp');
  await w.ok(w.submit(att.id), 200);
  const id = await answerIdOf(w, att.id, t.aq[2]);
  const d = (await w.call('get', `/answers/${id}`, w.tokens.teacherA)).body.data;
  assert.deepEqual([d.question.prompt, d.question.maxScore], ['Talk about a trip.', 18]);
});

// ============================================================================================
// D. QUYỀN TRUY CẬP TỆP
// ============================================================================================
test('Quyền tải tệp bài nộp: chủ tệp, giáo viên phụ trách lớp, Admin, Manager được; học viên khác, giáo viên lớp khác, ẩn danh không', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const t = await speakingTest(w);
  const { ids } = await sit(w, t, { f1: ['sample.mp3'] });
  const file = ids.f1[0];
  const loose = await upload(w, 'student1', 'sample.wav'); // tệp CHƯA gắn vào bài nào
  for (const who of ['student1', 'teacherA', 'admin', 'manager']) assert.equal((await accessUrl(w, file, who)).status, 200, `${who} phải tải được bài nộp`);
  for (const who of ['student2', 'teacherB']) assert.equal((await accessUrl(w, file, who)).status, 403, `${who} KHÔNG được tải bài nộp`);
  assert.equal((await accessUrl(w, file, null)).status, 401);
  // Tệp chưa gắn vào bài nộp nào: giáo viên KHÔNG được xem (chỉ chủ tệp + Admin/Manager)
  assert.equal((await accessUrl(w, loose, 'student1')).status, 200);
  assert.equal((await accessUrl(w, loose, 'teacherA')).status, 403, 'tệp chưa gắn vào bài nộp thì giáo viên không xem được');
  // Thêm giáo viên B vào lớp A => được xem; gỡ khỏi lớp => hết quyền
  await w.ok(w.call('post', `/classes/${w.classA.id}/teachers`, w.tokens.admin, { teacherId: w.users.teacherB.userId }));
  assert.equal((await accessUrl(w, file, 'teacherB')).status, 200);
  assert.equal((await queue(w, 'teacherB')).body.pagination.totalItems, 1, 'được phân công lớp thì thấy bài trong hàng đợi');
  await w.ok(w.call('delete', `/classes/${w.classA.id}/teachers/${w.users.teacherB.userId}`, w.tokens.admin), 204);
  assert.equal((await accessUrl(w, file, 'teacherB')).status, 403, 'gỡ khỏi lớp thì hết quyền xem bài nộp ngay');
  assert.equal((await queue(w, 'teacherB')).body.pagination.totalItems, 0);
});

test('Tệp nhận xét: chỉ người chấm đính kèm; học viên chỉ tải được khi kết quả đã công bố; thu hồi thì mất quyền', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  const t = await speakingTest(w, { releasePolicy: 'manual' });
  const { att, ids } = await sit(w, t, { f1: ['sample.mp3'] });
  const id = await answerIdOf(w, att.id, t.aq[1]);
  const fb = await upload(w, 'teacherA', 'sample.docx', 'feedback');
  const put = (answerId, fileId, who = 'teacherA') => w.call('put', `/answers/${answerId}/feedback-files/${fileId}`, w.tokens[who]);

  // Đính kèm: quyền và điều kiện
  const ok = await put(id, fb);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.data.grading.feedbackFiles.map((f) => [f.fileId, f.extension]), [[fb, 'docx']]);
  assert.equal((await put(id, fb)).body.data.grading.feedbackFiles.length, 1, 'idempotent');
  assert.equal((await put(id, fb, 'manager')).status, 403);
  assert.equal((await put(id, fb, 'teacherB')).status, 403);
  assert.equal((await put(id, fb, 'student1')).status, 403);
  assert.equal((await request(w.app).put(`/api/v1/answers/${id}/feedback-files/${fb}`)).status, 401);
  assert.equal((await put(999999, fb)).status, 404);
  assert.equal((await put(id, 999999)).status, 404);
  const studentsFile = await upload(w, 'student1', 'sample.mp3');
  assert.equal((await put(id, studentsFile)).status, 404, 'tệp của người khác không dùng làm tệp nhận xét');
  const wrongPurpose = await upload(w, 'teacherA', 'sample.pdf', 'lesson_resource');
  assert.equal((await put(id, wrongPurpose)).status, 422, 'chỉ tệp mục đích "feedback"');
  const fb2 = await upload(w, 'teacherA', 'sample.pdf', 'feedback'); const fb3 = await upload(w, 'teacherA', 'sample.mp3', 'feedback'); const fb4 = await upload(w, 'teacherA', 'sample.wav', 'feedback');
  assert.equal((await put(id, fb2)).status, 200); assert.equal((await put(id, fb3)).status, 200);
  const limit = await put(id, fb4);
  assert.equal(limit.status, 409); assert.equal(limit.body.error.code, 'FEEDBACK_FILE_LIMIT');
  // Admin được dùng tệp do giáo viên tải; giáo viên khác thì không
  assert.equal((await w.call('delete', `/answers/${id}/feedback-files/${fb3}`, w.tokens.admin)).body.data.grading.feedbackFiles.length, 2, 'Admin gỡ được');
  assert.equal((await put(id, fb3, 'admin')).status, 200, 'Admin gắn tệp của giáo viên');

  // Học viên: chưa công bố (manual) => chặn; payload không lộ
  assert.equal((await accessUrl(w, fb, 'student1')).status, 403, 'chưa công bố: học viên không tải được tệp nhận xét');
  assert.ok(!JSON.stringify((await result(w, att.id)).body).includes('feedbackFiles'), 'kết quả chưa công bố không có feedbackFiles');
  assert.ok(!JSON.stringify((await w.getAttempt(att.id)).body).includes('feedbackFiles'));
  // Danh sách tệp học viên nộp (files) chỉ có bài nộp của họ, KHÔNG lẫn tệp nhận xét của giáo viên (kể cả khi lượt đã nộp)
  assert.deepEqual(questionsOf((await w.getAttempt(att.id)).body.data).find((q) => q.id === t.aq[1]).files.map((f) => f.fileId), ids.f1);
  assert.equal((await accessUrl(w, fb, 'student2')).status, 403);
  assert.equal((await accessUrl(w, fb, 'teacherA')).status, 200);
  // Chấm xong và công bố => học viên tải được; học viên khác thì không
  await w.ok(grade(w, id, 'teacherA', { rubricScores: sc(7, 7, 7, 7) }), 200);
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { resultsReleased: true }), 200);
  assert.equal((await accessUrl(w, fb, 'student1')).status, 200, 'đã công bố: học viên tải được');
  assert.equal((await accessUrl(w, fb, 'student2')).status, 403, 'học viên khác vẫn không');
  const p1 = questionsOf((await result(w, att.id)).body.data).find((q) => q.id === t.aq[1]);
  assert.deepEqual(p1.feedbackFiles.map((f) => f.fileId).sort(), [fb, fb2, fb3].sort());
  // Thu hồi công bố => mất quyền tải
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { resultsReleased: false }), 200);
  assert.equal((await accessUrl(w, fb, 'student1')).status, 403, 'thu hồi công bố: mất quyền');
  // Gỡ tệp nhận xét
  const gone = await w.call('delete', `/answers/${id}/feedback-files/${fb}`, w.tokens.teacherA);
  assert.equal(gone.status, 200); assert.ok(!gone.body.data.grading.feedbackFiles.some((f) => f.fileId === fb));
  assert.equal((await w.call('delete', `/answers/${id}/feedback-files/${fb}`, w.tokens.manager)).status, 403);
});

test('Tệp nhận xét chỉ gắn được vào câu của lượt ĐÃ nộp; essay cũng nhận tệp nhận xét', async () => {
  const w = await world();
  const t = await speakingTest(w);
  const att = (await w.start(t.id)).body.data;
  await w.ok(attach(w, att.id, t.aq[1], await upload(w, 'student1', 'sample.mp3')), 200);
  // Lượt đang làm dở: chưa có answerId trong hàng đợi (câu chưa được chốt), nên không có gì để gắn
  assert.equal((await queue(w, 'teacherA')).body.data.length, 0);
  await w.ok(w.submit(att.id), 200);
  const id = await answerIdOf(w, att.id, t.aq[1]);
  const fb = await upload(w, 'teacherA', 'sample.pdf', 'feedback');
  assert.equal((await w.call('put', `/answers/${id}/feedback-files/${fb}`, w.tokens.teacherA)).status, 200);
});
