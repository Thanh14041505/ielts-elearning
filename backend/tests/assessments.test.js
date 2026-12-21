'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorld } = require('./helpers/world');
const { closeAllPools } = require('./helpers/testApp');
const { seededRandom } = require('../src/services/assessmentService');
const { planDemoImport } = require('../src/modules/questionBank/demoImport');

test.after(closeAllPools);

const DEMO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo-data', 'question_bank_demo.json'), 'utf8'));

// ---- Câu hỏi mẫu ----
const mc = (o = {}) => ({
  skillCode: 'reading', type: 'multiple_choice', difficulty: 'medium', status: 'published',
  content: { prompt: 'What is the main idea?', responseType: 'single_choice', options: [{ value: 'A', text: 'First' }, { value: 'B', text: 'Second' }] },
  answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, explanation: 'Because B.', ...o,
});
const fb = (o = {}) => ({
  skillCode: 'listening', type: 'fill_blank', difficulty: 'easy', status: 'published',
  content: { prompt: 'The library closes at ______ p.m.', responseType: 'text', maxWords: 1 },
  answerKey: { answer: 'nine', acceptedAnswers: ['nine'], maxWords: 1, gradingMethod: 'normalized_exact' }, ...o,
});
const mkQ = async (w, token, body) => (await w.ok(w.call('post', '/questions', token, body))).id;

// ---- Đề mẫu ----
const mkAssessment = (w, token, o = {}) => w.ok(w.call('post', '/assessments', token, { classId: w.classA.id, title: 'Mock test 1', type: 'mock_test', ...o }));
const mkSection = async (w, token, aid, skill = 'reading', title = 'Reading') => (await w.ok(w.call('post', `/assessments/${aid}/sections`, token, { skillCode: skill, title }))).sections.at(-1).id;
const addQs = (w, token, aid, sid, ids) => w.call('post', `/assessments/${aid}/sections/${sid}/questions`, token, { questionIds: ids });

// Dựng một đề nháp hoàn chỉnh (1 section Reading, 2 câu) và trả các id
async function draftWithQuestions(w, token = w.tokens.teacherA, over = {}) {
  const a = await mkAssessment(w, token, over);
  const sid = await mkSection(w, token, a.id);
  const q1 = await mkQ(w, token, mc()); const q2 = await mkQ(w, token, mc({ content: { ...mc().content, prompt: 'Second question?' } }));
  assert.equal((await addQs(w, token, a.id, sid, [q1, q2])).status, 201);
  return { a, sid, q1, q2 };
}

// ============================================================================================
// A. TẠO ĐỀ & PHÂN QUYỀN
// ============================================================================================
test('Tạo đề: giáo viên chỉ cho lớp MÌNH dạy; học viên/Manager không tạo được; lớp không tồn tại/đã lưu trữ bị từ chối', async () => {
  const w = await buildWorld();
  const body = { classId: w.classA.id, title: 'Reading practice', type: 'practice' };
  const ok = await w.call('post', '/assessments', w.tokens.teacherA, body);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.data.status, ok.body.data.className, ok.body.data.maxAttempts, ok.body.data.releasePolicy, ok.body.data.questionCount], ['draft', 'Lớp A', 1, 'after_grading', 0]);
  assert.equal((await w.call('post', '/assessments', w.tokens.teacherA, { ...body, classId: w.classB.id })).status, 403, 'giáo viên A tạo đề cho lớp B');
  assert.equal((await w.call('post', '/assessments', w.tokens.teacherB, body)).status, 403, 'giáo viên B tạo đề cho lớp A');
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { ...body, classId: w.classB.id })).status, 201, 'Admin tạo cho lớp bất kỳ');
  assert.equal((await w.call('post', '/assessments', w.tokens.student1, body)).status, 403);
  assert.equal((await w.call('post', '/assessments', w.tokens.manager, body)).status, 403);
  assert.equal((await w.call('post', '/assessments', null, body)).status, 401);
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { ...body, classId: 99999 })).status, 422);
  await w.ok(w.call('patch', `/classes/${w.classB.id}`, w.tokens.admin, { status: 'archived' }), 200);
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { ...body, classId: w.classB.id })).status, 409, 'lớp đã lưu trữ');
});

test('Đề luyện tập công khai: chỉ Admin tạo; loại phải là practice; không kèm classId', async () => {
  const w = await buildWorld();
  const pub = { isPublicPractice: true, title: 'Public practice', type: 'practice' };
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, pub)).status, 201);
  assert.equal((await w.call('post', '/assessments', w.tokens.teacherA, pub)).status, 403);
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { ...pub, type: 'mock_test' })).status, 422);
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { ...pub, classId: w.classA.id })).status, 422, 'công khai thì không có lớp');
  assert.equal((await w.call('post', '/assessments', w.tokens.admin, { title: 'x', type: 'practice' })).status, 422, 'không công khai thì bắt buộc có lớp');
});

test('Validate đầu vào của đề: khoảng thời gian, số lượt, thời lượng, định dạng thời điểm, field lạ; múi giờ được quy về UTC', async () => {
  const w = await buildWorld();
  const base = { classId: w.classA.id, title: 'T', type: 'practice' };
  const post = (b) => w.call('post', '/assessments', w.tokens.teacherA, { ...base, ...b });
  for (const [label, b] of [
    ['closesAt trước opensAt', { opensAt: '2031-01-02T00:00:00Z', closesAt: '2031-01-01T00:00:00Z' }],
    ['closesAt bằng opensAt', { opensAt: '2031-01-01T00:00:00Z', closesAt: '2031-01-01T00:00:00Z' }],
    ['maxAttempts 0', { maxAttempts: 0 }], ['maxAttempts 21', { maxAttempts: 21 }],
    ['timeLimit 0', { timeLimitMinutes: 0 }], ['timeLimit 601', { timeLimitMinutes: 601 }],
    ['thời điểm không phải ISO', { opensAt: 'tomorrow' }], ['thời điểm không có múi giờ', { opensAt: '2031-01-01T00:00:00' }],
    ['type lạ', { type: 'exam' }], ['releasePolicy lạ', { releasePolicy: 'never' }], ['title rỗng', { title: '  ' }], ['field lạ', { createdBy: 1 }],
  ]) assert.equal((await post(b)).status, 422, label);
  const ok = await post({ opensAt: '2031-07-01T09:00:00+07:00', closesAt: '2031-07-01T11:00:00+07:00' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.opensAt, '2031-07-01T02:00:00.000Z', 'quy về UTC');
});

// ============================================================================================
// B. SECTION & CHỌN CÂU THỦ CÔNG
// ============================================================================================
test('Chọn câu thủ công: đúng kỹ năng, không trùng, câu nháp của người khác không dùng được; vị trí tự tăng; xóa được', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA; const B = w.tokens.teacherB;
  const a = await mkAssessment(w, A);
  const reading = await mkSection(w, A, a.id, 'reading', 'Reading 1');
  const listening = await mkSection(w, A, a.id, 'listening', 'Listening 1');
  const r1 = await mkQ(w, A, mc()); const r2 = await mkQ(w, A, mc()); const l1 = await mkQ(w, A, fb());
  const draftB = await mkQ(w, B, mc({ status: 'draft' })); const archived = await mkQ(w, A, mc({ status: 'archived' }));

  const first = await addQs(w, A, a.id, reading, [r1, r2]);
  assert.equal(first.status, 201);
  assert.deepEqual(first.body.data.sections[0].questions.map((q) => q.position), [1, 2]);
  assert.equal((await addQs(w, A, a.id, reading, [l1])).status, 422, 'câu listening vào section reading');
  assert.equal((await addQs(w, A, a.id, listening, [r1])).status, 422, 'câu reading vào section listening');
  const hidden = await addQs(w, A, a.id, reading, [draftB]);
  assert.equal(hidden.status, 422, 'nháp của giáo viên khác');
  const missing = await addQs(w, A, a.id, reading, [999999]);
  assert.equal(missing.body.error.details[0].message.replace(/\d+/g, 'N'), hidden.body.error.details[0].message.replace(/\d+/g, 'N'), 'không lộ sự tồn tại của câu nháp (cùng thông báo với câu không tồn tại)');
  assert.equal((await addQs(w, A, a.id, reading, [archived])).status, 422, 'câu đã lưu trữ');
  assert.equal((await addQs(w, A, a.id, reading, [r1])).body.error.code, 'QUESTION_ALREADY_ADDED');
  assert.equal((await addQs(w, A, a.id, listening, [l1, l1])).status, 422, 'trùng trong cùng request');
  assert.equal((await addQs(w, A, a.id, reading, [])).status, 422);
  assert.equal((await addQs(w, A, a.id, 99999, [l1])).status, 404, 'section không tồn tại');
  assert.equal((await addQs(w, B, a.id, listening, [l1])).status, 403, 'giáo viên lớp khác');
  // Câu nháp CỦA MÌNH thì thêm được vào đề nháp (publish mới yêu cầu đã publish)
  const mineDraft = await mkQ(w, A, mc({ status: 'draft' }));
  assert.equal((await addQs(w, A, a.id, reading, [mineDraft])).status, 201);

  const view = (await w.call('get', `/assessments/${a.id}`, A)).body.data;
  assert.equal(view.questionCount, 3); assert.equal(view.totalPoints, 3);
  const item = view.sections[0].questions.find((q) => q.questionId === r2);
  const removed = await w.call('delete', `/assessments/${a.id}/questions/${item.id}`, A);
  assert.equal(removed.status, 200); assert.equal(removed.body.data.questionCount, 2);
  assert.equal((await w.call('delete', `/assessments/${a.id}/questions/${item.id}`, A)).status, 404);
  // Section: sửa, xóa kéo theo các câu của nó
  assert.equal((await w.call('patch', `/assessments/${a.id}/sections/${reading}`, A, { title: 'Reading (đổi tên)', timeLimitMinutes: 60 })).status, 200);
  const del = await w.call('delete', `/assessments/${a.id}/sections/${reading}`, A);
  assert.equal(del.status, 204);
  assert.equal((await w.call('get', `/assessments/${a.id}`, A)).body.data.questionCount, 0);
  assert.equal((await w.call('delete', `/assessments/${a.id}/sections/${reading}`, A)).status, 404);
});

test('Đề nháp: giáo viên lớp xem được (có đáp án, trạng thái câu); giáo viên lớp khác 403; học viên 404; Manager xem được', async () => {
  const w = await buildWorld();
  const { a, q1 } = await draftWithQuestions(w);
  const view = (await w.call('get', `/assessments/${a.id}`, w.tokens.teacherA)).body.data;
  const item = view.sections[0].questions[0];
  assert.deepEqual([item.questionId, item.type, item.answerKey.answer, item.questionStatus], [q1, 'multiple_choice', 'B', 'published']);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.teacherB)).status, 403);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).status, 404, 'học viên không biết đề nháp tồn tại');
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.manager)).status, 200);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.admin)).status, 200);
  assert.equal((await w.call('get', '/assessments', w.tokens.student1)).body.data.length, 0);
  assert.equal((await w.call('get', '/assessments', w.tokens.teacherB)).body.data.length, 0, 'danh sách của giáo viên B không có đề của lớp A');
  assert.equal((await w.call('get', '/assessments', w.tokens.teacherA)).body.data.length, 1);
  assert.equal((await w.call('get', '/assessments/abc', w.tokens.admin)).status, 422);
  assert.equal((await w.call('get', '/assessments/99999', w.tokens.admin)).status, 404);
});

// ============================================================================================
// C. TẠO ĐỀ TỰ ĐỘNG THEO TIÊU CHÍ
// ============================================================================================
test('seededRandom: cùng seed cho cùng dãy, khác seed cho dãy khác', () => {
  const seq = (s) => { const r = seededRandom(s); return [r(), r(), r(), r()]; };
  assert.deepEqual(seq(7), seq(7));
  assert.notDeepEqual(seq(7), seq(8));
});

test('Tạo đề tự động theo câu: chỉ câu đã publish đúng tiêu chí, tái lập được bằng seed, ghi lại tiêu chí, không chọn câu đã có', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const easy = []; const hard = [];
  for (let i = 0; i < 4; i += 1) easy.push(await mkQ(w, A, mc({ difficulty: 'easy', content: { ...mc().content, prompt: `Easy ${i}?` } })));
  for (let i = 0; i < 3; i += 1) hard.push(await mkQ(w, A, mc({ difficulty: 'hard', content: { ...mc().content, prompt: `Hard ${i}?` } })));
  const draftEasy = await mkQ(w, A, mc({ difficulty: 'easy', status: 'draft' }));
  const otherDraft = await mkQ(w, w.tokens.teacherB, mc({ difficulty: 'easy', status: 'draft' }));

  const a1 = await mkAssessment(w, A); const s1 = await mkSection(w, A, a1.id);
  const g1 = await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: s1, count: 3, difficulty: 'easy', seed: 42 });
  assert.equal(g1.status, 201, JSON.stringify(g1.body));
  const ids1 = g1.body.data.generated.questionIds;
  assert.equal(ids1.length, 3); assert.equal(g1.body.data.generated.seed, 42);
  assert.ok(ids1.every((id) => easy.includes(id)), 'chỉ chọn câu easy đã publish');
  assert.ok(!ids1.includes(draftEasy) && !ids1.includes(otherDraft), 'không chọn câu nháp (của mình hay của người khác)');
  assert.equal(g1.body.data.assessment.questionCount, 3);

  // Tái lập: cùng seed + cùng tập ứng viên => cùng kết quả (ở đề khác)
  const a2 = await mkAssessment(w, A); const s2 = await mkSection(w, A, a2.id);
  const g2 = await w.call('post', `/assessments/${a2.id}/generate`, A, { sectionId: s2, count: 3, difficulty: 'easy', seed: 42 });
  assert.deepEqual(g2.body.data.generated.questionIds, ids1, 'cùng seed => cùng kết quả');

  // Lần tạo thứ hai trong cùng đề không chọn lại câu đã có; tiêu chí được cộng dồn
  const g3 = await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: s1, count: 1, difficulty: 'easy' });
  assert.equal(g3.status, 201);
  assert.ok(!ids1.includes(g3.body.data.generated.questionIds[0]));
  const crit = g3.body.data.assessment.selectionCriteria;
  assert.equal(crit.length, 2);
  assert.deepEqual([crit[0].by, crit[0].count, crit[0].difficulty, crit[0].seed, crit[0].addedQuestionIds], ['question', 3, 'easy', 42, ids1]);
  assert.equal(typeof crit[1].seed, 'number', 'server sinh seed nếu client không gửi, để vẫn tái lập được');

  // Hết ứng viên: chỉ còn 0 câu easy chưa dùng => 422 nêu rõ số còn lại
  const none = await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: s1, count: 1, difficulty: 'easy' });
  assert.equal(none.status, 422); assert.match(none.body.error.details[0].message, /Only 0 matching/);
  const tooMany = await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: s1, count: 10, difficulty: 'hard' });
  assert.match(tooMany.body.error.details[0].message, /Only 3 matching/);
  assert.equal((await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: s1, count: 0 })).status, 422);
  assert.equal((await w.call('post', `/assessments/${a1.id}/generate`, A, { sectionId: 99999, count: 1 })).status, 422);
  assert.equal((await w.call('post', `/assessments/${a1.id}/generate`, w.tokens.teacherB, { sectionId: s1, count: 1, difficulty: 'hard' })).status, 403);
  assert.equal((await w.call('post', `/assessments/${a1.id}/generate`, w.tokens.student1, { sectionId: s1, count: 1 })).status, 403);
  assert.ok(hard.length === 3);
});

test('Tạo đề tự động theo NHÓM: chọn trọn nhóm (đoạn đọc), giữ thứ tự trong nhóm; theo đúng kỹ năng của section', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const mkGroup = async (title, n) => {
    const g = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title, passageText: `Passage of ${title}`, status: 'published' }));
    const ids = [];
    for (let i = 0; i < n; i += 1) ids.push(await mkQ(w, A, mc({ groupId: g.id, content: { ...mc().content, prompt: `${title} Q${i + 1}?` } })));
    return { id: g.id, ids };
  };
  const g1 = await mkGroup('Passage 1', 3); const g2 = await mkGroup('Passage 2', 2);
  await mkQ(w, A, mc()); // câu lẻ, không thuộc nhóm
  await mkQ(w, A, fb()); // câu listening
  const a = await mkAssessment(w, A); const reading = await mkSection(w, A, a.id); const listening = await mkSection(w, A, a.id, 'listening', 'Listening');

  const res = await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: reading, by: 'group', count: 1, seed: 5 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const got = res.body.data.generated.questionIds;
  assert.ok(JSON.stringify(got) === JSON.stringify(g1.ids) || JSON.stringify(got) === JSON.stringify(g2.ids), 'đúng toàn bộ một nhóm, theo thứ tự');
  const items = res.body.data.assessment.sections[0].questions;
  assert.equal(new Set(items.map((i) => i.group.id)).size, 1, 'các câu cùng một nhóm');
  assert.ok(items[0].group.passageText.startsWith('Passage of'));
  // Nhóm còn lại
  const res2 = await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: reading, by: 'group', count: 1 });
  assert.equal(res2.status, 201);
  assert.equal((await w.call('get', `/assessments/${a.id}`, A)).body.data.questionCount, 5);
  assert.equal((await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: reading, by: 'group', count: 1 })).status, 422, 'hết nhóm');
  assert.equal((await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: reading, by: 'group', count: 1, difficulty: 'easy' })).status, 422, 'by=group không nhận difficulty');
  assert.equal((await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: reading, by: 'group', count: 1, type: 'fill_blank' })).status, 422);
  // Section listening chỉ lấy câu listening
  const lis = await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: listening, count: 1 });
  assert.equal(lis.status, 201);
  assert.equal(lis.body.data.assessment.sections[1].questions[0].type, 'fill_blank');
});

// ============================================================================================
// D. PUBLISH & SNAPSHOT
// ============================================================================================
test('Publish: kiểm tra đủ điều kiện (section, câu hỏi, câu nháp, closesAt quá khứ), chỉ người có quyền, không publish hai lần', async () => {
  let current = new Date('2030-06-01T00:00:00Z');
  const w = await buildWorld({ clock: () => new Date(current) });
  const A = w.tokens.teacherA;
  const a = await mkAssessment(w, A);
  const pub = (token = A, id = a.id) => w.call('post', `/assessments/${id}/publish`, token);

  const empty = await pub();
  assert.equal(empty.status, 422); assert.match(JSON.stringify(empty.body.error.details), /at least one section/);
  const sid = await mkSection(w, A, a.id);
  assert.match(JSON.stringify((await pub()).body.error.details), /has no questions/);
  const draftQ = await mkQ(w, A, mc({ status: 'draft' }));
  await addQs(w, A, a.id, sid, [draftQ]);
  const withDraft = await pub();
  assert.equal(withDraft.status, 422); assert.match(JSON.stringify(withDraft.body.error.details), new RegExp(`Question ${draftQ}: the question is still a draft`));
  // Xuất bản câu hỏi nháp rồi publish được
  await w.ok(w.call('patch', `/questions/${draftQ}`, A, { status: 'published' }), 200);

  assert.equal((await pub(w.tokens.teacherB)).status, 403);
  assert.equal((await pub(w.tokens.student1)).status, 403);
  assert.equal((await pub(w.tokens.manager)).status, 403);
  assert.equal((await pub(null)).status, 401);
  assert.equal((await pub(A, 99999)).status, 404);

  // closesAt trong quá khứ (theo đồng hồ server) bị chặn
  await w.ok(w.call('patch', `/assessments/${a.id}`, A, { closesAt: '2030-05-31T00:00:00Z' }), 200);
  assert.match(JSON.stringify((await pub()).body.error.details), /closesAt is in the past/);
  await w.ok(w.call('patch', `/assessments/${a.id}`, A, { closesAt: '2030-07-01T00:00:00Z' }), 200);

  const done = await pub();
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.data.status, 'published'); assert.equal(done.body.data.publishedAt, '2030-06-01T00:00:00.000Z');
  const again = await pub();
  assert.equal(again.status, 409); assert.equal(again.body.error.code, 'ASSESSMENT_NOT_DRAFT');
});

test('SNAPSHOT: sửa/lưu trữ câu hỏi gốc và nhóm SAU khi publish KHÔNG làm đổi đề; trước khi publish thì đề phản ánh bản sửa', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const grp = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'Passage gốc', passageText: 'Văn bản đoạn đọc gốc', instructions: 'Hướng dẫn gốc', status: 'published' }));
  const q1 = await mkQ(w, A, mc({ groupId: grp.id, points: 1, explanation: 'Giải thích gốc' }));
  const q2 = await mkQ(w, A, mc({ groupId: grp.id, content: { ...mc().content, prompt: 'Second?' } }));
  const a = await mkAssessment(w, A); const sid = await mkSection(w, A, a.id);
  await addQs(w, A, a.id, sid, [q1, q2]);

  // (Điều khiển) Đề NHÁP phản ánh ngay bản sửa của câu hỏi sống
  await w.ok(w.call('patch', `/questions/${q1}`, A, { points: 3 }), 200);
  assert.equal((await w.call('get', `/assessments/${a.id}`, A)).body.data.totalPoints, 4, 'đề nháp: điểm lấy từ câu hỏi sống');

  const published = (await w.call('post', `/assessments/${a.id}/publish`, A)).body.data;
  assert.equal(published.totalPoints, 4, 'snapshot lấy điểm tại thời điểm publish');
  const before = (await w.call('get', `/assessments/${a.id}`, w.tokens.admin)).body.data;
  assert.equal(before.sections[0].questions[0].group.passageText, 'Văn bản đoạn đọc gốc');

  // ---- Phá hoại câu hỏi gốc và nhóm gốc ----
  await w.ok(w.call('patch', `/questions/${q1}`, A, {
    content: { prompt: 'ĐÃ SỬA đề bài', responseType: 'single_choice', options: [{ value: 'X', text: 'x' }, { value: 'Y', text: 'y' }] },
    answerKey: { answer: 'X', acceptedAnswers: ['X'], gradingMethod: 'normalized_exact' }, explanation: 'ĐÃ SỬA giải thích', points: 9,
  }), 200);
  await w.ok(w.call('patch', `/questions/${q2}`, A, { status: 'archived' }), 200);
  await w.ok(w.call('patch', `/question-groups/${grp.id}`, A, { title: 'ĐÃ SỬA tiêu đề', passageText: 'ĐÃ SỬA đoạn đọc', instructions: 'ĐÃ SỬA hướng dẫn' }), 200);
  assert.equal((await w.call('get', `/questions/${q1}`, A)).body.data.answerKey.answer, 'X', 'câu gốc thật sự đã bị sửa');

  // Đề đã publish KHÔNG đổi, cả với Admin, Manager và giáo viên
  for (const who of ['admin', 'manager', 'teacherA']) {
    const after = (await w.call('get', `/assessments/${a.id}`, w.tokens[who])).body.data;
    assert.deepEqual(after.sections, before.sections, `${who} thấy đề vẫn nguyên như lúc publish`);
    assert.equal(after.totalPoints, 4);
  }
  const first = (await w.call('get', `/assessments/${a.id}`, A)).body.data.sections[0].questions[0];
  assert.equal(first.content.prompt, 'What is the main idea?'); assert.equal(first.answerKey.answer, 'B'); assert.equal(first.explanation, 'Giải thích gốc');
  assert.equal(first.group.title, 'Passage gốc'); assert.equal(first.group.instructions, 'Hướng dẫn gốc');
  assert.equal((await w.call('get', `/assessments/${a.id}`, A)).body.data.questionCount, 2, 'câu đã bị lưu trữ vẫn nằm trong đề đã publish');
});

test('Sau khi publish: cấu trúc bị khóa (409); chỉ sửa được trường an toàn; số lượt chỉ tăng; lưu trữ rồi thì không sửa', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const { a, sid, q1 } = await draftWithQuestions(w, A, { timeLimitMinutes: 60, maxAttempts: 2 });
  assert.equal((await w.call('post', `/assessments/${a.id}/publish`, A)).status, 200);
  const locked = (res) => { assert.equal(res.status, 409); assert.equal(res.body.error.code, 'ASSESSMENT_NOT_DRAFT'); };
  locked(await w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Thêm' }));
  locked(await addQs(w, A, a.id, sid, [await mkQ(w, A, mc())]));
  locked(await w.call('delete', `/assessments/${a.id}/sections/${sid}`, A));
  locked(await w.call('patch', `/assessments/${a.id}/sections/${sid}`, A, { title: 'đổi' }));
  const item = (await w.call('get', `/assessments/${a.id}`, A)).body.data.sections[0].questions[0];
  locked(await w.call('delete', `/assessments/${a.id}/questions/${item.id}`, A));
  locked(await w.call('post', `/assessments/${a.id}/generate`, A, { sectionId: sid, count: 1 }));

  for (const body of [{ timeLimitMinutes: 90 }, { type: 'practice' }, { randomizeQuestions: true }, { shuffleOptions: true }, { maxAttempts: 1 }]) {
    const r = await w.call('patch', `/assessments/${a.id}`, A, body);
    assert.equal(r.status, 409, JSON.stringify(body)); assert.equal(r.body.error.code, 'ASSESSMENT_PUBLISHED');
  }
  const okPatch = await w.call('patch', `/assessments/${a.id}`, A, { title: 'Mock test (đã đổi tên)', closesAt: '2035-01-01T00:00:00Z', maxAttempts: 3, resultsReleased: true, releasePolicy: 'manual', instructions: 'Hướng dẫn mới' });
  assert.equal(okPatch.status, 200, JSON.stringify(okPatch.body));
  assert.deepEqual([okPatch.body.data.title, okPatch.body.data.maxAttempts, okPatch.body.data.resultsReleased, okPatch.body.data.releasePolicy], ['Mock test (đã đổi tên)', 3, true, 'manual']);
  assert.equal(okPatch.body.data.timeLimitMinutes, 60, 'thời lượng không đổi');
  const badWindow = await w.call('patch', `/assessments/${a.id}`, A, { opensAt: '2036-01-01T00:00:00Z' });
  assert.equal(badWindow.status, 422, 'opensAt sau closesAt đã lưu');
  assert.match(JSON.stringify(badWindow.body.error.details), /closesAt must be after opensAt/, 'thông báo rõ ràng từ service (không phải lỗi ràng buộc DB)');
  assert.ok(q1);

  const archived = await w.call('patch', `/assessments/${a.id}`, A, { status: 'archived' });
  assert.equal(archived.status, 200); assert.equal(archived.body.data.status, 'archived');
  const after = await w.call('patch', `/assessments/${a.id}`, A, { title: 'x' });
  assert.equal(after.status, 409); assert.equal(after.body.error.code, 'ASSESSMENT_ARCHIVED');
  assert.equal((await w.call('patch', `/assessments/${a.id}`, A, { status: 'published' })).status, 422, 'published chỉ qua /publish');
  assert.equal((await w.call('patch', `/assessments/${a.id}`, A, {})).status, 422);
});

test('Nhân bản: tạo đề NHÁP mới có cùng section/câu hỏi, xóa mốc thời gian, sửa được và publish được; người ngoài lớp bị chặn', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const { a, q1, q2 } = await draftWithQuestions(w, A, { timeLimitMinutes: 45, maxAttempts: 2, opensAt: '2031-01-01T00:00:00Z', closesAt: '2031-02-01T00:00:00Z', releasePolicy: 'after_submit' });
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  assert.equal((await w.call('post', `/assessments/${a.id}/duplicate`, w.tokens.teacherB)).status, 403);
  assert.equal((await w.call('post', `/assessments/${a.id}/duplicate`, w.tokens.student1)).status, 403);

  const copy = await w.call('post', `/assessments/${a.id}/duplicate`, A);
  assert.equal(copy.status, 201, JSON.stringify(copy.body));
  const c = copy.body.data;
  assert.notEqual(c.id, a.id);
  assert.deepEqual([c.status, c.title, c.opensAt, c.closesAt, c.timeLimitMinutes, c.maxAttempts, c.releasePolicy, c.classId], ['draft', 'Mock test 1 (copy)', null, null, 45, 2, 'after_submit', w.classA.id]);
  assert.deepEqual(c.sections[0].questions.map((q) => q.questionId), [q1, q2]);
  assert.equal(c.publishedAt, null);
  assert.equal((await w.call('post', `/assessments/${c.id}/sections`, A, { skillCode: 'listening', title: 'Thêm vào bản sao' })).status, 201, 'bản sao chỉnh sửa được');
  const orig = (await w.call('get', `/assessments/${a.id}`, A)).body.data;
  assert.equal(orig.sections.length, 1, 'đề gốc không bị ảnh hưởng'); assert.equal(orig.status, 'published');
  assert.equal((await w.call('delete', `/assessments/${c.id}/sections/${c.sections[0].id}`, A)).status, 204);
});

// ============================================================================================
// E. HỌC VIÊN: CHỈ THẤY THÔNG TIN ĐỀ, KHÔNG CÂU HỎI/ĐÁP ÁN
// ============================================================================================
const FORBIDDEN_KEYS = ['answerKey', 'acceptedAnswers', 'explanation', 'content', 'passageText', 'options', 'prompt', 'questionId', 'selectionCriteria', 'questions', 'group'];
const keysDeep = (o, acc = new Set()) => {
  if (Array.isArray(o)) o.forEach((x) => keysDeep(x, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc.add(k); keysDeep(v, acc); }
  return acc;
};

test('Học viên: chỉ thấy đề đã publish của lớp mình, với thông tin đề (không có câu hỏi/đáp án/đoạn đọc); không thấy lớp khác', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const grp = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'Passage bí mật', passageText: 'SECRET-PASSAGE-TEXT', status: 'published' }));
  const q = await mkQ(w, A, mc({ groupId: grp.id, content: { ...mc().content, prompt: 'SECRET-PROMPT?' }, explanation: 'SECRET-EXPLANATION' }));
  const a = await mkAssessment(w, A, { timeLimitMinutes: 30 }); const sid = await mkSection(w, A, a.id);
  await addQs(w, A, a.id, sid, [q]);
  const draftOther = await mkAssessment(w, A, { title: 'Đề nháp khác' });

  assert.equal((await w.call('get', '/assessments', w.tokens.student1)).body.data.length, 0, 'đề nháp không hiện');
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);

  const list = await w.call('get', '/assessments', w.tokens.student1);
  assert.deepEqual(list.body.data.map((x) => x.id), [a.id]);
  const detail = (await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).body.data;
  assert.deepEqual([detail.title, detail.timeLimitMinutes, detail.questionCount, detail.totalPoints, detail.availability], ['Mock test 1', 30, 1, 1, 'open']);
  assert.deepEqual(detail.sections.map((s) => [s.skill, s.questionCount]), [['reading', 1]]);
  const text = JSON.stringify([list.body, detail]);
  for (const secret of ['SECRET-PASSAGE-TEXT', 'SECRET-PROMPT', 'SECRET-EXPLANATION']) assert.ok(!text.includes(secret), `lộ "${secret}"`);
  const keys = new Set([...keysDeep(list.body), ...keysDeep(detail)]);
  for (const bad of FORBIDDEN_KEYS) assert.ok(!keys.has(bad), `học viên thấy field "${bad}"`);

  assert.equal((await w.call('get', `/assessments/${draftOther.id}`, w.tokens.student1)).status, 404);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.student2)).status, 403, 'học viên chưa ghi danh lớp này');
  assert.equal((await w.call('get', '/assessments', w.tokens.student2)).body.data.length, 0);
  // Rút khỏi lớp thì mất quyền xem; lưu trữ đề thì biến mất
  const enr = (await w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.admin)).body.data[0];
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${enr.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).status, 403);
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student1.userId }));
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).status, 200);
  await w.ok(w.call('patch', `/assessments/${a.id}`, A, { status: 'archived' }), 200);
  assert.equal((await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).status, 404);
  assert.equal((await w.call('get', '/assessments', w.tokens.student1)).body.data.length, 0);
});

test('availability do SERVER tính: not_open_yet -> open -> closed theo đồng hồ server', async () => {
  let current = new Date('2030-06-01T00:00:00Z');
  const w = await buildWorld({ clock: () => new Date(current) });
  const A = w.tokens.teacherA;
  const { a } = await draftWithQuestions(w, A, { opensAt: '2030-06-10T00:00:00Z', closesAt: '2030-06-20T00:00:00Z' });
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const state = async () => (await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).body.data.availability;
  assert.equal(await state(), 'not_open_yet');
  current = new Date('2030-06-10T00:00:00Z'); assert.equal(await state(), 'open', 'đúng thời điểm mở');
  current = new Date('2030-06-19T23:59:59Z'); assert.equal(await state(), 'open');
  current = new Date('2030-06-20T00:00:00Z'); assert.equal(await state(), 'closed', 'đúng thời điểm đóng');
  const list = await w.call('get', '/assessments', w.tokens.student1);
  assert.equal(list.body.data[0].availability, 'closed');
});

test('Đề luyện tập công khai: mọi học viên thấy khi đã publish; giáo viên xem được nhưng không sửa; nháp thì chỉ Admin', async () => {
  const w = await buildWorld();
  const pub = await w.ok(w.call('post', '/assessments', w.tokens.admin, { isPublicPractice: true, title: 'Public', type: 'practice' }));
  const sid = await mkSection(w, w.tokens.admin, pub.id);
  await addQs(w, w.tokens.admin, pub.id, sid, [await mkQ(w, w.tokens.teacherA, mc())]);
  assert.equal((await w.call('get', `/assessments/${pub.id}`, w.tokens.teacherA)).status, 403, 'giáo viên chưa xem được đề công khai còn nháp');
  assert.equal((await w.call('post', `/assessments/${pub.id}/publish`, w.tokens.teacherA)).status, 403);
  await w.ok(w.call('post', `/assessments/${pub.id}/publish`, w.tokens.admin), 200);
  assert.equal((await w.call('get', `/assessments/${pub.id}`, w.tokens.student2)).status, 200, 'học viên chưa ghi danh lớp nào vẫn thấy');
  assert.equal((await w.call('get', '/assessments', w.tokens.student2)).body.data.length, 1);
  assert.equal((await w.call('get', `/assessments/${pub.id}`, w.tokens.teacherB)).status, 200);
  assert.equal((await w.call('patch', `/assessments/${pub.id}`, w.tokens.teacherB, { title: 'hack' })).status, 403);
  assert.equal((await w.call('post', `/assessments/${pub.id}/duplicate`, w.tokens.teacherB)).status, 403);
});

// ============================================================================================
// F. DANH SÁCH, AUDIT, DỮ LIỆU DEMO
// ============================================================================================
test('Danh sách đề: lọc theo lớp/trạng thái/loại/tên, phân trang; ẩn đề lưu trữ mặc định; Manager thấy tất cả', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  await mkAssessment(w, A, { title: 'Reading practice', type: 'practice' });
  await mkAssessment(w, A, { title: 'Full mock', type: 'mock_test' });
  const old = await mkAssessment(w, A, { title: 'Old', type: 'assignment' });
  await w.ok(w.call('patch', `/assessments/${old.id}`, A, { status: 'archived' }), 200);
  await w.ok(w.call('post', '/assessments', w.tokens.teacherB, { classId: w.classB.id, title: 'Class B test', type: 'practice' }));
  const get = async (qs, token = A) => (await w.call('get', `/assessments${qs}`, token)).body;
  assert.equal((await get('')).pagination.totalItems, 2, 'ẩn đề lưu trữ; chỉ lớp mình dạy');
  assert.equal((await get('?type=mock_test')).pagination.totalItems, 1);
  assert.equal((await get('?q=READING')).pagination.totalItems, 1);
  assert.equal((await get('?status=archived')).pagination.totalItems, 1);
  assert.equal((await get('?status=draft&pageSize=1&page=2')).data.length, 1);
  assert.equal((await get('', w.tokens.manager)).pagination.totalItems, 3);
  assert.equal((await get(`?classId=${w.classB.id}`, w.tokens.admin)).pagination.totalItems, 1);
  for (const bad of ['?pageSize=101', '?status=deleted', '?type=exam', '?classId=abc']) assert.equal((await w.call('get', `/assessments${bad}`, A)).status, 422, bad);
});

test('Audit ghi thao tác đề thi và KHÔNG chứa nội dung câu hỏi/đáp án', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA;
  const q = await mkQ(w, A, mc({ content: { ...mc().content, prompt: 'AUDIT-SECRET-PROMPT' }, explanation: 'AUDIT-SECRET-EXPL' }));
  const a = await mkAssessment(w, A); const sid = await mkSection(w, A, a.id);
  await addQs(w, A, a.id, sid, [q]);
  await w.call('post', `/assessments/${a.id}/publish`, A);
  await w.call('post', `/assessments/${a.id}/duplicate`, A);
  const audits = await w.audits();
  const actions = audits.map((x) => x.action);
  for (const act of ['assessment.create', 'assessment.add_section', 'assessment.add_questions', 'assessment.publish', 'assessment.duplicate']) assert.ok(actions.includes(act), act);
  const text = JSON.stringify(audits);
  for (const secret of ['AUDIT-SECRET-PROMPT', 'AUDIT-SECRET-EXPL', 'acceptedAnswers', 'answerKey']) assert.ok(!text.includes(secret), `audit lộ "${secret}"`);
});

test('Dữ liệu demo: dựng đề full test (Reading theo nhóm + Listening) từ 20 câu demo, publish và học viên chỉ thấy thông tin đề', async () => {
  const w = await buildWorld();
  const T = w.tokens.teacherA;
  const plan = planDemoImport(JSON.parse(JSON.stringify(DEMO)));
  assert.deepEqual(plan.errors, []);
  for (const set of plan.sets) {
    const g = await w.ok(w.call('post', '/question-groups', T, { skillCode: set.skill, title: set.group.title, passageText: set.group.passageText ?? undefined, status: 'published' }));
    for (const q of set.questions) {
      await w.ok(w.call('post', '/questions', T, { skillCode: set.skill, type: q.type, difficulty: q.difficulty, groupId: g.id, groupPosition: q.groupPosition, content: q.content, answerKey: q.answerKey, status: 'published' }));
    }
  }
  const a = await mkAssessment(w, T, { title: 'Full mock (demo)', timeLimitMinutes: 90 });
  const reading = await mkSection(w, T, a.id, 'reading', 'Reading'); const listening = await mkSection(w, T, a.id, 'listening', 'Listening');
  assert.equal((await w.call('post', `/assessments/${a.id}/generate`, T, { sectionId: reading, by: 'group', count: 1 })).status, 201);
  assert.equal((await w.call('post', `/assessments/${a.id}/generate`, T, { sectionId: listening, by: 'group', count: 1 })).status, 201);
  const pub = await w.call('post', `/assessments/${a.id}/publish`, T);
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.deepEqual([pub.body.data.questionCount, pub.body.data.totalPoints], [20, 20]);
  const student = (await w.call('get', `/assessments/${a.id}`, w.tokens.student1)).body.data;
  assert.deepEqual(student.sections.map((s) => [s.skill, s.questionCount]), [['reading', 10], ['listening', 10]]);
  assert.ok(!keysDeep(student).has('answerKey'));
});

test('Phiếu dự thi: chỉ Admin, mock test công bố, phân trang hồ sơ active đúng lớp', async () => {
  const w = await buildWorld();
  const admin = w.tokens.admin;
  const studentId = w.users.student1.userId;
  const profile = { dateOfBirth: '2000-02-29', placeOfBirth: 'Thừa Thiên Huế' };
  await w.ok(w.call('patch', `/users/${studentId}`, admin, { ...profile, fullName: 'Nguyễn Văn An' }), 200);
  await w.ok(w.call('post', `/classes/${w.classB.id}/enrollments`, admin, { studentId: w.users.student2.userId }));
  const another = await w.ok(w.call('post', '/users', admin, {
    email: 'other-ticket@example.invalid', roleCode: 'student', fullName: 'Trần Bình', password: 'Temporary-demo-password',
  }));
  assert.deepEqual([another.dateOfBirth, another.placeOfBirth], [null, null]);
  const added = await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, admin, { studentId: another.id }));

  const { a } = await draftWithQuestions(w);
  const url = `/assessments/${a.id}/exam-tickets`;
  assert.equal((await w.call('get', url, admin)).status, 404);
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, w.tokens.teacherA), 200);
  for (const actor of ['teacherA', 'teacherB', 'manager', 'student1']) {
    assert.equal((await w.call('get', url, w.tokens[actor])).status, 403);
  }
  const tickets = await w.call('get', `${url}?pageSize=1`, admin);
  assert.equal(tickets.status, 200);
  assert.match(tickets.headers['cache-control'], /no-store/);
  assert.equal(tickets.body.pagination.totalItems, 2);
  assert.deepEqual(tickets.body.data.students, [{
    id: studentId, fullName: 'Nguyễn Văn An', ...profile,
    username: `hv-${studentId}`, reference: `IELTS-${a.id}-${studentId}`,
  }]);
  const next = await w.ok(w.call('get', `${url}?pageSize=1&page=2`, admin), 200);
  assert.equal(next.students[0].id, another.id);
  assert.equal((await w.call('get', `${url}?studentId=${w.users.student2.userId}`, admin)).status, 422);
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${added.id}`, admin, { status: 'withdrawn' }), 200);
  assert.deepEqual((await w.ok(w.call('get', url, admin), 200)).students.map((u) => u.id), [studentId]);
  const roster = await w.ok(w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.teacherA), 200);
  assert.ok(!JSON.stringify(roster).includes('placeOfBirth'));

  const publicTest = await draftWithQuestions(w, admin, { classId: undefined, isPublicPractice: true, type: 'practice' });
  await w.ok(w.call('post', `/assessments/${publicTest.a.id}/publish`, admin), 200);
  assert.equal((await w.call('get', `/assessments/${publicTest.a.id}/exam-tickets`, admin)).status, 404);
  await w.ok(w.call('patch', `/assessments/${a.id}`, admin, { status: 'archived' }), 200);
  assert.equal((await w.call('get', url, admin)).status, 404);
});

test('Hồ sơ ngày/nơi sinh: Admin tạo Student, kiểm tra ngày lịch thật và xóa từng trường', async () => {
  const w = await buildWorld();
  const admin = w.tokens.admin;
  const body = { email: 'profile-test@example.invalid', password: 'Temporary-demo-password', fullName: 'Võ Hương', roleCode: 'student' };
  for (const dateOfBirth of ['2021-02-29', '21/12/2000', '3000-01-01']) {
    assert.equal((await w.call('post', '/users', admin, { ...body, dateOfBirth })).status, 422);
  }
  assert.equal((await w.call('post', '/users', admin, { ...body, placeOfBirth: 'x'.repeat(201) })).status, 422);
  assert.equal((await w.call('post', '/users', admin, { ...body, roleCode: 'teacher', placeOfBirth: 'Huế' })).status, 403);
  const student = await w.ok(w.call('post', '/users', admin, { ...body, dateOfBirth: '2000-02-29', placeOfBirth: '  Huế  ' }));
  assert.deepEqual([student.dateOfBirth, student.placeOfBirth], ['2000-02-29', 'Huế']);
  const updated = await w.ok(w.call('patch', `/users/${student.id}`, admin, { placeOfBirth: '  ' }), 200);
  assert.deepEqual([updated.dateOfBirth, updated.placeOfBirth], ['2000-02-29', null]);
  const list = await w.ok(w.call('get', `/users?q=${student.username}`, admin), 200);
  assert.deepEqual(list.map((u) => u.id), [student.id]);
});
