'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorld } = require('./helpers/world');
const { request, bearer, closeAllPools } = require('./helpers/testApp');
const { planDemoImport } = require('../src/modules/questionBank/demoImport');

test.after(closeAllPools);

const fx = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const DEMO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo-data', 'question_bank_demo.json'), 'utf8'));

// ---- Câu hỏi mẫu hợp lệ cho từng dạng (đúng định dạng API) ----
const mcBody = (o = {}) => ({
  skillCode: 'reading', type: 'multiple_choice', difficulty: 'medium',
  content: { prompt: 'What is the main idea of the passage?', responseType: 'single_choice', options: [{ value: 'A', text: 'First' }, { value: 'B', text: 'Second' }, { value: 'C', text: 'Third' }] },
  answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, explanation: 'Because B.', ...o,
});
const tfBody = (o = {}) => ({
  skillCode: 'reading', type: 'true_false_not_given', difficulty: 'easy',
  content: { prompt: 'The wetland was drained in 1990.', responseType: 'single_choice', options: ['TRUE', 'FALSE', 'NOT GIVEN'].map((v) => ({ value: v, text: v })) },
  answerKey: { answer: 'NOT GIVEN', acceptedAnswers: ['NOT GIVEN'], gradingMethod: 'normalized_exact' }, ...o,
});
const fbBody = (o = {}) => ({
  skillCode: 'listening', type: 'fill_blank', difficulty: 'hard',
  content: { prompt: 'The library closes at ______ p.m.', responseType: 'text', maxWords: 1, placeholder: 'One word' },
  answerKey: { answer: 'nine', acceptedAnswers: ['nine', '9'], maxWords: 1, gradingMethod: 'normalized_exact' }, ...o,
});

const upload = (w, token, buf, filename, purpose) => request(w.app).post('/api/v1/files').set(bearer(token)).field('purpose', purpose).attach('file', buf, { filename });

// ============================================================================================
// A. KỸ NĂNG & CHỦ ĐỀ, QUYỀN TRUY CẬP
// ============================================================================================
test('Kỹ năng và chủ đề: staff xem được; tạo chủ đề có slug tự sinh (bỏ dấu tiếng Việt); trùng => 409', async () => {
  const w = await buildWorld();
  const skills = (await w.call('get', '/skills', w.tokens.teacherA)).body.data;
  assert.deepEqual(skills.map((s) => s.code), ['listening', 'reading', 'writing', 'speaking']);
  assert.ok((await w.call('get', '/topics', w.tokens.manager)).body.data.some((t) => t.name === 'Education'));

  const created = await w.call('post', '/topics', w.tokens.teacherA, { name: 'Giáo dục & Đào tạo' });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.slug, 'giao-duc-dao-tao');
  assert.equal((await w.call('post', '/topics', w.tokens.admin, { name: 'giáo dục & đào tạo' })).status, 409, 'trùng tên (không phân biệt hoa/thường/dấu) hoặc trùng slug');
  assert.equal((await w.call('post', '/topics', w.tokens.admin, { name: 'Custom', slug: 'Bad Slug!' })).status, 422);
  assert.equal((await w.call('post', '/topics', w.tokens.manager, { name: 'X' })).status, 403);
  assert.equal((await w.call('post', '/topics', w.tokens.student1, { name: 'X' })).status, 403);
});

test('Học viên KHÔNG có đường vào ngân hàng câu hỏi (chứa đáp án); chưa đăng nhập 401; Manager chỉ đọc', async () => {
  const w = await buildWorld();
  const q = (await w.ok(w.call('post', '/questions', w.tokens.teacherA, mcBody({ status: 'published' }))));
  for (const [method, url, body] of [['get', '/skills'], ['get', '/topics'], ['get', '/questions'], ['get', `/questions/${q.id}`], ['get', '/question-groups'],
    ['post', '/questions', mcBody()], ['patch', `/questions/${q.id}`, { points: 2 }], ['post', '/question-groups', { skillCode: 'reading', title: 'x' }]]) {
    assert.equal((await w.call(method, url, w.tokens.student1, body)).status, 403, `student ${method} ${url}`);
    assert.equal((await w.call(method, url, null, body)).status, 401, `anon ${method} ${url}`);
  }
  assert.equal((await w.call('get', `/questions/${q.id}`, w.tokens.manager)).status, 200);
  assert.equal((await w.call('get', `/questions/${q.id}`, w.tokens.manager)).body.data.answerKey.answer, 'B', 'Manager xem được đáp án để giám sát');
  assert.equal((await w.call('post', '/questions', w.tokens.manager, mcBody())).status, 403);
  assert.equal((await w.call('patch', `/questions/${q.id}`, w.tokens.manager, { points: 2 })).status, 403);
  assert.equal((await w.call('post', '/question-groups', w.tokens.manager, { skillCode: 'reading', title: 'x' })).status, 403);
});

// ============================================================================================
// B. TẠO CÂU HỎI & VALIDATE
// ============================================================================================
test('Tạo câu hỏi 3 dạng: 201, mặt nhìn staff có đáp án, mặc định nháp, ghi đúng người tạo', async () => {
  const w = await buildWorld();
  for (const body of [mcBody(), tfBody(), fbBody()]) {
    const res = await w.call('post', '/questions', w.tokens.teacherA, body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const d = res.body.data;
    assert.equal(d.type, body.type); assert.equal(d.skill, body.skillCode);
    assert.equal(d.status, 'draft'); assert.equal(d.createdBy, w.users.teacherA.userId);
    assert.equal(d.answerKey.answer, body.answerKey.answer);
    assert.equal(d.points, 1); assert.equal(d.groupId, null);
    assert.equal(d.content.prompt, body.content.prompt);
  }
});

test('Validate: dạng chưa hỗ trợ, sai kỹ năng, đáp án ngoài lựa chọn, field lạ, điểm, chủ đề... đều 422 kèm chỉ rõ chỗ sai', async () => {
  const w = await buildWorld();
  const post = (body) => w.call('post', '/questions', w.tokens.teacherA, body);
  const fieldsOf = (res) => (res.body.error?.details ?? []).map((d) => `${d.field}: ${d.message}`).join(' | ');
  const cases = [
    ['dạng chấm tự động cho kỹ năng writing', mcBody({ skillCode: 'writing' }), /only valid for listening or reading/],
    ['dạng chấm tự động cho kỹ năng speaking', fbBody({ skillCode: 'speaking' }), /only valid for listening or reading/],
    ['đáp án không thuộc lựa chọn', mcBody({ answerKey: { answer: 'Z', acceptedAnswers: ['Z'], gradingMethod: 'normalized_exact' } }), /answerKey\.answer/],
    ['lựa chọn trùng', mcBody({ content: { ...mcBody().content, options: [{ value: 'A', text: 'x' }, { value: 'a', text: 'y' }] } }), /unique/],
    ['TFNG sai bộ lựa chọn', tfBody({ content: { ...tfBody().content, options: ['TRUE', 'FALSE', 'MAYBE'].map((v) => ({ value: v, text: v })) } }), /Options must be exactly/],
    ['điền từ: đáp án vượt giới hạn từ', fbBody({ answerKey: { answer: 'nine', acceptedAnswers: ['nine', 'nine pm'], maxWords: 1, gradingMethod: 'normalized_exact' } }), /more than 1 word/],
    ['điền từ: maxWords khác nhau', fbBody({ answerKey: { ...fbBody().answerKey, maxWords: 2 } }), /answerKey\.maxWords/],
    ['content có field lạ (nguy cơ lộ đáp án)', mcBody({ content: { ...mcBody().content, correct: 'B' } }), /content/],
    ['thiếu answerKey', (() => { const b = mcBody(); delete b.answerKey; return b; })(), /answerKey/],
    ['field cấp cao lạ', { ...mcBody(), createdBy: 1 }, /./],
    ['kỹ năng không tồn tại', mcBody({ skillCode: 'grammar' }), /./],
    ['điểm = 0', mcBody({ points: 0 }), /./],
    ['điểm > 100', mcBody({ points: 101 }), /./],
    ['độ khó lạ', mcBody({ difficulty: 'extreme' }), /./],
    ['chủ đề không tồn tại', mcBody({ topicId: 99999 }), /Topic does not exist/],
    ['groupPosition mà không có groupId', mcBody({ groupPosition: 3 }), /requires groupId/],
    ['nhóm không tồn tại', mcBody({ groupId: 99999 }), /Group does not exist/],
  ];
  for (const [label, body, re] of cases) {
    const res = await post(body);
    assert.equal(res.status, 422, `${label}: ${res.status} ${JSON.stringify(res.body.error ?? '')}`);
    assert.match(fieldsOf(res) + (res.body.error?.message ?? ''), re, label);
  }
  assert.equal((await w.call('get', '/questions?pageSize=100', w.tokens.admin)).body.pagination.totalItems, 0, 'không câu nào được tạo khi bị từ chối');
});

// ============================================================================================
// C. QUYỀN SỞ HỮU & PHẠM VI NHÌN THẤY
// ============================================================================================
test('Giáo viên: nháp của người khác không thấy (list 403 chi tiết), chỉ sửa được mục của mình; đã publish thì xem được nhưng vẫn không sửa', async () => {
  const w = await buildWorld();
  const draftA = (await w.ok(w.call('post', '/questions', w.tokens.teacherA, mcBody()))).id;
  const pubA = (await w.ok(w.call('post', '/questions', w.tokens.teacherA, tfBody({ status: 'published' })))).id;
  const B = w.tokens.teacherB;

  const listB = (await w.call('get', '/questions', B)).body.data.map((q) => q.id);
  assert.deepEqual(listB, [pubA], 'teacher B chỉ thấy câu đã publish của A');
  assert.equal((await w.call('get', `/questions/${draftA}`, B)).status, 403);
  assert.equal((await w.call('get', `/questions/${pubA}`, B)).status, 200);
  assert.equal((await w.call('get', `/questions/${pubA}`, B)).body.data.answerKey.answer, 'NOT GIVEN', 'ngân hàng chung: giáo viên khác xem được đáp án');
  assert.equal((await w.call('patch', `/questions/${pubA}`, B, { points: 5 })).status, 403, 'không sửa được câu của người khác dù đã publish');
  assert.equal((await w.call('patch', `/questions/${draftA}`, B, { points: 5 })).status, 403);

  const listA = (await w.call('get', '/questions', w.tokens.teacherA)).body.data.map((q) => q.id).sort();
  assert.deepEqual(listA, [draftA, pubA].sort());
  assert.equal((await w.call('patch', `/questions/${draftA}`, w.tokens.teacherA, { points: 2 })).status, 200);
  // Admin sửa được mọi thứ; Manager thấy mọi thứ kể cả nháp
  assert.equal((await w.call('patch', `/questions/${pubA}`, w.tokens.admin, { points: 3 })).body.data.points, 3);
  assert.equal((await w.call('get', '/questions', w.tokens.manager)).body.pagination.totalItems, 2);
  // mine=true
  assert.deepEqual((await w.call('get', '/questions?mine=true', B)).body.data, []);
  assert.equal((await w.call('get', '/questions?mine=true', w.tokens.teacherA)).body.pagination.totalItems, 2);
});

// ============================================================================================
// D. LỌC, TÌM KIẾM, PHÂN TRANG
// ============================================================================================
test('Lọc theo kỹ năng/dạng/độ khó/trạng thái/chủ đề; tìm theo đề bài không phân biệt hoa thường; ký tự % không là wildcard', async () => {
  const w = await buildWorld();
  const T = w.tokens.teacherA;
  const topicId = (await w.ok(w.call('post', '/topics', T, { name: 'Wetlands' }))).id;
  await w.ok(w.call('post', '/questions', T, mcBody({ topicId, status: 'published' })));
  await w.ok(w.call('post', '/questions', T, tfBody({ content: { ...tfBody().content, prompt: 'Wetland birds migrate in WINTER.' } })));
  await w.ok(w.call('post', '/questions', T, fbBody()));
  const get = async (qs) => (await w.call('get', `/questions${qs}`, T)).body;
  assert.equal((await get('')).pagination.totalItems, 3);
  assert.equal((await get('?skillCode=listening')).pagination.totalItems, 1);
  assert.equal((await get('?type=true_false_not_given')).pagination.totalItems, 1);
  assert.equal((await get('?difficulty=easy')).pagination.totalItems, 1);
  assert.equal((await get('?status=published')).pagination.totalItems, 1);
  assert.equal((await get(`?topicId=${topicId}`)).pagination.totalItems, 1);
  assert.equal((await get('?q=winter')).pagination.totalItems, 1, 'tìm không phân biệt hoa/thường');
  assert.equal((await get('?q=WETLAND')).pagination.totalItems, 1);
  assert.equal((await get('?q=%25')).pagination.totalItems, 0, 'dấu % tìm đúng ký tự %, không khớp mọi thứ');
  // Dấu _ chỉ khớp ký tự '_' thật (câu điền từ có "______"); nếu _ là wildcard thì sẽ khớp cả 3 câu.
  assert.equal((await get('?q=_')).pagination.totalItems, 1, 'dấu _ không là wildcard');
  const p2 = await get('?pageSize=2&page=2');
  assert.equal(p2.data.length, 1); assert.equal(p2.pagination.totalPages, 2);
  for (const bad of ['?pageSize=101', '?skillCode=grammar', '?type=bogus', '?status=deleted', '?topicId=abc', '?mine=maybe']) {
    assert.equal((await w.call('get', `/questions${bad}`, T)).status, 422, bad);
  }
});

// ============================================================================================
// E. SỬA CÂU HỎI
// ============================================================================================
test('Sửa câu hỏi: kiểm tra lại trên bản gộp; không đổi được skillCode/type; lưu trữ ẩn khỏi danh sách mặc định', async () => {
  const w = await buildWorld();
  const T = w.tokens.teacherA;
  const id = (await w.ok(w.call('post', '/questions', T, mcBody()))).id;
  const patch = (b) => w.call('patch', `/questions/${id}`, T, b);

  // Đổi lựa chọn làm đáp án hiện tại (B) không còn hợp lệ => 422 (đáp án cũ được kiểm tra với nội dung mới)
  const broken = await patch({ content: { ...mcBody().content, options: [{ value: 'A', text: 'x' }, { value: 'C', text: 'y' }] } });
  assert.equal(broken.status, 422); assert.match(JSON.stringify(broken.body.error.details), /answerKey\.answer/);
  // Đổi cả hai cùng lúc thì hợp lệ
  const both = await patch({ content: { ...mcBody().content, options: [{ value: 'A', text: 'x' }, { value: 'C', text: 'y' }] }, answerKey: { answer: 'C', acceptedAnswers: ['C'], gradingMethod: 'normalized_exact' } });
  assert.equal(both.status, 200); assert.equal(both.body.data.answerKey.answer, 'C'); assert.equal(both.body.data.content.options.length, 2);
  // Chỉ đổi đáp án sang giá trị có trong lựa chọn
  assert.equal((await patch({ answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } })).body.data.answerKey.answer, 'A');
  assert.equal((await patch({ answerKey: { answer: 'Q', acceptedAnswers: ['Q'], gradingMethod: 'normalized_exact' } })).status, 422);

  assert.equal((await patch({ type: 'fill_blank' })).status, 422, 'không đổi dạng câu hỏi');
  assert.equal((await patch({ skillCode: 'listening' })).status, 422, 'không đổi kỹ năng');
  assert.equal((await patch({})).status, 422, 'body rỗng');
  assert.equal((await patch({ points: -1 })).status, 422);
  const meta = (await patch({ difficulty: 'hard', points: 2.5, explanation: null, status: 'published' })).body.data;
  assert.deepEqual([meta.difficulty, meta.points, meta.explanation, meta.status], ['hard', 2.5, null, 'published']);

  assert.equal((await patch({ status: 'archived' })).status, 200);
  assert.equal((await w.call('get', '/questions', T)).body.pagination.totalItems, 0, 'đã lưu trữ thì ẩn khỏi danh sách mặc định');
  assert.equal((await w.call('get', '/questions?status=archived', T)).body.pagination.totalItems, 1, 'nhưng xem lại được khi lọc status=archived');
  assert.equal((await w.call('get', `/questions/${id}`, T)).status, 200, 'xem trực tiếp theo id vẫn được (cần cho lịch sử)');
  assert.equal((await patch({ status: 'draft' })).status, 200, 'khôi phục được');
  assert.equal((await w.call('get', '/questions/99999', T)).status, 404);
  assert.equal((await w.call('get', '/questions/abc', T)).status, 422);
});

// ============================================================================================
// F. NHÓM CÂU HỎI, THỨ TỰ, AUDIO
// ============================================================================================
test('Nhóm câu hỏi: tạo, thêm câu tự đánh số, trùng vị trí 409, chuyển nhóm, rời nhóm', async () => {
  const w = await buildWorld();
  const T = w.tokens.teacherA;
  const g = await w.ok(w.call('post', '/question-groups', T, { skillCode: 'reading', title: 'Passage 1', passageText: 'Long text...', instructions: 'Choose the correct answer.', status: 'published' }));
  assert.equal(g.skill, 'reading'); assert.equal(g.questionCount, 0);
  const g2 = await w.ok(w.call('post', '/question-groups', T, { skillCode: 'reading', title: 'Passage 2' }));

  const q1 = await w.ok(w.call('post', '/questions', T, mcBody({ groupId: g.id })));
  const q2 = await w.ok(w.call('post', '/questions', T, tfBody({ groupId: g.id })));
  const q5 = await w.ok(w.call('post', '/questions', T, mcBody({ groupId: g.id, groupPosition: 5 })));
  assert.deepEqual([q1.groupPosition, q2.groupPosition, q5.groupPosition], [1, 2, 5], 'tự đánh số khi không gửi vị trí');
  const dup = await w.call('post', '/questions', T, tfBody({ groupId: g.id, groupPosition: 2 }));
  assert.equal(dup.status, 409); assert.equal(dup.body.error.code, 'POSITION_TAKEN');

  // Câu đã lưu trữ nhả vị trí: có thể tạo câu mới ở đúng vị trí đó, và lúc đầu thì vị trí 5 đang bị chiếm.
  assert.equal((await w.call('post', '/questions', T, mcBody({ groupId: g.id, groupPosition: 5 }))).status, 409);
  assert.equal((await w.call('patch', `/questions/${q5.id}`, T, { status: 'archived' })).status, 200);
  const reuse = await w.call('post', '/questions', T, mcBody({ groupId: g.id, groupPosition: 5 }));
  assert.equal(reuse.status, 201, 'vị trí của câu đã lưu trữ được tái sử dụng');
  assert.equal((await w.call('patch', `/questions/${reuse.body.data.id}`, T, { status: 'archived' })).status, 200); // trả lại trạng thái cho các kiểm tra phía sau

  const detail = (await w.call('get', `/question-groups/${g.id}`, T)).body.data;
  assert.deepEqual(detail.questions.map((q) => q.groupPosition), [1, 2]);
  assert.equal(detail.questions[0].answerKey.answer, 'B', 'chi tiết nhóm (staff) có đáp án');
  assert.equal(detail.passageText, 'Long text...');
  assert.equal((await w.call('get', '/question-groups', T)).body.data.find((x) => x.id === g.id).questionCount, 2, 'không đếm câu đã lưu trữ');

  // Sửa chính vị trí của mình không bị coi là trùng; đổi sang vị trí đã có thì 409
  assert.equal((await w.call('patch', `/questions/${q2.id}`, T, { groupPosition: 2 })).status, 200);
  assert.equal((await w.call('patch', `/questions/${q2.id}`, T, { groupPosition: 1 })).status, 409);
  assert.equal((await w.call('patch', `/questions/${q2.id}`, T, { groupPosition: 7 })).body.data.groupPosition, 7);
  // Chuyển sang nhóm khác: tự lấy vị trí kế tiếp
  const moved = (await w.call('patch', `/questions/${q1.id}`, T, { groupId: g2.id })).body.data;
  assert.deepEqual([moved.groupId, moved.groupPosition], [g2.id, 1]);
  // Rời khỏi nhóm
  const left = (await w.call('patch', `/questions/${q1.id}`, T, { groupId: null })).body.data;
  assert.deepEqual([left.groupId, left.groupPosition], [null, null]);
  assert.equal((await w.call('patch', `/questions/${q1.id}`, T, { groupPosition: 3 })).status, 422, 'không thuộc nhóm thì không có vị trí');
  assert.equal((await w.call('get', `/questions?groupId=${g.id}`, T)).body.pagination.totalItems, 1, 'q1 đã rời nhóm, q5 và câu tái sử dụng đã lưu trữ');
});

test('Nhóm câu hỏi: khác kỹ năng 422; nhóm lưu trữ 409; không thêm câu vào nhóm của giáo viên khác; nháp của người khác không xem được', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA; const B = w.tokens.teacherB;
  const draft = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'Nháp của A' }));
  const pub = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'Đã publish', status: 'published' }));

  assert.equal((await w.call('post', '/questions', A, fbBody({ groupId: pub.id }))).status, 422, 'câu listening vào nhóm reading');
  assert.equal((await w.call('get', `/question-groups/${draft.id}`, B)).status, 403);
  assert.equal((await w.call('get', `/question-groups/${pub.id}`, B)).status, 200);
  assert.deepEqual((await w.call('get', '/question-groups', B)).body.data.map((g) => g.id), [pub.id]);
  assert.equal((await w.call('post', '/questions', B, mcBody({ groupId: pub.id }))).status, 403, 'B không thêm câu vào nhóm của A');
  assert.equal((await w.call('patch', `/question-groups/${pub.id}`, B, { title: 'hack' })).status, 403);
  assert.equal((await w.call('post', '/questions', w.tokens.admin, mcBody({ groupId: pub.id }))).status, 201, 'Admin thì được');

  // Giáo viên khác chỉ thấy câu đã publish trong nhóm đã publish của A
  const qDraft = await w.ok(w.call('post', '/questions', A, tfBody({ groupId: pub.id })));
  const qPub = await w.ok(w.call('post', '/questions', A, tfBody({ groupId: pub.id, status: 'published' })));
  const seenByB = (await w.call('get', `/question-groups/${pub.id}`, B)).body.data.questions.map((q) => q.id);
  assert.ok(seenByB.includes(qPub.id) && !seenByB.includes(qDraft.id));

  assert.equal((await w.call('patch', `/question-groups/${pub.id}`, A, { status: 'archived' })).status, 200);
  assert.equal((await w.call('post', '/questions', A, mcBody({ groupId: pub.id }))).status, 409, 'nhóm đã lưu trữ');
  assert.equal((await w.call('get', '/question-groups', A)).body.data.some((g) => g.id === pub.id), false);
  assert.equal((await w.call('get', '/question-groups?status=archived', A)).body.data.length, 1);
  assert.equal((await w.call('post', '/question-groups', A, { skillCode: 'reading', title: 'x', topicId: 99999 })).status, 422);
  assert.equal((await w.call('post', '/question-groups', A, { skillCode: 'reading', title: '' })).status, 422);
  assert.equal((await w.call('patch', `/question-groups/${pub.id}`, A, {})).status, 422);
  assert.equal((await w.call('patch', `/question-groups/${pub.id}`, A, { skillCode: 'listening' })).status, 422, 'không đổi kỹ năng nhóm');
});

test('Audio của nhóm Listening: đúng mục đích, của chính mình, chỉ cho Listening; gắn xong tệp chuyển sang class', async () => {
  const w = await buildWorld();
  const A = w.tokens.teacherA; const B = w.tokens.teacherB;
  const mp3 = (await upload(w, A, fx('sample.mp3'), 'nghe.mp3', 'listening_audio')).body.data;
  const pdf = (await upload(w, A, fx('sample.pdf'), 'tai-lieu.pdf', 'lesson_resource')).body.data;
  const otherMp3 = (await upload(w, B, fx('sample.mp3'), 'nghe-b.mp3', 'listening_audio')).body.data;
  const create = (token, body) => w.call('post', '/question-groups', token, body);

  assert.equal((await create(A, { skillCode: 'reading', title: 'R', audioFileId: mp3.id })).status, 422, 'audio chỉ cho Listening');
  assert.equal((await create(A, { skillCode: 'listening', title: 'L', audioFileId: pdf.id })).status, 422, 'sai purpose');
  assert.equal((await create(A, { skillCode: 'listening', title: 'L', audioFileId: 99999 })).status, 422, 'tệp không tồn tại');
  assert.equal((await create(A, { skillCode: 'listening', title: 'L', audioFileId: otherMp3.id })).status, 403, 'tệp của giáo viên khác');
  assert.equal((await w.call('get', `/files/${mp3.id}`, A)).body.data.accessLevel, 'private', 'các lần bị từ chối không làm đổi quyền tệp');

  const ok = await create(A, { skillCode: 'listening', title: 'Bài nghe 1', audioFileId: mp3.id });
  assert.equal(ok.status, 201); assert.equal(ok.body.data.audioFileId, mp3.id);
  assert.equal((await w.call('get', `/files/${mp3.id}`, A)).body.data.accessLevel, 'class');
  // Nhóm đang dùng audio thì không xóa được tệp
  assert.equal((await w.call('delete', `/files/${mp3.id}`, A)).status, 409);
  // Admin gắn tệp của người khác được
  assert.equal((await w.call('patch', `/question-groups/${ok.body.data.id}`, w.tokens.admin, { audioFileId: otherMp3.id })).status, 200);
});

// ============================================================================================
// G. AUDIT & TƯƠNG THÍCH DỮ LIỆU DEMO
// ============================================================================================
test('Audit ghi thao tác tạo/sửa, KHÔNG chứa nội dung câu hỏi hay đáp án', async () => {
  const w = await buildWorld();
  const id = (await w.ok(w.call('post', '/questions', w.tokens.teacherA, mcBody({ content: { ...mcBody().content, prompt: 'SECRET-PROMPT-TEXT' } })))).id;
  await w.call('patch', `/questions/${id}`, w.tokens.teacherA, { status: 'published', explanation: 'SECRET-EXPLANATION' });
  const g = await w.ok(w.call('post', '/question-groups', w.tokens.teacherA, { skillCode: 'reading', title: 'Nhóm', passageText: 'SECRET-PASSAGE' }));
  const audits = await w.audits();
  const actions = audits.map((a) => a.action);
  for (const a of ['question.create', 'question.update', 'question_group.create']) assert.ok(actions.includes(a), a);
  const text = JSON.stringify(audits);
  for (const secret of ['SECRET-PROMPT-TEXT', 'SECRET-EXPLANATION', 'SECRET-PASSAGE', 'acceptedAnswers', 'answerKey']) assert.ok(!text.includes(secret), `audit lộ "${secret}"`);
  assert.ok(g.id);
});

test('Dữ liệu demo (20 câu, 2 nhóm) được API chấp nhận nguyên vẹn qua POST', async () => {
  const w = await buildWorld();
  const plan = planDemoImport(JSON.parse(JSON.stringify(DEMO)));
  assert.deepEqual(plan.errors, []);
  let created = 0;
  for (const set of plan.sets) {
    const g = await w.ok(w.call('post', '/question-groups', w.tokens.admin, { skillCode: set.skill, title: set.group.title, instructions: set.group.instructions ?? undefined, passageText: set.group.passageText ?? undefined, status: 'published' }));
    for (const q of set.questions) {
      const res = await w.call('post', '/questions', w.tokens.admin, {
        skillCode: set.skill, type: q.type, difficulty: q.difficulty, groupId: g.id, groupPosition: q.groupPosition,
        content: q.content, answerKey: q.answerKey, explanation: q.explanation ?? undefined, status: 'published',
      });
      assert.equal(res.status, 201, `${q.externalId}: ${JSON.stringify(res.body.error ?? '')}`);
      created += 1;
    }
    assert.equal((await w.call('get', `/question-groups/${g.id}`, w.tokens.admin)).body.data.questions.length, 10);
  }
  assert.equal(created, 20);
  assert.equal((await w.call('get', '/questions?type=fill_blank', w.tokens.admin)).body.pagination.totalItems, 12);
  // Tìm theo từ trong đề bài tiếng Anh
  assert.ok((await w.call('get', '/questions?q=wetland', w.tokens.admin)).body.pagination.totalItems >= 1);
});
