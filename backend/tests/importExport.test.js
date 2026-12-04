'use strict';
/**
 * M12 (phần 1): Import câu hỏi từ Excel, tệp mẫu, xuất ngân hàng câu hỏi, xuất kết quả lớp. Chạy trên bản giả lập và MySQL thật (TEST_DB=1).
 *
 * Bảo vệ: kiểm tra TOÀN BỘ trước khi ghi ("một dòng sai thì không lưu gì") · báo lỗi theo sheet/dòng/cột · import lại không tạo trùng ·
 * chỉ chủ sở hữu/Admin cập nhật, kỹ năng/dạng không đổi · giới hạn 5 MB/2000 dòng · zip bomb · công thức không thực thi · xuất chống chèn công thức ·
 * phân quyền (Manager chỉ xuất; học viên không vào).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { closeAllPools, request, bearer } = require('./helpers/testApp');
const { T0, MIN, at, mc: mcQ, tf, fb, mkPublished, world, SECRET_FILL } = require('./helpers/attemptKit');
const { readWorkbook } = require('../src/modules/importExport/safeXlsx');
const { q, g, makeXlsx, questionsOnly, repack, bomb, padded, parts, QH, GH } = require('./helpers/xlsxKit');

test.after(closeAllPools);

const tok = (w, who) => w.tokens[who];
const upload = (w, who, buf, name = 'import.xlsx', purpose = 'import') =>
  request(w.app).post('/api/v1/files').set(bearer(tok(w, who))).field('purpose', purpose).attach('file', buf, { filename: name });
async function fileOf(w, who, buf, name, purpose) {
  const res = await upload(w, who, buf, name, purpose);
  assert.equal(res.status, 201, `upload: ${JSON.stringify(res.body)}`);
  return res.body.data.id;
}
const post = (w, who, body) => w.call('post', '/questions/import', tok(w, who), body);
const imp = async (w, who, buf, extra = {}) => post(w, who, { fileId: await fileOf(w, who, buf), ...extra });
const listQ = (w, who, qs = '?pageSize=100&status=published') => w.call('get', `/questions${qs}`, tok(w, who));
const allMine = async (w, who) => {
  const out = [];
  for (const status of ['draft', 'published', 'archived']) out.push(...(await w.call('get', `/questions?mine=true&pageSize=100&status=${status}`, tok(w, who))).body.data);
  return out;
};
const byExt = (items) => Object.fromEntries(items.map((x) => [x.externalId, x]));
const detailsOf = (res) => res.body.error.details.map((d) => `${d.sheet}:${d.row}:${d.field}`);

// Bộ dữ liệu chuẩn: 1 nhóm + 5 câu (đủ 5 dạng).
const G1 = g({ externalId: 'G1', skillCode: 'reading', title: 'Passage 1', instructions: 'Read it.', passageText: 'Paragraph A\nParagraph B' });
const rows = () => [
  q({ externalId: 'Q-MC', skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', groupExternalId: 'G1', prompt: 'Pick the colour', options: 'A: red | B: blue | C: green', answer: 'B', explanation: 'Blue.', points: 1 }),
  q({ externalId: 'Q-TF', skillCode: 'reading', type: 'true_false_not_given', groupExternalId: 'G1', prompt: 'It is true?', answer: 'false' }),
  q({ externalId: 'Q-MA', skillCode: 'reading', type: 'matching', groupExternalId: 'G1', prompt: 'Paragraph A', options: 'i: One | ii: Two | iii: Three', answer: 'ii' }),
  q({ externalId: 'Q-FB', skillCode: 'reading', type: 'fill_blank', prompt: 'The ______ sat', answer: 'cat', acceptedAnswers: 'the cat; Cat', maxWords: 2, points: '0,5' }),
  q({ externalId: 'Q-SA', skillCode: 'listening', type: 'short_answer', difficulty: 'hard', prompt: 'Name the speaker', answer: 'Mr Lee', maxWords: 3, points: 2 }),
];
const goodFile = () => makeXlsx({ Questions: [QH, ...rows()], Groups: [GH, G1] });

// ============================================================================================
test('Import thành công: nhóm + 5 dạng câu, kết quả y hệt tạo thủ công qua API, thứ tự trong nhóm theo dòng, ghi lịch sử import và audit', async () => {
  const w = await world();
  const res = await imp(w, 'teacherA', await goodFile());
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const job = res.body.data;
  assert.deepEqual([job.status, job.type, job.totalRows, job.successRows, job.errorCount, job.errors], ['completed', 'questions', 6, 6, 0, []]);
  assert.deepEqual(job.summary, { groupsCreated: 1, groupsUpdated: 0, questionsCreated: 5, questionsUpdated: 0 });

  const items = await allMine(w, 'teacherA');
  assert.equal(items.length, 5);
  const by = byExt(items);
  assert.ok(items.every((x) => x.status === 'published' && x.createdBy === w.users.teacherA.userId), 'mặc định published, chủ sở hữu là người import');
  assert.deepEqual([by['Q-MC'].difficulty, by['Q-SA'].difficulty, by['Q-TF'].difficulty], ['easy', 'hard', 'medium']);
  assert.deepEqual([by['Q-FB'].points, by['Q-SA'].points, by['Q-MC'].points], [0.5, 2, 1]);
  assert.deepEqual(by['Q-TF'].content.options.map((o) => o.value), ['TRUE', 'FALSE', 'NOT GIVEN']);
  assert.equal(by['Q-TF'].answerKey.answer, 'FALSE', 'đáp án "false" khớp không phân biệt hoa/thường');
  assert.deepEqual(by['Q-FB'].answerKey.acceptedAnswers, ['cat', 'the cat'], 'đáp án chính + chấp nhận thêm, bỏ trùng');
  assert.equal(by['Q-SA'].skill, 'listening');

  // TƯƠNG ĐƯƠNG với tạo thủ công: cùng payload qua POST /questions cho đúng content + answerKey.
  const manual = await w.ok(w.call('post', '/questions', tok(w, 'teacherA'), {
    skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', status: 'published', explanation: 'Blue.',
    content: { prompt: 'Pick the colour', responseType: 'single_choice', options: [{ value: 'A', text: 'red' }, { value: 'B', text: 'blue' }, { value: 'C', text: 'green' }] },
    answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' },
  }));
  assert.deepEqual([manual.content, manual.answerKey], [by['Q-MC'].content, by['Q-MC'].answerKey]);

  // Nhóm: đúng nội dung, 3 câu theo thứ tự dòng (1, 2, 3); câu không thuộc nhóm không có vị trí.
  const group = (await w.call('get', `/question-groups/${by['Q-MC'].groupId}`, tok(w, 'teacherA'))).body.data;
  assert.deepEqual([group.externalId, group.title, group.passageText, group.instructions, group.skill, group.status], ['G1', 'Passage 1', 'Paragraph A\nParagraph B', 'Read it.', 'reading', 'published']);
  assert.deepEqual(group.questions.map((x) => [x.externalId, x.groupPosition]), [['Q-MC', 1], ['Q-TF', 2], ['Q-MA', 3]]);
  assert.deepEqual([by['Q-FB'].groupId, by['Q-FB'].groupPosition], [null, null]);

  // Lịch sử import.
  const j = await w.call('get', `/imports/${job.id}`, tok(w, 'teacherA'));
  assert.deepEqual([j.status, j.body.data.status, j.body.data.summary.questionsCreated], [200, 'completed', 5]);
  const list = (await w.call('get', '/imports', tok(w, 'teacherA'))).body;
  assert.deepEqual([list.data.length, list.data[0].id, list.pagination.totalItems], [1, job.id, 1]);
  assert.ok(!('errors' in list.data[0]), 'danh sách không kèm báo cáo lỗi (xem chi tiết riêng)');
  // Audit chỉ có số liệu, không có nội dung câu hỏi hay đáp án.
  const audit = (await w.audits()).find((a) => a.action === 'import.questions');
  assert.ok(audit);
  const text = JSON.stringify(audit);
  for (const secret of ['Pick the colour', 'Mr Lee', 'Paragraph A']) assert.ok(!text.includes(secret), `audit lộ nội dung: ${secret}`);
  // Học viên không thấy ngân hàng này.
  assert.equal((await listQ(w, 'student1')).status, 403);
});

test('Import lại cùng tệp không tạo trùng: cập nhật theo mã, giữ vị trí, KHÔNG đổi status; dòng mới nối tiếp vào nhóm', async () => {
  const w = await world();
  await w.ok(imp(w, 'teacherA', await goodFile()), 201);
  const before = byExt(await allMine(w, 'teacherA'));
  // Lưu trữ một câu rồi import lại: câu đó phải vẫn archived (không bị xuất bản lại ngầm).
  await w.ok(w.call('patch', `/questions/${before['Q-SA'].id}`, tok(w, 'teacherA'), { status: 'archived' }), 200);

  const changed = rows(); changed[0][QH.indexOf('prompt')] = 'Pick the NEW colour';
  const extra = q({ externalId: 'Q-NEW', skillCode: 'reading', type: 'multiple_choice', groupExternalId: 'G1', prompt: 'Added later', options: 'x | y', answer: 'A' });
  const res = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH, ...changed, extra], Groups: [GH, G1] }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.summary, { groupsCreated: 0, groupsUpdated: 1, questionsCreated: 1, questionsUpdated: 5 });

  const after = byExt(await allMine(w, 'teacherA'));
  assert.equal(Object.keys(after).length, 6, 'không tạo trùng');
  assert.equal(after['Q-MC'].content.prompt, 'Pick the NEW colour');
  assert.equal(after['Q-MC'].id, before['Q-MC'].id, 'cùng một bản ghi');
  assert.equal(after['Q-SA'].status, 'archived', 'cập nhật không xuất bản lại câu đã lưu trữ');
  assert.deepEqual([after['Q-MC'].groupPosition, after['Q-TF'].groupPosition, after['Q-MA'].groupPosition, after['Q-NEW'].groupPosition], [1, 2, 3, 4]);
  // Chạy lần ba y hệt: vẫn ổn định.
  const again = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH, ...changed, extra], Groups: [GH, G1] }));
  assert.deepEqual(again.body.data.summary, { groupsCreated: 0, groupsUpdated: 1, questionsCreated: 0, questionsUpdated: 6 });
  assert.equal((await allMine(w, 'teacherA')).length, 6);
});

test('Một dòng sai thì KHÔNG lưu gì: 422 IMPORT_FAILED kèm lỗi theo sheet/dòng/cột; job failed lưu báo cáo; có thể xem lại', async () => {
  const w = await world();
  const bad = rows();
  bad[1][QH.indexOf('answer')] = 'MAYBE';                                  // dòng 3 (tfng): đáp án ngoài lựa chọn
  bad[3][QH.indexOf('maxWords')] = null;                                   // dòng 5 (fill_blank): thiếu maxWords
  const file = await makeXlsx({ Questions: [QH, ...bad, q({ externalId: 'Q-ES', skillCode: 'writing', type: 'essay', prompt: 'x', answer: 'y' })], Groups: [GH, G1, g({ externalId: 'G2', skillCode: 'writing', title: 'x' })] });
  const res = await imp(w, 'teacherA', file);
  assert.equal(res.status, 422, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'IMPORT_FAILED');
  assert.deepEqual(detailsOf(res), ['Groups:3:skillCode', 'Questions:3:answer', 'Questions:5:maxWords', 'Questions:7:type']);
  assert.match(res.body.error.message, /nothing was saved \(job #\d+\)/);
  assert.match(res.body.error.details[3].message, /graded by a teacher and cannot be imported from Excel/);
  // Hợp lệ 4 dòng/1 nhóm nhưng KHÔNG câu nào được lưu (kể cả các dòng đúng và nhóm hợp lệ).
  assert.equal((await allMine(w, 'teacherA')).length, 0);
  assert.equal((await w.call('get', '/question-groups?pageSize=100', tok(w, 'teacherA'))).body.pagination.totalItems, 0);
  // Job failed.
  const jobId = Number(res.body.error.message.match(/job #(\d+)/)[1]);
  const job = (await w.call('get', `/imports/${jobId}`, tok(w, 'teacherA'))).body.data;
  assert.deepEqual([job.status, job.successRows, job.errorCount, job.errors.length, job.totalRows], ['failed', 0, 4, 4, 8]);
  assert.deepEqual(job.errors[0], { sheet: 'Groups', row: 3, field: 'skillCode', message: job.errors[0].message });
  const a = (await w.audits()).find((x) => x.action === 'import.questions');
  assert.equal(a.entityId, jobId, 'audit trỏ đúng job');
});

test('Báo cáo lỗi bị giới hạn 200 dòng trả về nhưng đếm đủ tổng số lỗi; tệp thiếu sheet/cột bị từ chối rõ ràng', async () => {
  const w = await world();
  const many = Array.from({ length: 250 }, (_, i) => q({ externalId: `E${i}`, skillCode: 'reading', type: 'multiple_choice', prompt: 'x', options: 'a | b' })); // thiếu answer
  const res = await imp(w, 'teacherA', await questionsOnly(many));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.details.length, 200);
  const jobId = Number(res.body.error.message.match(/job #(\d+)/)[1]);
  assert.match(res.body.error.message, /250 error\(s\)/);
  assert.deepEqual([(await w.call('get', `/imports/${jobId}`, tok(w, 'teacherA'))).body.data.errorCount], [250]);

  const noSheet = await imp(w, 'teacherA', await makeXlsx({ Sheet1: [QH, rows()[0]] }));
  assert.deepEqual([noSheet.status, noSheet.body.error.details[0].sheet, noSheet.body.error.details[0].row], [422, null, null]);
  const noCol = await imp(w, 'teacherA', await makeXlsx({ Questions: [['externalId', 'prompt'], ['A', 'B']] }));
  assert.deepEqual(detailsOf(noCol), ['Questions:1:skillCode', 'Questions:1:type', 'Questions:1:answer']);
  const unknownCol = await imp(w, 'teacherA', await makeXlsx({ Questions: [[...QH, 'colour'], [...rows()[0], 'red']] }));
  assert.deepEqual(detailsOf(unknownCol), ['Questions:1:colour']);
});

test('Đụng độ với dữ liệu có sẵn (kiểm tra trong DB): của người khác, đổi dạng/kỹ năng, nhóm lưu trữ/của người khác; sai một dòng thì không dòng nào được ghi', async () => {
  const w = await world();
  await w.ok(imp(w, 'teacherA', await goodFile()), 201);
  const before = await allMine(w, 'teacherA');

  // teacherB dùng lại mã của teacherA + tham chiếu nhóm của teacherA.
  const clash = await imp(w, 'teacherB', await makeXlsx({ Questions: [QH,
    q({ externalId: 'B-OK', skillCode: 'reading', type: 'multiple_choice', prompt: 'ok', options: 'a | b', answer: 'a' }),
    q({ externalId: 'Q-MC', skillCode: 'reading', type: 'multiple_choice', prompt: 'steal', options: 'a | b', answer: 'a' }),
    q({ externalId: 'B-G', skillCode: 'reading', type: 'multiple_choice', groupExternalId: 'G1', prompt: 'x', options: 'a | b', answer: 'a' })] }));
  assert.equal(clash.status, 422);
  assert.deepEqual(detailsOf(clash), ['Questions:3:externalId', 'Questions:4:groupExternalId']);
  assert.match(clash.body.error.details[0].message, /belongs to another user/);
  assert.equal((await allMine(w, 'teacherB')).length, 0, 'dòng hợp lệ B-OK cũng không được lưu (tất cả hoặc không gì cả)');
  assert.equal((await allMine(w, 'teacherA')).length, before.length);

  // teacherA đổi dạng/kỹ năng của câu có sẵn.
  const change = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH,
    q({ externalId: 'Q-MC', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1 }),
    q({ externalId: 'Q-FB', skillCode: 'listening', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1 })] }));
  assert.deepEqual(detailsOf(change), ['Questions:2:type', 'Questions:3:skillCode']);

  // Nhóm: khác kỹ năng; lưu trữ.
  const skill = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH, q({ externalId: 'Q-MC', skillCode: 'reading', type: 'multiple_choice', prompt: 'x', options: 'a | b', answer: 'a' })], Groups: [GH, g({ externalId: 'G1', skillCode: 'listening', title: 'x' })] }));
  assert.deepEqual(detailsOf(skill), ['Groups:2:skillCode']);
  const groupId = before.find((x) => x.externalId === 'Q-MC').groupId;
  await w.ok(w.call('patch', `/question-groups/${groupId}`, tok(w, 'teacherA'), { status: 'archived' }), 200);
  const arch = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH, q({ externalId: 'Q-NEW', skillCode: 'reading', type: 'multiple_choice', groupExternalId: 'G1', prompt: 'x', options: 'a | b', answer: 'a' })] }));
  assert.match(arch.body.error.details[0].message, /archived/);
  // Nhóm không tồn tại ở đâu cả.
  const none = await imp(w, 'teacherA', await makeXlsx({ Questions: [QH, q({ externalId: 'Q-NEW', skillCode: 'reading', type: 'multiple_choice', groupExternalId: 'NOPE', prompt: 'x', options: 'a | b', answer: 'a' })] }));
  assert.match(none.body.error.details[0].message, /does not exist in the system/);

  // Admin cập nhật được câu của người khác (chủ sở hữu giữ nguyên).
  const adm = await imp(w, 'admin', await makeXlsx({ Questions: [QH, q({ externalId: 'Q-FB', skillCode: 'reading', type: 'fill_blank', prompt: 'Admin edit', answer: 'cat', maxWords: 1 })] }));
  assert.equal(adm.status, 201, JSON.stringify(adm.body));
  const fb2 = byExt(await allMine(w, 'teacherA'))['Q-FB'];
  assert.deepEqual([fb2.content.prompt, fb2.createdBy], ['Admin edit', w.users.teacherA.userId]);
});

test('dryRun: kiểm tra đầy đủ nhưng không ghi gì và không tạo job (cả khi hợp lệ lẫn khi có lỗi, kể cả lỗi đụng độ trong DB)', async () => {
  const w = await world();
  const ok = await imp(w, 'teacherA', await goodFile(), { dryRun: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.data.dryRun, ok.body.data.valid, ok.body.data.totalRows, ok.body.data.errorCount, ok.body.data.summary],
    [true, true, 6, 0, { groupsCreated: 1, groupsUpdated: 0, questionsCreated: 5, questionsUpdated: 0 }]);
  assert.equal((await allMine(w, 'teacherA')).length, 0);
  assert.equal((await w.call('get', '/imports', tok(w, 'teacherA'))).body.pagination.totalItems, 0);

  const bad = await imp(w, 'teacherA', await questionsOnly([q({ externalId: 'X', skillCode: 'reading', type: 'multiple_choice', prompt: 'x', options: 'a | b' })]), { dryRun: true });
  assert.deepEqual([bad.status, bad.body.data.valid, bad.body.data.errors.map((e) => e.field), bad.body.data.summary], [200, false, ['answer'], null]);

  // Lỗi đụng độ chỉ lộ ra khi chạm DB: dryRun cũng phải báo.
  await w.ok(imp(w, 'teacherA', await goodFile()), 201);
  const clash = await imp(w, 'teacherB', await goodFile(), { dryRun: true });
  assert.equal(clash.status, 200);
  assert.equal(clash.body.data.valid, false);
  assert.ok(clash.body.data.errors.some((e) => /belongs to another user/.test(e.message)));
  assert.equal((await w.call('get', '/imports', tok(w, 'teacherA'))).body.pagination.totalItems, 1, 'chỉ có job của lần import thật');
  // status=draft cho câu mới.
  const d = await imp(w, 'teacherB', await questionsOnly([q({ externalId: 'D1', skillCode: 'reading', type: 'multiple_choice', prompt: 'x', options: 'a | b', answer: 'a' })]), { status: 'draft' });
  assert.equal(d.status, 201);
  assert.equal((await allMine(w, 'teacherB'))[0].status, 'draft');
});

test('Quy tắc về tệp: đúng mục đích/đuôi, của chính mình, tối đa 5 MB, tệp hỏng, thiếu field', async () => {
  const w = await world();
  const good = await goodFile();
  // Tệp không tải với purpose "import" (vd tài liệu bài học) bị từ chối ở trường fileId.
  const lesson = await post(w, 'teacherA', { fileId: await fileOf(w, 'teacherA', good, 'x.xlsx', 'lesson_resource') });
  assert.deepEqual([lesson.status, lesson.body.error.details[0].field], [422, 'fileId']);
  // Tệp của người khác / không tồn tại: 404 (không lộ sự tồn tại). Admin dùng được tệp của giáo viên.
  const mine = await fileOf(w, 'teacherA', good);
  assert.equal((await post(w, 'teacherB', { fileId: mine })).status, 404);
  assert.equal((await post(w, 'teacherA', { fileId: 999999 })).status, 404);
  assert.equal((await post(w, 'admin', { fileId: mine })).status, 201);
  // Quá 5 MB (sau nén): 413, kể cả khi tệp hợp lệ.
  const big = await post(w, 'teacherA', { fileId: await fileOf(w, 'teacherA', padded(good, 5 * 1024 * 1024 + 4096)) });
  assert.deepEqual([big.status, big.body.error.code], [413, 'FILE_TOO_LARGE']);
  // Tệp có cấu trúc xlsx nhưng nội dung sheet hỏng: lỗi rõ ràng chứ không phải 500.
  const broken = await post(w, 'teacherA', { fileId: await fileOf(w, 'teacherA', repack(good, { 'xl/worksheets/sheet1.xml': Buffer.from('<worksheet><sheetData><row><c') })) });
  assert.deepEqual([broken.status, broken.body.error.details[0].field], [422, 'fileId']);
  // Thiếu/sai field.
  for (const body of [{}, { fileId: 'x' }, { fileId: mine, extra: 1 }, { fileId: mine, status: 'archived' }, { fileId: mine, dryRun: 'yes' }]) assert.equal((await post(w, 'teacherA', body)).status, 422, JSON.stringify(body));
});

test('Zip bomb qua API: bị từ chối bằng 422, server vẫn sống và phục vụ tiếp', async () => {
  const w = await world();
  const res = await post(w, 'teacherA', { fileId: await fileOf(w, 'teacherA', await bomb(80 * 1024 * 1024), 'bomb.xlsx') });
  assert.deepEqual([res.status, res.body.error.details[0].field], [422, 'fileId']);
  assert.match(res.body.error.details[0].message, /too large once decompressed/);
  assert.equal((await w.call('get', '/health')).status, 200, 'server còn sống');
  assert.equal((await imp(w, 'teacherA', await goodFile())).status, 201, 'import hợp lệ sau đó vẫn chạy');
});

test('Công thức Excel KHÔNG được thực thi khi import: ô công thức chưa có giá trị là ô trống (dòng báo thiếu dữ liệu); văn bản bắt đầu bằng = được lưu NGUYÊN VĂN như văn bản', async () => {
  const w = await world();
  // Chuỗi "=1+1" là VĂN BẢN (ô kiểu chuỗi), không phải công thức: lưu đúng như vậy, không bị tính.
  const res = await imp(w, 'teacherA', await questionsOnly([q({ externalId: 'F1', skillCode: 'reading', type: 'fill_blank', prompt: '=HYPERLINK("http://evil.test","click") ______', answer: '=1+1', maxWords: 1 })]));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const item = (await allMine(w, 'teacherA'))[0];
  assert.deepEqual([item.content.prompt, item.answerKey.answer], ['=HYPERLINK("http://evil.test","click") ______', '=1+1']);
});

test('Phân quyền: học viên không vào; Manager chỉ XUẤT (không import/mẫu/lịch sử); giáo viên chỉ thấy job của mình; Admin thấy tất cả; chưa đăng nhập 401', async () => {
  const w = await world();
  const f = await fileOf(w, 'teacherA', await goodFile());
  const job = (await post(w, 'teacherA', { fileId: f })).body.data;
  const urls = [['post', '/questions/import', { fileId: f }], ['get', '/questions/import/template'], ['get', '/imports'], ['get', `/imports/${job.id}`], ['get', '/questions/export']];
  const expect = {
    student1: [403, 403, 403, 403, 403], manager: [403, 403, 403, 403, 200], teacherB: [null, 200, 200, 404, 200], admin: [null, 200, 200, 200, 200], teacherA: [null, 200, 200, 200, 200],
  };
  for (const [who, codes] of Object.entries(expect)) {
    for (const [i, [method, url, body]] of urls.entries()) {
      if (codes[i] === null) continue;
      assert.equal((await w.call(method, url, tok(w, who), body)).status, codes[i], `${who} ${method} ${url}`);
    }
  }
  for (const [method, url, body] of urls) assert.equal((await w.call(method, url, undefined, body)).status, 401, `ẩn danh ${url}`);
  // Danh sách job: giáo viên khác không thấy job của A; Admin thấy.
  assert.equal((await w.call('get', '/imports', tok(w, 'teacherB'))).body.pagination.totalItems, 0);
  assert.equal((await w.call('get', '/imports', tok(w, 'admin'))).body.pagination.totalItems >= 1, true);
  assert.equal((await w.call('get', '/imports/999999', tok(w, 'admin'))).status, 404);
  assert.equal((await w.call('get', '/imports/abc', tok(w, 'admin'))).status, 422);
});

test('Tệp mẫu: tải được, đúng loại tệp, và import NGUYÊN TRẠNG thành công (luôn đồng bộ với bộ phân tích)', async () => {
  const w = await world();
  const res = await request(w.app).get('/api/v1/questions/import/template').set(bearer(tok(w, 'teacherA'))).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(res.headers['content-disposition'], /^attachment; filename="question-import-template\.xlsx"/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['cache-control'], /no-store/);
  const sheets = await readWorkbook(res.body);
  assert.deepEqual(sheets.map((s) => s.sheet), ['Questions', 'Groups', 'Hướng dẫn']);
  const done = await imp(w, 'teacherA', res.body);
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(done.body.data.summary, { groupsCreated: 1, groupsUpdated: 0, questionsCreated: 5, questionsUpdated: 0 });
});

// ============================================================================================
// Xuất
// ============================================================================================
const download = (w, who, url) => request(w.app).get(`/api/v1${url}`).set(bearer(tok(w, who))).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
const sheetMap = async (buf) => Object.fromEntries((await readWorkbook(buf)).map((s) => [s.sheet, s.data]));
const col = (data, name) => data[0].indexOf(name);

test('Xuất ngân hàng câu hỏi: nội dung import lại được, câu chấm tay ở sheet Manual, phạm vi nhìn thấy theo vai trò, bộ lọc, audit', async () => {
  const w = await world();
  await w.ok(imp(w, 'teacherA', await goodFile()), 201);
  // Câu essay (chấm tay) và một câu nháp của teacherA (teacherB không được thấy).
  await w.ok(w.call('post', '/questions', tok(w, 'teacherA'), { skillCode: 'writing', type: 'essay', status: 'published', content: { prompt: 'Discuss both views', responseType: 'long_text', minWords: 250 } }));
  await w.ok(w.call('post', '/questions', tok(w, 'teacherA'), { skillCode: 'reading', type: 'multiple_choice', status: 'draft', content: { prompt: 'Secret draft', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] }, answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } }));

  const resA = await download(w, 'teacherA', '/questions/export');
  assert.equal(resA.status, 200);
  assert.match(resA.headers['content-disposition'], /^attachment; filename="questions-\d{4}-\d{2}-\d{2}\.xlsx"/);
  const A = await sheetMap(resA.body);
  assert.deepEqual(Object.keys(A), ['Questions', 'Groups', 'Manual']);
  const prompts = (sheet) => sheet.slice(1).map((r) => r[col(sheet, 'prompt')]);
  assert.deepEqual(prompts(A.Questions).sort(), ['Name the speaker', 'Paragraph A', 'Pick the colour', 'Secret draft', 'The ______ sat', 'It is true?'].sort());
  assert.deepEqual(prompts(A.Manual), ['Discuss both views']);
  assert.deepEqual(A.Groups.slice(1).map((r) => r[0]), ['G1']);
  // Câu trong nhóm đứng cạnh nhau theo thứ tự; câu fill_blank xuất đáp án chấp nhận thêm (không lặp đáp án chính).
  const fbRow = A.Questions.find((r) => r[col(A.Questions, 'externalId')] === 'Q-FB');
  assert.deepEqual([fbRow[col(A.Questions, 'answer')], fbRow[col(A.Questions, 'acceptedAnswers')], fbRow[col(A.Questions, 'maxWords')], fbRow[col(A.Questions, 'points')]], ['cat', 'the cat', 2, 0.5]);
  const groupRows = A.Questions.slice(1).filter((r) => r[col(A.Questions, 'groupExternalId')] === 'G1').map((r) => r[0]);
  assert.deepEqual(groupRows, ['Q-MC', 'Q-TF', 'Q-MA']);

  // Giáo viên khác chỉ thấy mục đã publish; Manager thấy tất cả; học viên bị chặn.
  const B = await sheetMap((await download(w, 'teacherB', '/questions/export')).body);
  assert.ok(!prompts(B.Questions).includes('Secret draft'), 'nháp của người khác không lộ qua xuất');
  assert.equal(prompts(B.Questions).length, 5);
  const M = await sheetMap((await download(w, 'manager', '/questions/export')).body);
  assert.ok(prompts(M.Questions).includes('Secret draft'));
  assert.equal((await download(w, 'student1', '/questions/export')).status, 403);
  // Bộ lọc.
  const onlyMatching = await sheetMap((await download(w, 'teacherA', '/questions/export?type=matching')).body);
  assert.deepEqual(prompts(onlyMatching.Questions), ['Paragraph A']);
  assert.deepEqual(prompts((await sheetMap((await download(w, 'teacherB', '/questions/export?mine=true')).body)).Questions), []);
  for (const bad of ['?skillCode=cooking', '?mine=maybe', '?junk=1', '?topicId=abc']) assert.equal((await download(w, 'teacherA', `/questions/export${bad}`)).status, 422, bad);
  // Audit ghi số lượng, không nội dung.
  const audit = (await w.audits()).filter((a) => a.action === 'export.questions');
  assert.ok(audit.length >= 4);
  assert.ok(!JSON.stringify(audit).includes('Secret draft'));
});

test('Xuất rồi import lại cho kết quả ổn định (round trip); ô văn bản bắt đầu bằng = + - @ được thêm dấu \' khi xuất và gỡ lại khi import; tệp xuất không chứa công thức', async () => {
  const w = await world();
  const nasty = [
    q({ externalId: 'N1', skillCode: 'reading', type: 'fill_blank', prompt: '=HYPERLINK("http://evil.test","x") ______', answer: '-5', acceptedAnswers: '+84; @cat', maxWords: 1, explanation: '=cmd|calc' }),
    q({ externalId: 'N2', skillCode: 'reading', type: 'multiple_choice', prompt: '+1 plus', options: 'A: =x | B: -y', answer: 'B' }),
  ];
  await w.ok(imp(w, 'teacherA', await questionsOnly(nasty)), 201);
  const exported = (await download(w, 'teacherA', '/questions/export')).body;

  // 1) Trong tệp xuất: văn bản nguy hiểm có dấu '; không có công thức nào trong XML của sheet.
  const S = await sheetMap(exported);
  const n1 = S.Questions.find((r) => r[0] === 'N1');
  assert.deepEqual([n1[col(S.Questions, 'prompt')][0], n1[col(S.Questions, 'answer')], n1[col(S.Questions, 'explanation')]], ["'", "'-5", "'=cmd|calc"]);
  assert.ok(!Object.entries(parts(exported)).some(([name, data]) => name.startsWith('xl/worksheets/') && Buffer.from(data).toString('utf8').includes('<f>')), 'tệp xuất không chứa công thức');

  // 2) Import lại chính tệp xuất: không lỗi, nội dung KHÔNG đổi (dấu ' được gỡ), không tạo thêm bản ghi.
  const before = byExt(await allMine(w, 'teacherA'));
  const re = await imp(w, 'teacherA', exported);
  assert.equal(re.status, 201, JSON.stringify(re.body));
  assert.deepEqual(re.body.data.summary, { groupsCreated: 0, groupsUpdated: 0, questionsCreated: 0, questionsUpdated: 2 });
  const after = byExt(await allMine(w, 'teacherA'));
  for (const id of ['N1', 'N2']) assert.deepEqual([after[id].content, after[id].answerKey, after[id].explanation], [before[id].content, before[id].answerKey, before[id].explanation], `round trip ${id}`);
  assert.equal(after.N1.content.prompt, '=HYPERLINK("http://evil.test","x") ______');
});

test('Round trip có nhóm và đủ 5 dạng: xuất từ A, import lại: mọi câu/nhóm cập nhật, đúng vị trí', async () => {
  const w = await world();
  await w.ok(imp(w, 'teacherA', await goodFile()), 201);
  const before = await allMine(w, 'teacherA');
  const re = await imp(w, 'teacherA', (await download(w, 'teacherA', '/questions/export')).body);
  assert.equal(re.status, 201, JSON.stringify(re.body));
  assert.deepEqual(re.body.data.summary, { groupsCreated: 0, groupsUpdated: 1, questionsCreated: 0, questionsUpdated: 5 });
  const after = await allMine(w, 'teacherA');
  const strip = (x) => ({ ...x, updatedAt: undefined });
  assert.deepEqual(after.map(strip).sort((a, b) => a.id - b.id), before.map(strip).sort((a, b) => a.id - b.id), 'không có gì thay đổi sau xuất rồi import lại');
});

test('Xuất kết quả lớp: Tổng hợp + Chi tiết (điểm thô, tối đa, %, số lượt; chưa làm/đang chờ chấm đúng trạng thái), cùng quyền với thống kê lớp', async () => {
  const w = await world();
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, tok(w, 'admin'), { studentId: w.users.student2.userId }));
  const t = await mkPublished(w, { title: 'Reading mock 1', releasePolicy: 'after_submit' }, { questions: [mcQ({ points: 1 }), tf({ points: 1 }), fb({ points: 5, answerKey: { answer: SECRET_FILL, acceptedAnswers: [SECRET_FILL], maxWords: 2, gradingMethod: 'normalized_exact' } })] });
  const att = (await w.start(t.id)).body.data;
  await w.ok(w.save(att.id, t.aq[0], 'B'), 200); await w.ok(w.save(att.id, t.aq[1], 'TRUE'), 200); await w.ok(w.save(att.id, t.aq[2], SECRET_FILL), 200);
  await w.ok(w.submit(att.id), 200);

  const res = await download(w, 'teacherA', `/classes/${w.classA.id}/results/export`);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-disposition'], /^attachment; filename="class-[A-Za-z0-9_-]+-results-\d{4}-\d{2}-\d{2}\.xlsx"/);
  const S = await sheetMap(res.body);
  assert.deepEqual(Object.keys(S), ['Tổng hợp', 'Chi tiết']);
  const sum = S['Tổng hợp'];
  const s1 = sum.find((r) => r[1] === w.users.student1.email); const s2 = sum.find((r) => r[1] === w.users.student2.email);
  assert.deepEqual([s1[2], s1[3], s1[4]], [1, 100, 0]);
  assert.deepEqual([s2[2], s2[3], s2[4]], [0, null, 0]);
  const det = S['Chi tiết'];
  const d1 = det.find((r) => r[1] === w.users.student1.email); const d2 = det.find((r) => r[1] === w.users.student2.email);
  assert.deepEqual([d1[2], d1[4], d1[5], d1[6], d1[7], d1[8]], ['Reading mock 1', 'Đã có điểm', 7, 7, 100, 1]);
  assert.deepEqual([d2[4], d2[5], d2[7], d2[8]], ['Chưa làm', null, null, 0]);
  // Bài đang làm dở của học viên 2.
  await w.start(t.id, 'student2');
  const d2b = (await sheetMap((await download(w, 'teacherA', `/classes/${w.classA.id}/results/export`)).body))['Chi tiết'].find((r) => r[1] === w.users.student2.email);
  assert.equal(d2b[4], 'Đang làm');
  // Quyền.
  for (const [who, code] of [['admin', 200], ['manager', 200], ['teacherA', 200], ['teacherB', 403], ['student1', 403]]) assert.equal((await download(w, who, `/classes/${w.classA.id}/results/export`)).status, code, who);
  assert.equal((await download(w, 'admin', '/classes/999999/results/export')).status, 404);
  assert.equal((await download(w, 'admin', '/classes/abc/results/export')).status, 422);
  assert.equal((await request(w.app).get(`/api/v1/classes/${w.classA.id}/results/export`)).status, 401);
  const audit = (await w.audits()).find((a) => a.action === 'export.class_results');
  assert.ok(audit);
});
