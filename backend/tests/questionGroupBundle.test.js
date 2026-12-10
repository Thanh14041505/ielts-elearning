'use strict';
/**
 * POST /question-groups kèm `questions`: tạo một nhóm (đoạn đọc / bài ghép nối) cùng các câu con trong MỘT transaction.
 * Mục tiêu: soạn "một bài matching" trong một lần lưu mà không để lại nhóm rỗng hoặc nhóm thiếu câu khi có lỗi.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorld } = require('./helpers/world');
const { closeAllPools } = require('./helpers/testApp');

test.after(closeAllPools);

const HEADINGS = ['i', 'ii', 'iii', 'iv'].map((v) => ({ value: v, text: `Heading ${v}` }));
const matchingItem = (answer, over = {}) => ({
  type: 'matching', content: { prompt: `Paragraph ${answer}`, responseType: 'single_choice', options: HEADINGS },
  answerKey: { answer, acceptedAnswers: [answer], gradingMethod: 'normalized_exact' }, ...over,
});
const group = (over = {}) => ({ skillCode: 'reading', title: 'Matching headings', passageText: 'Paragraph A ... Paragraph B ...', ...over });
const countGroups = async (w) => (await w.call('get', '/question-groups?status=draft', w.tokens.admin)).body.pagination.totalItems;
const countQuestions = async (w) => (await w.call('get', '/questions?status=draft', w.tokens.admin)).body.pagination.totalItems;

test('Tạo nhóm kèm câu con: vị trí theo thứ tự, kỹ năng/trạng thái theo nhóm, trả về đủ câu; nhóm đọc lại được', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const res = await w.call('post', '/question-groups', t, group({ status: 'published', questions: [matchingItem('ii'), matchingItem('iv', { explanation: 'Because.' }), matchingItem('i', { status: 'draft', points: 2 })] }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const g = res.body.data;
  assert.deepEqual(g.questions.map((q) => [q.groupPosition, q.type, q.skill, q.status, q.points]), [[1, 'matching', 'reading', 'published', 1], [2, 'matching', 'reading', 'published', 1], [3, 'matching', 'reading', 'draft', 2]]);
  assert.equal(g.questions[1].explanation, 'Because.');

  const again = (await w.call('get', `/question-groups/${g.id}`, t)).body.data;
  assert.equal(again.questions.length, 3);
  const qs = (await w.call('get', `/questions?groupId=${g.id}&status=published`, t)).body.data;
  assert.equal(qs.length, 2, 'câu con xuất hiện trong ngân hàng như câu thường');
});

test('Tạo nhóm kèm câu con: một câu sai thì KHÔNG tạo gì, lỗi chỉ đúng câu sai (questions[i].…)', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const [g0, q0] = [await countGroups(w), await countQuestions(w)];

  const badAnswer = await w.call('post', '/question-groups', t, group({ questions: [matchingItem('ii'), matchingItem('ii', { answerKey: { answer: 'zzz', acceptedAnswers: ['zzz'], gradingMethod: 'normalized_exact' } })] }));
  assert.equal(badAnswer.status, 422);
  assert.ok(badAnswer.body.error.details.some((d) => d.field.startsWith('questions[1]')), JSON.stringify(badAnswer.body.error.details));
  assert.ok(badAnswer.body.error.details.every((d) => !d.field.startsWith('questions[0]')), 'câu đúng không bị báo lỗi');

  // essay không hợp với nhóm Reading (kỹ năng lấy theo nhóm).
  const wrongSkill = await w.call('post', '/question-groups', t, group({ questions: [{ type: 'essay', content: { prompt: 'Write.', responseType: 'long_text', minWords: 100 } }] }));
  assert.equal(wrongSkill.status, 422);
  assert.ok(wrongSkill.body.error.details.some((d) => d.field.startsWith('questions[0]')));

  assert.equal(await countGroups(w), g0, 'không để lại nhóm rỗng');
  assert.equal(await countQuestions(w), q0, 'không để lại câu lẻ');
});

test('Tạo nhóm kèm câu con: giới hạn hình dạng và quyền', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const post = (body, token = t) => w.call('post', '/question-groups', token, body);
  assert.equal((await post(group({ questions: [{ ...matchingItem('i'), skillCode: 'reading' }] }))).status, 422, 'câu con không có skillCode riêng');
  assert.equal((await post(group({ questions: [{ ...matchingItem('i'), groupId: 1 }] }))).status, 422, 'câu con không có groupId riêng');
  assert.equal((await post(group({ questions: Array.from({ length: 61 }, () => matchingItem('i')) }))).status, 422, 'tối đa 60 câu');
  assert.equal((await post(group({ questions: [] }))).status, 201, 'mảng rỗng = chỉ tạo nhóm như trước');
  assert.equal((await post(group({ questions: [matchingItem('i')] }), w.tokens.student1)).status, 403);
  assert.equal((await post(group({ questions: [matchingItem('i')] }), w.tokens.manager)).status, 403);
  assert.equal((await post(group({ questions: [matchingItem('i')] }), null)).status, 401);
});
