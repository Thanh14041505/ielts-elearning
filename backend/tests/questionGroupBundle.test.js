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

test('PUT /question-groups/:id/structure: giữ/sửa/thêm/bớt câu con trong một transaction; sai thì không đổi gì; đúng quyền', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const g = (await w.ok(w.call('post', '/question-groups', t, group({ status: 'published', questions: [matchingItem('ii', { points: 3 }), matchingItem('iv'), matchingItem('i')] })), 201));
  const [c1, c2, c3] = g.questions.map((q) => q.id);
  const url = `/question-groups/${g.id}/structure`;
  const FIVE = [...HEADINGS, { value: 'v', text: 'Heading v' }];
  const put = (token, questions) => w.call('put', url, token, { questions });
  const shape = (d) => d.questions.map((q) => [q.id, q.groupPosition, q.points, q.content.options.length]);

  // Đổi thứ tự (c3 lên đầu), sửa c1 (thêm lựa chọn, KHÔNG gửi points => giữ 3 điểm), bỏ c2, thêm câu mới.
  const ok = await put(t, [
    { ...matchingItem('i'), questionId: c3 },
    { questionId: c1, type: 'matching', content: { prompt: 'Paragraph B', responseType: 'single_choice', options: FIVE }, answerKey: { answer: 'v', acceptedAnswers: ['v'], gradingMethod: 'normalized_exact' } },
    { ...matchingItem('iii', { points: 2 }) },
  ]);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const after = ok.body.data;
  assert.equal(after.questions.length, 3);
  assert.deepEqual(after.questions.slice(0, 2).map((q) => [q.id, q.groupPosition, q.points, q.content.options.length]), [[c3, 1, 1, 4], [c1, 2, 3, 5]], 'id giữ nguyên, vị trí theo thứ tự mảng, điểm câu cũ giữ nguyên');
  assert.deepEqual([after.questions[2].groupPosition, after.questions[2].points, after.questions[2].status], [3, 2, 'published'], 'câu mới: trạng thái theo nhóm');
  assert.ok(!after.questions.some((q) => q.id === c2), 'c2 bị bỏ khỏi bộ');
  assert.equal((await w.call('get', `/questions/${c2}`, t)).body.data.status, 'archived', 'câu bị bỏ được lưu trữ, không xóa cứng');
  assert.equal((await w.call('get', `/question-groups/${g.id}`, t)).body.data.questions.length, 3);

  // Sai thì KHÔNG đổi gì: câu của nhóm khác/đã lưu trữ, trùng questionId, đổi type, nội dung sai (đáp án ngoài lựa chọn), mảng rỗng, field lạ.
  const snapshot = shape((await w.call('get', `/question-groups/${g.id}`, t)).body.data);
  const other = (await w.ok(w.call('post', '/question-groups', t, group({ questions: [matchingItem('i')] })), 201)).questions[0].id;
  const bads = [
    [{ ...matchingItem('i'), questionId: other }],
    [{ ...matchingItem('i'), questionId: c2 }],
    [{ ...matchingItem('i'), questionId: c1 }, { ...matchingItem('ii'), questionId: c1 }],
    [{ ...matchingItem('i'), questionId: c1, type: 'multiple_choice' }],
    [matchingItem('i'), matchingItem('zzz')],
    [],
  ];
  for (const [n, bad] of bads.entries()) assert.equal((await put(t, bad)).status, 422, `ca sai #${n}`);
  assert.equal((await w.call('put', url, t, { questions: [matchingItem('i')], thua: 1 })).status, 422);
  const err = await put(t, [matchingItem('i'), matchingItem('zzz')]);
  assert.ok(err.body.error.details.some((d) => String(d.field).startsWith('questions[1]')), 'lỗi chỉ đúng câu sai');
  assert.deepEqual(shape((await w.call('get', `/question-groups/${g.id}`, t)).body.data), snapshot, 'các lần lỗi không làm đổi gì');

  // Quyền: chỉ chủ nhóm hoặc Admin; Manager/học viên không; chưa đăng nhập 401; nhóm lạ 404.
  assert.equal((await put(w.tokens.teacherB, [matchingItem('i')])).status, 403);
  assert.equal((await put(w.tokens.manager, [matchingItem('i')])).status, 403);
  assert.equal((await put(w.tokens.student1, [matchingItem('i')])).status, 403);
  assert.equal((await put(null, [matchingItem('i')])).status, 401);
  assert.equal((await w.call('put', '/question-groups/99999/structure', t, { questions: [matchingItem('i')] })).status, 404);
  assert.equal((await put(w.tokens.admin, [{ ...matchingItem('i'), questionId: c3 }])).status, 200, 'Admin được sửa nhóm của giáo viên');
});

test('PUT /question-groups/:id/structure: đề đã xuất bản dùng câu => 409; câu bị bỏ còn nằm trong đề nháp => 409; giữ nguyên câu thì đề nháp thấy nội dung mới', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const g = await w.ok(w.call('post', '/question-groups', t, group({ status: 'published', questions: [matchingItem('ii'), matchingItem('iv')] })), 201);
  const [c1, c2] = g.questions.map((q) => q.id);
  const put = (questions) => w.call('put', `/question-groups/${g.id}/structure`, t, { questions });
  const asm = await w.ok(w.call('post', '/assessments', t, { classId: w.classA.id, title: 'Có nhóm', type: 'mock_test', sections: [{ skillCode: 'reading', title: 'R', questionIds: [c1, c2] }] }), 201);

  // Đề NHÁP đang dùng c1, c2: bỏ c2 => 409 (gỡ khỏi đề nháp trước); giữ cả hai và sửa => 200.
  const drop = await put([{ ...matchingItem('ii'), questionId: c1 }]);
  assert.deepEqual([drop.status, drop.body.error?.code], [409, 'QUESTION_GROUP_IN_DRAFT_ASSESSMENT'], JSON.stringify(drop.body));
  assert.match(drop.body.error.message, new RegExp(`#${asm.id}`));
  const keep = await put([{ ...matchingItem('i'), questionId: c1 }, { ...matchingItem('iv'), questionId: c2 }]);
  assert.equal(keep.status, 200, JSON.stringify(keep.body));
  const draftView = await w.ok(w.call('get', `/assessments/${asm.id}`, t), 200);
  assert.deepEqual(draftView.sections[0].questions.map((q) => q.questionId), [c1, c2], 'đề nháp vẫn trỏ đúng các câu giữ lại');

  // Gỡ c2 khỏi đề nháp rồi bỏ c2 khỏi bộ: được.
  await w.ok(w.call('delete', `/assessments/${asm.id}/questions/${draftView.sections[0].questions[1].id}`, t), 200);
  assert.equal((await put([{ ...matchingItem('i'), questionId: c1 }])).status, 200);

  // Đề đã XUẤT BẢN dùng c1 => mọi thay đổi cấu trúc bị chặn, bộ câu nguyên vẹn.
  await w.ok(w.call('post', `/assessments/${asm.id}/publish`, t), 200);
  const blocked = await put([{ ...matchingItem('ii'), questionId: c1 }, matchingItem('iii')]);
  assert.deepEqual([blocked.status, blocked.body.error?.code], [409, 'QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT'], JSON.stringify(blocked.body));
  const still = (await w.call('get', `/question-groups/${g.id}`, t)).body.data;
  assert.deepEqual(still.questions.map((q) => q.id), [c1], 'không thêm/đổi gì khi bị chặn');
});

test('PUT /question-groups/:id/structure: bộ câu bị đổi giữa lúc đọc và lúc ghi (danh sách cũ) => repository từ chối "stale", không ghi gì (chạy cả giả lập lẫn DB thật)', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const g = await w.ok(w.call('post', '/question-groups', t, group({ status: 'published', questions: [matchingItem('i'), matchingItem('ii')] })), 201);
  const [c1, c2] = g.questions.map((q) => q.id);
  const skillId = await w.repos.qbRepo.findSkillIdByCode('reading');
  const item = (id, pos, answer) => ({ ...matchingItem(answer), questionId: id, skillId, groupPosition: pos, rubric: null, points: 1, status: 'published', topicId: null });
  // Service "đã thấy" chỉ c1 (c2 được thêm bởi người khác sau đó): expectedIds lệch với DB => phải từ chối thay vì ghi đè/lưu trữ nhầm c2.
  const res = await w.repos.qbRepo.replaceGroupQuestions({ groupId: g.id, expectedIds: [c1], items: [item(c1, 1, 'iv')] });
  assert.deepEqual(res, { blocked: 'stale' });
  const still = (await w.call('get', `/question-groups/${g.id}`, t)).body.data;
  assert.deepEqual(still.questions.map((q) => [q.id, q.groupPosition, q.status]), [[c1, 1, 'published'], [c2, 2, 'published']], 'không đổi và không lưu trữ gì');
});
