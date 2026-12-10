'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorld } = require('./helpers/world');
const { closeAllPools } = require('./helpers/testApp');

test.after(closeAllPools);

// Câu hỏi mẫu (đã publish). points khác nhau để kiểm tra tổng điểm.
const mc = (o = {}) => ({
  skillCode: 'reading', type: 'multiple_choice', difficulty: 'medium', status: 'published', points: 2,
  content: { prompt: 'Main idea?', responseType: 'single_choice', options: [{ value: 'A', text: 'First' }, { value: 'B', text: 'Second' }] },
  answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, ...o,
});
const fb = (o = {}) => ({
  skillCode: 'listening', type: 'fill_blank', difficulty: 'easy', status: 'published', points: 1,
  content: { prompt: 'Closes at ______ p.m.', responseType: 'text', maxWords: 1 },
  answerKey: { answer: 'nine', acceptedAnswers: ['nine'], maxWords: 1, gradingMethod: 'normalized_exact' }, ...o,
});
const mkQ = async (w, token, body) => (await w.ok(w.call('post', '/questions', token, body))).id;
const base = (w, o = {}) => ({ classId: w.classA.id, title: 'Mock', type: 'mock_test', ...o });

test('Danh sách đề trả sẵn sectionCount/questionCount/totalPoints (nháp và đã publish, cả góc nhìn học viên)', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const q1 = await mkQ(w, t, mc()); const q2 = await mkQ(w, t, mc()); const q3 = await mkQ(w, t, fb());
  const a = await w.ok(w.call('post', '/assessments', t, { ...base(w), sections: [
    { skillCode: 'reading', title: 'R', questionIds: [q1, q2] }, { skillCode: 'listening', title: 'L', questionIds: [q3] }] }), 201);
  const empty = await w.ok(w.call('post', '/assessments', t, base(w, { title: 'Trống' })), 201);

  const list = await w.call('get', '/assessments', t);
  const row = list.body.data.find((x) => x.id === a.id);
  assert.deepEqual([row.sectionCount, row.questionCount, row.totalPoints], [2, 3, 5], JSON.stringify(row));
  const e = list.body.data.find((x) => x.id === empty.id);
  assert.deepEqual([e.sectionCount, e.questionCount, e.totalPoints], [0, 0, 0], 'đề chưa có cấu trúc vẫn có đủ field');
  assert.equal('sections' in row, false, 'danh sách không kèm cây phần/câu');

  // Nháp lấy điểm HIỆN TẠI của câu gốc; sau publish điểm bị đóng băng.
  await w.ok(w.call('patch', `/questions/${q1}`, t, { points: 5 }), 200);
  const live = (await w.call('get', '/assessments', t)).body.data.find((x) => x.id === a.id);
  assert.equal(live.totalPoints, 8, 'nháp: theo điểm hiện tại của câu');
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, t), 200);
  await w.ok(w.call('patch', `/questions/${q1}`, t, { points: 1 }), 200);
  const frozen = (await w.call('get', '/assessments', t)).body.data.find((x) => x.id === a.id);
  assert.deepEqual([frozen.questionCount, frozen.totalPoints], [3, 8], 'đã publish: điểm đóng băng');
  const detail = await w.ok(w.call('get', `/assessments/${a.id}`, t), 200);
  assert.equal(detail.totalPoints, frozen.totalPoints, 'danh sách và chi tiết khớp nhau');

  const asStudent = (await w.call('get', '/assessments', w.tokens.student1)).body.data.find((x) => x.id === a.id);
  assert.deepEqual([asStudent.sectionCount, asStudent.questionCount, asStudent.totalPoints], [2, 3, 8]);
  assert.equal('answerKey' in asStudent || 'sections' in asStudent, false, 'học viên không nhận nội dung câu hỏi');
});

test('Tạo đề trọn gói: một request có cả phần và câu; câu lỗi thì KHÔNG tạo đề nào', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const q1 = await mkQ(w, t, mc()); const q2 = await mkQ(w, t, fb());
  const draftOfB = await mkQ(w, w.tokens.teacherB, mc({ status: 'draft' }));
  const total = async () => (await w.call('get', '/assessments?status=draft', w.tokens.admin)).body.pagination.totalItems;
  const before = await total();

  const ok = await w.call('post', '/assessments', t, { ...base(w), sections: [
    { skillCode: 'reading', title: 'Reading', instructions: 'Read.', timeLimitMinutes: 20, questionIds: [q1] },
    { skillCode: 'listening', title: 'Listening', questionIds: [q2] }] });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const d = ok.body.data;
  assert.deepEqual(d.sections.map((s) => [s.skill, s.position, s.questions.map((q) => q.questionId)]), [['reading', 1, [q1]], ['listening', 2, [q2]]]);
  assert.equal(d.sections[0].timeLimitMinutes, 20);
  assert.equal(await total(), before + 1);

  const bad = [
    { name: 'sai kỹ năng', sections: [{ skillCode: 'writing', title: 'W', questionIds: [q1] }] },
    { name: 'trùng câu giữa hai phần', sections: [{ skillCode: 'reading', title: 'R', questionIds: [q1] }, { skillCode: 'reading', title: 'R2', questionIds: [q1] }] },
    { name: 'câu nháp của người khác', sections: [{ skillCode: 'reading', title: 'R', questionIds: [draftOfB] }] },
    { name: 'câu không tồn tại', sections: [{ skillCode: 'reading', title: 'R', questionIds: [999999] }] },
  ];
  for (const c of bad) {
    const r = await w.call('post', '/assessments', t, { ...base(w), sections: c.sections });
    assert.equal(r.status, 422, `${c.name}: ${JSON.stringify(r.body)}`);
  }
  assert.equal(await total(), before + 1, 'các lần lỗi không để lại đề dở');

  // Thiếu quyền / dữ liệu sai hình dạng vẫn bị chặn như cũ.
  assert.equal((await w.call('post', '/assessments', w.tokens.teacherB, { ...base(w), sections: [] })).status, 403);
  assert.equal((await w.call('post', '/assessments', t, { ...base(w), sections: [{ skillCode: 'reading', title: 'R', questionIds: [q1], extra: 1 }] })).status, 422);
  assert.equal((await w.call('post', '/assessments', t, { ...base(w), sections: [{ skillCode: 'reading', title: '', questionIds: [] }] })).status, 422);
  const noSections = await w.call('post', '/assessments', t, base(w, { sections: [] }));
  assert.equal(noSections.status, 201);
  assert.equal(noSections.body.data.sections.length, 0, 'sections rỗng = đề trống như trước');
});

test('PUT /structure: thay cả cây của đề nháp; lỗi thì cây cũ còn nguyên; đã publish thì 409; đúng quyền', async () => {
  const w = await buildWorld();
  const t = w.tokens.teacherA;
  const q1 = await mkQ(w, t, mc()); const q2 = await mkQ(w, t, mc()); const q3 = await mkQ(w, t, fb());
  const a = await w.ok(w.call('post', '/assessments', t, { ...base(w), sections: [{ skillCode: 'reading', title: 'R', questionIds: [q1, q2] }] }), 201);
  const url = `/assessments/${a.id}/structure`;

  const next = await w.call('put', url, t, { sections: [
    { skillCode: 'listening', title: 'L', questionIds: [q3] }, { skillCode: 'reading', title: 'R', questionIds: [q2, q1] }] });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.deepEqual(next.body.data.sections.map((s) => [s.skill, s.questions.map((q) => q.questionId)]), [['listening', [q3]], ['reading', [q2, q1]]]);
  assert.deepEqual(next.body.data.sections.map((s) => s.position), [1, 2]);
  assert.equal(next.body.data.questionCount, 3);

  // Lỗi (câu sai kỹ năng) => 422 và cây hiện tại không đổi.
  const bad = await w.call('put', url, t, { sections: [{ skillCode: 'writing', title: 'W', questionIds: [q1] }] });
  assert.equal(bad.status, 422);
  const still = await w.ok(w.call('get', `/assessments/${a.id}`, t), 200);
  assert.equal(still.questionCount, 3, 'cây cũ còn nguyên sau khi thay thất bại');

  assert.equal((await w.call('put', url, w.tokens.teacherB, { sections: [] })).status, 403, 'giáo viên lớp khác');
  assert.equal((await w.call('put', url, w.tokens.student1, { sections: [] })).status, 403);
  assert.equal((await w.call('put', url, w.tokens.manager, { sections: [] })).status, 403);
  assert.equal((await w.call('put', url, t, {})).status, 422, 'thiếu sections');

  const cleared = await w.call('put', url, t, { sections: [] });
  assert.equal(cleared.status, 200);
  assert.deepEqual([cleared.body.data.sections.length, cleared.body.data.questionCount], [0, 0]);

  await w.ok(w.call('put', url, t, { sections: [{ skillCode: 'reading', title: 'R', questionIds: [q1] }] }), 200);
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, t), 200);
  const locked = await w.call('put', url, t, { sections: [] });
  assert.equal(locked.status, 409, 'đề đã publish không đổi cấu trúc');
  assert.equal(locked.body.error.code, 'ASSESSMENT_NOT_DRAFT');
});
