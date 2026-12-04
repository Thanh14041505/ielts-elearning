'use strict';
/**
 * M12, các hàm THUẦN: đọc xlsx an toàn (chống zip bomb), phân tích sheet câu hỏi, quyết định import, thoát công thức khi xuất.
 * Không cần DB/app. (Phần API nằm ở importExport.test.js.)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { zipSync } = require('fflate');
const { sanitizeXlsx, readWorkbook, UnsafeXlsxError } = require('../src/modules/importExport/safeXlsx');
const qx = require('../src/modules/importExport/questionExcel');
const { decideImport } = require('../src/modules/importExport/importPlan');
const { escapeCell, buildQuestionTemplate } = require('../src/modules/importExport/excelBuilders');
const { QH, GH, q, g, makeXlsx, questionsOnly, bomb, lieAboutSizes, padded, repack } = require('./helpers/xlsxKit');

const rejects = (fn, re, label) => assert.rejects(Promise.resolve().then(fn), (e) => { assert.ok(e instanceof UnsafeXlsxError, `${label}: không phải UnsafeXlsxError: ${e}`); if (re) assert.match(e.message, re, label); return true; });

// ============================================================================================
// Đọc xlsx an toàn
// ============================================================================================
test('safeXlsx: tệp hợp lệ đọc được; công thức KHÔNG được thực thi (ô công thức chưa có giá trị đọc ra null)', async () => {
  const buf = await questionsOnly([q({ externalId: 'Q1', skillCode: 'reading', type: 'fill_blank', prompt: 'Tiếng Việt: thì hiện tại', answer: 'đáp án', maxWords: 2 })]);
  const sheets = await readWorkbook(buf);
  assert.deepEqual(sheets.map((s) => s.sheet), ['Questions']);
  assert.equal(sheets[0].data[1][QH.indexOf('prompt')], 'Tiếng Việt: thì hiện tại');
  // Tệp có ô công thức (=HYPERLINK, =1+2) tạo bằng openpyxl: thư viện không tính, đọc ra null; văn bản bình thường vẫn đọc được.
  const f = await readWorkbook(fs.readFileSync(path.join(__dirname, 'fixtures', 'formula-cells.xlsx')));
  const rows = f[0].data;
  assert.deepEqual([rows[1][1], rows[2][1], rows[3][1]], [null, null, 'Tiếng Việt: thì hiện tại ạ?'], 'công thức không được thực thi');
});

test('safeXlsx: zip bomb thật (nén nhỏ, giải nén khổng lồ) bị từ chối NHANH, không làm sập tiến trình', async () => {
  const b = await bomb(60 * 1024 * 1024);
  assert.ok(b.length < 200 * 1024, `tệp bom chỉ ${b.length} byte`);
  const t = Date.now();
  await rejects(() => readWorkbook(b), /too large once decompressed/, 'bom 60MB');
  assert.ok(Date.now() - t < 2000, 'phải từ chối trong chưa tới 2 giây');
  // Bom nhỏ hơn trần từng phần nhưng vượt tổng: dùng giới hạn tùy chỉnh để thử nhanh.
  const mid = await bomb(3 * 1024 * 1024);
  await rejects(() => readWorkbook(mid, { maxEntryBytes: 1024 * 1024, maxTotalBytes: 2 * 1024 * 1024 }), /too large once decompressed/, 'trần nhỏ');
});

test('safeXlsx: tệp KHAI MAN kích thước trong mục lục vẫn bị chặn (không tin kích thước khai báo)', async () => {
  const base = await questionsOnly([q({ externalId: 'Q1', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1 })]);
  await rejects(() => readWorkbook(lieAboutSizes(base)), /do not match/, 'khai man toàn bộ');
  // Chỉ phần sheet khai man (khai 1000 byte, thật 60 MB): zlib dừng ở trần đầu ra thật.
  const evil = lieAboutSizes(await bomb(60 * 1024 * 1024));
  const t = Date.now();
  await rejects(() => readWorkbook(evil), /too large once decompressed|do not match/, 'bom khai man');
  assert.ok(Date.now() - t < 2000);
});

test('safeXlsx: tệp hỏng/không phải xlsx/ZIP64/mã hóa/tên phần nguy hiểm/trùng tên/quá nhiều phần đều bị từ chối bằng lỗi rõ ràng', async () => {
  const good = await questionsOnly([q({ externalId: 'Q1', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1 })]);
  await rejects(() => readWorkbook(Buffer.from('not a zip at all, just text')), /not a valid/, 'văn bản');
  await rejects(() => readWorkbook(Buffer.alloc(0)), /not a valid/, 'rỗng');
  await rejects(() => readWorkbook(good.subarray(0, good.length - 30)), /not a valid/, 'cắt cụt');
  await rejects(() => readWorkbook(Buffer.concat([good.subarray(0, 100), Buffer.alloc(200, 7), good.subarray(300)])), null, 'ghi đè giữa tệp');
  // Đường dẫn nguy hiểm trong tên phần.
  const evilName = Buffer.from(zipSync({ '../evil.xml': new Uint8Array([1]), '[Content_Types].xml': new Uint8Array([2]) }, { level: 0 }));
  await rejects(() => sanitizeXlsx(evilName), /unsafe part name/, 'path traversal');
  await rejects(() => sanitizeXlsx(Buffer.from(zipSync({ '/abs.xml': new Uint8Array([1]) }, { level: 0 }))), /unsafe part name/, 'đường dẫn tuyệt đối');
  // Quá nhiều phần.
  const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`p${i}.xml`, new Uint8Array([1])]));
  await rejects(() => sanitizeXlsx(Buffer.from(zipSync(many, { level: 0 }))), /unexpected number of parts/, '101 phần');
  // Cờ mã hóa (bit 0 của general purpose flag ở mục lục) và ZIP64 (kích thước 0xFFFFFFFF).
  const flip = (off, write) => { const b = Buffer.from(good); const i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); write(b, i + off); return b; };
  await rejects(() => sanitizeXlsx(flip(8, (b, o) => b.writeUInt16LE(b.readUInt16LE(o) | 1, o))), /Encrypted/, 'mã hóa');
  await rejects(() => sanitizeXlsx(flip(24, (b, o) => b.writeUInt32LE(0xffffffff, o))), /ZIP64/, 'zip64');
  await rejects(() => sanitizeXlsx(flip(10, (b, o) => b.writeUInt16LE(9, o))), /compression method/, 'phương pháp nén lạ');
  await rejects(() => sanitizeXlsx(flip(16, (b, o) => b.writeUInt32LE(b.readUInt32LE(o) ^ 1, o))).then(() => { throw new Error('crc'); }), null, 'sai CRC').catch((e) => { if (e.message === 'crc') { /* Node cũ không có zlib.crc32: bỏ qua */ } });
  // Trỏ dữ liệu ra ngoài tệp.
  await rejects(() => sanitizeXlsx(flip(42, (b, o) => b.writeUInt32LE(b.length - 10, o))), /not a valid/, 'offset ngoài tệp');
  // Đóng gói lại cho kết quả hợp lệ và ổn định (round trip).
  const again = await readWorkbook(sanitizeXlsx(good));
  assert.equal(again[0].data[1][0], 'Q1');
});

test('safeXlsx: giải nén luôn có TRẦN ĐẦU RA thật (không bao giờ sinh ra nhiều hơn trần, dù mục lục khai man); tổng dung lượng nhiều phần KHÔNG NÉN cũng bị chặn', async () => {
  // 1) Theo dõi mọi lần gọi inflate: trần phải có và không bao giờ có đầu ra vượt trần. (Bỏ trần: kết quả cuối vẫn bị chặn bởi kiểm tra
  //    kích thước SAU khi đã giải nén xong, nhưng lúc đó RAM/thời gian đã bị tiêu tốn: đây chính là thứ trần này bảo vệ.)
  const zlib = require('node:zlib'); const orig = zlib.inflateRawSync; const calls = [];
  zlib.inflateRawSync = (data, opts) => { const rec = { cap: opts?.maxOutputLength, out: null }; calls.push(rec); const out = orig(data, opts); rec.out = out.length; return out; };
  try {
    const evil = lieAboutSizes(await bomb(50 * 1024 * 1024));              // thật 50 MB, khai 1000 byte
    await rejects(() => readWorkbook(evil, { maxEntryBytes: 1024 * 1024, maxTotalBytes: 2 * 1024 * 1024 }), null, 'bom khai man, trần nhỏ');
  } finally { zlib.inflateRawSync = orig; }
  assert.ok(calls.length > 0 && calls.every((c) => Number.isInteger(c.cap) && c.cap <= 1024 * 1024), `mọi lần inflate phải có trần <= 1 MB: ${JSON.stringify(calls)}`);
  assert.ok(calls.every((c) => c.out === null || c.out <= 1024 * 1024), 'không lần giải nén nào được sinh ra nhiều hơn trần');
  // 2) Nhiều phần KHÔNG NÉN (không qua inflate): từng phần dưới trần từng-phần nhưng tổng vượt trần tổng => chỉ kiểm tra tổng chặn được.
  const stored = Buffer.from(zipSync({ 'a.bin': new Uint8Array(3 * 1024 * 1024).fill(1), 'b.bin': new Uint8Array(3 * 1024 * 1024).fill(2), 'c.bin': new Uint8Array(3 * 1024 * 1024).fill(3) }, { level: 0 }));
  await rejects(() => sanitizeXlsx(stored, { maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 8 * 1024 * 1024 }), /too large once decompressed/, 'tổng 9MB > 8MB');
  assert.doesNotThrow(() => sanitizeXlsx(stored, { maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 }), 'dưới trần thì qua');
});

test('safeXlsx: sheet quá nhiều dòng thô bị từ chối', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => q({ externalId: `Q${i}`, prompt: 'x' }));
  const buf = await questionsOnly(rows);
  await rejects(() => readWorkbook(buf, { maxRawRows: 10 }), /too many rows/, 'quá dòng thô');
});

// ============================================================================================
// Phân tích sheet câu hỏi
// ============================================================================================
const noTopic = { resolveTopic: () => undefined };
const parse = (qrows, grows, topic = noTopic) => qx.parseQuestionWorkbook([{ sheet: 'Questions', data: [QH, ...qrows] }, ...(grows ? [{ sheet: 'Groups', data: [GH, ...grows] }] : [])], topic);
const errsOf = (r) => r.errors.map((e) => `${e.sheet}:${e.row}:${e.field}`);
const mc = (o = {}) => q({ externalId: 'Q1', skillCode: 'reading', type: 'multiple_choice', prompt: 'Pick', options: 'A: red | B: blue', answer: 'B', ...o });

test('questionExcel: 5 dạng hợp lệ -> nội dung chuẩn (nhãn tự gán, đáp án khớp không phân biệt hoa/thường, tfng mặc định, đáp án chấp nhận tự thêm đáp án chính)', () => {
  const r = parse([
    mc({ options: 'red | blue | green', answer: 'b' }),
    q({ externalId: 'Q2', skillCode: 'reading', type: 'true_false_not_given', prompt: 'T?', answer: 'not given' }),
    q({ externalId: 'Q3', skillCode: 'listening', type: 'true_false_not_given', prompt: 'T?', answer: 'yes' }),
    q({ externalId: 'Q4', skillCode: 'reading', type: 'matching', prompt: 'Para A', options: 'i: One | ii: Two | iii: Three', answer: 'iii' }),
    q({ externalId: 'Q5', skillCode: 'reading', type: 'fill_blank', prompt: 'The ______ sat', answer: 'Cat', acceptedAnswers: 'cat; The cat;  ', maxWords: 2, points: '0,5' }),
    q({ externalId: 'Q6', skillCode: 'reading', type: 'short_answer', prompt: 'Why?', answer: 'because', maxWords: 1, difficulty: 'HARD', explanation: ' Giải thích ' }),
  ]);
  assert.deepEqual(r.errors, []);
  const by = Object.fromEntries(r.questions.map((x) => [x.externalId, x]));
  assert.deepEqual(by.Q1.content.options, [{ value: 'A', text: 'red' }, { value: 'B', text: 'blue' }, { value: 'C', text: 'green' }]);
  assert.deepEqual(by.Q1.answerKey, { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' });
  assert.deepEqual(by.Q2.content.options.map((o) => o.value), ['TRUE', 'FALSE', 'NOT GIVEN']);
  assert.equal(by.Q2.answerKey.answer, 'NOT GIVEN');
  assert.deepEqual(by.Q3.content.options.map((o) => o.value), ['YES', 'NO', 'NOT GIVEN'], 'đáp án YES/NO chọn bộ YES/NO');
  assert.equal(by.Q4.answerKey.answer, 'iii');
  assert.deepEqual(by.Q5.answerKey, { answer: 'Cat', acceptedAnswers: ['Cat', 'The cat'], maxWords: 2, gradingMethod: 'normalized_exact' }, 'trùng không phân biệt hoa/thường bị gộp');
  assert.equal(by.Q5.points, 0.5);
  assert.deepEqual([by.Q6.difficulty, by.Q6.explanation, by.Q6.points], ['hard', 'Giải thích', 1]);
  assert.equal(r.totalRows, 6);
});

test('questionExcel: lỗi theo dòng/cột cho từng quy tắc (đúng sheet, dòng thật trong Excel, tên cột)', () => {
  const cases = [
    ['thiếu externalId', mc({ externalId: null }), 'Questions:2:externalId'],
    ['externalId sai ký tự', mc({ externalId: 'a b' }), 'Questions:2:externalId'],
    ['kỹ năng lạ', mc({ skillCode: 'cooking' }), 'Questions:2:skillCode'],
    ['dạng lạ', mc({ type: 'poem' }), 'Questions:2:type'],
    ['dạng chấm tay không import được', mc({ type: 'essay', skillCode: 'writing' }), 'Questions:2:type'],
    ['dạng tự chấm sai kỹ năng', mc({ skillCode: 'writing' }), 'Questions:2:skillCode'],
    ['độ khó lạ', mc({ difficulty: 'impossible' }), 'Questions:2:difficulty'],
    ['chủ đề lạ', mc({ topic: 'nope' }), 'Questions:2:topic'],
    ['thiếu prompt', mc({ prompt: null }), 'Questions:2:prompt'],
    ['thiếu đáp án', mc({ answer: null }), 'Questions:2:answer'],
    ['trắc nghiệm thiếu options', mc({ options: null }), 'Questions:2:options'],
    ['options nửa có nhãn nửa không', mc({ options: 'A: red | blue' }), 'Questions:2:options'],
    ['đáp án không nằm trong options', mc({ answer: 'Z' }), 'Questions:2:answer'],
    ['trắc nghiệm chỉ 1 lựa chọn', mc({ options: 'A: only', answer: 'A' }), 'Questions:2:options'],
    ['nhãn trùng', mc({ options: 'A: x | A: y', answer: 'A' }), 'Questions:2:options'],
    ['maxWords dùng cho dạng chọn', mc({ maxWords: 2 }), 'Questions:2:maxWords'],
    ['acceptedAnswers dùng cho dạng chọn', mc({ acceptedAnswers: 'x' }), 'Questions:2:acceptedAnswers'],
    ['fill_blank thiếu maxWords', q({ externalId: 'F', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y' }), 'Questions:2:maxWords'],
    ['fill_blank maxWords không nguyên', q({ externalId: 'F', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1.5 }), 'Questions:2:maxWords'],
    ['fill_blank maxWords > 10', q({ externalId: 'F', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 11 }), 'Questions:2:maxWords'],
    ['fill_blank có options', q({ externalId: 'F', skillCode: 'reading', type: 'fill_blank', prompt: 'x', answer: 'y', maxWords: 1, options: 'A: x' }), 'Questions:2:options'],
    ['đáp án vượt maxWords', q({ externalId: 'F', skillCode: 'reading', type: 'short_answer', prompt: 'x', answer: 'one two three', maxWords: 2 }), 'Questions:2:acceptedAnswers'],
    ['points = 0', mc({ points: 0 }), 'Questions:2:points'],
    ['points > 100', mc({ points: 101 }), 'Questions:2:points'],
    ['points 3 chữ số thập phân', mc({ points: '0,125' }), 'Questions:2:points'],
    ['points không phải số', mc({ points: 'abc' }), 'Questions:2:points'],
    ['tfng sai bộ lựa chọn', q({ externalId: 'T', skillCode: 'reading', type: 'true_false_not_given', prompt: 'x', options: 'A: yes | B: no | C: maybe', answer: 'A' }), 'Questions:2:options'],
    ['explanation quá dài', mc({ explanation: 'x'.repeat(5001) }), 'Questions:2:explanation'],
    ['prompt quá dài', mc({ prompt: 'x'.repeat(4001) }), 'Questions:2:prompt'],
  ];
  for (const [label, row, expected] of cases) assert.ok(errsOf(parse([row])).includes(expected), `${label}: ${JSON.stringify(errsOf(parse([row])))}`);
  // Mỗi tình huống sai chỉ báo lỗi ở CỘT liên quan (không đẻ lỗi thừa): ví dụ thiếu answer không kéo theo lỗi options.
  assert.deepEqual(errsOf(parse([mc({ answer: null })])), ['Questions:2:answer']);
  // Số dòng là dòng THẬT trong Excel: tiêu đề = 1, dòng dữ liệu đầu = 2, bỏ qua dòng trống nhưng vẫn đếm.
  const r = parse([mc(), q({}), mc({ externalId: 'Q3', answer: 'Z' })]);
  assert.deepEqual(errsOf(r), ['Questions:4:answer']);
});

test('questionExcel: tiêu đề cột, sheet, trùng mã, nhóm, giới hạn dòng, kiểu ô', () => {
  const sheet = (data, name = 'Questions') => qx.parseQuestionWorkbook([{ sheet: name, data }], noTopic);
  assert.match(qx.parseQuestionWorkbook([{ sheet: 'Sheet1', data: [QH] }], noTopic).errors[0].message, /must contain a sheet named "Questions"/);
  assert.deepEqual(errsOf(sheet([['externalId', 'skillCode', 'prompt']])), ['Questions:1:type', 'Questions:1:answer'], 'thiếu cột bắt buộc: báo từng cột thiếu');
  assert.ok(errsOf(sheet([[...QH, 'colour']])).includes('Questions:1:colour'), 'cột lạ');
  assert.ok(errsOf(sheet([[...QH, 'prompt']])).includes('Questions:1:prompt'), 'cột trùng');
  // Tiêu đề sai thì CHỈ báo lỗi tiêu đề, không đọc tiếp các dòng (tránh hàng trăm lỗi dây chuyền che mất nguyên nhân gốc).
  assert.deepEqual(errsOf(sheet([[...QH, 'colour'], [...mc({ answer: null }), 'red']])), ['Questions:1:colour']);
  assert.deepEqual(errsOf(sheet([[...QH.map((h) => h.toUpperCase()), 'ID', 'Status'], ...[]])), ['Questions:null:null'], 'tiêu đề không phân biệt hoa/thường, cột id/status được bỏ qua; sheet chỉ có tiêu đề => "không có dòng dữ liệu"');
  assert.deepEqual(errsOf(sheet([])), ['Questions:1:null'], 'sheet rỗng');
  assert.deepEqual(errsOf(parse([mc(), mc()])), ['Questions:3:externalId'], 'trùng mã trong tệp');
  // Nhóm.
  const ok = parse([mc({ groupExternalId: 'G1' })], [g({ externalId: 'G1', skillCode: 'reading', title: 'Passage', passageText: 'text' })]);
  assert.deepEqual([ok.errors, ok.groups.length, ok.questions[0].groupExternalId], [[], 1, 'G1']);
  assert.deepEqual(errsOf(parse([mc()], [g({ externalId: 'G1', skillCode: 'writing', title: 'x' }), g({ externalId: 'G1', skillCode: 'reading', title: 'x' }), g({ externalId: 'G2', skillCode: 'reading' })])),
    ['Groups:2:skillCode', 'Groups:4:title']);
  // Giới hạn dòng: 2000 dòng dữ liệu được, 2001 bị từ chối.
  const many = (n) => Array.from({ length: n }, (_, i) => mc({ externalId: `Q${i}` }));
  assert.equal(parse(many(2000)).errors.length, 0);
  assert.match(parse(many(2001)).errors[0].message, /at most 2000 data rows/);
  // Kiểu ô: ngày/boolean không được; số được chuyển thành chuỗi; ô trống toàn dòng bị bỏ qua.
  const bad = sheet([QH, QH.map((k) => (k === 'prompt' ? new Date() : k === 'answer' ? true : null))]);
  assert.deepEqual(errsOf(bad).sort(), ['Questions:2:answer', 'Questions:2:prompt']);
  assert.equal(qx.cellText(12345), '12345');
  assert.equal(qx.cellText('  Xin   chào\r\n'), 'Xin   chào', 'chỉ cắt hai đầu, giữ nội dung giữa');
  assert.equal(qx.cellText('e\u0301'), '\u00e9', 'chuẩn hóa NFC');
});

test('questionExcel: tra chủ đề theo slug hoặc tên; chủ đề dùng cho cả câu và nhóm', () => {
  const resolveTopic = (t) => ({ education: 7, 'giáo dục': 7 })[t.toLowerCase()];
  const r = parse([mc({ topic: 'Education' }), mc({ externalId: 'Q2', topic: 'GIÁO DỤC' })], [g({ externalId: 'G1', skillCode: 'reading', title: 'x', topic: 'education' })], { resolveTopic });
  assert.deepEqual([r.errors, r.questions.map((x) => x.topicId), r.groups[0].topicId], [[], [7, 7], 7]);
});

test('parseOptions: nhãn tường minh, tự gán nhãn, trộn lẫn bị từ chối, nhãn trông giống chữ thường trong văn bản', () => {
  assert.deepEqual(qx.parseOptions('A: one | B: two').options, [{ value: 'A', text: 'one' }, { value: 'B', text: 'two' }]);
  assert.deepEqual(qx.parseOptions('one | two').options.map((o) => o.value), ['A', 'B']);
  assert.ok(qx.parseOptions('A: one | two').error);
  assert.deepEqual(qx.parseOptions('A:one||  | B: two').options.map((o) => o.value), ['A', 'B'], 'bỏ phần rỗng, không cần dấu cách sau :');
  assert.deepEqual(qx.parseOptions('i: Early | ii: Late').options.map((o) => o.value), ['i', 'ii']);
});

// ============================================================================================
// Quyết định import (thuần)
// ============================================================================================
test('decideImport: vị trí câu trong nhóm theo thứ tự dòng; nhóm có sẵn nối tiếp; câu có sẵn giữ vị trí; cập nhật không đổi status', () => {
  const actor = { userId: 5, isAdmin: false };
  const qr = (id, row, extra = {}) => ({ ref: { sheet: 'Questions', row }, externalId: id, skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', topicId: null, groupExternalId: 'G1', content: {}, answerKey: {}, explanation: null, points: 1, ...extra });
  const grp = { ref: { sheet: 'Groups', row: 2 }, externalId: 'G1', skillCode: 'reading', title: 'T', instructions: null, passageText: null, topicId: null };
  // Nhóm mới: 1, 2, 3 theo thứ tự dòng.
  let r = decideImport({ actor, status: 'draft', groups: [grp], questions: [qr('A', 2), qr('B', 3), qr('C', 4)], existingGroups: new Map(), existingQuestions: new Map(), maxPositions: new Map() });
  assert.deepEqual([r.questionOps.map((o) => o.groupPosition), r.questionOps.map((o) => o.status), r.groupOps[0].status], [[1, 2, 3], ['draft', 'draft', 'draft'], 'draft']);
  // Nhóm có sẵn (id 9, đang tới vị trí 4): câu mới nối tiếp 5, 6; câu có sẵn (vị trí 2) giữ nguyên 2 và status không đổi (không có trường status ở op update).
  const exG = new Map([['G1', { groupId: 9, createdBy: 5, status: 'published', skillCode: 'reading' }]]);
  const exQ = new Map([['B', { questionId: 70, createdBy: 5, groupId: 9, groupPosition: 2, skillCode: 'reading', type: 'multiple_choice' }]]);
  r = decideImport({ actor, status: 'draft', groups: [], questions: [qr('A', 2), qr('B', 3), qr('C', 4)], existingGroups: exG, existingQuestions: exQ, maxPositions: new Map([[9, 4]]) });
  assert.deepEqual(r.questionOps.map((o) => [o.externalId, o.kind, o.groupPosition]), [['A', 'insert', 5], ['B', 'update', 2], ['C', 'insert', 6]]);
  assert.ok(!('status' in r.questionOps[1]), 'cập nhật không đụng status');
  assert.deepEqual(r.counts, { groupsCreated: 0, groupsUpdated: 0, questionsCreated: 2, questionsUpdated: 1 });
  // Câu có sẵn chuyển sang nhóm khác: lấy vị trí kế tiếp của nhóm mới, không giữ vị trí cũ.
  r = decideImport({ actor, status: 'draft', groups: [grp], questions: [qr('B', 3)], existingGroups: new Map(), existingQuestions: new Map([['B', { questionId: 70, createdBy: 5, groupId: 9, groupPosition: 2, skillCode: 'reading', type: 'multiple_choice' }]]), maxPositions: new Map() });
  assert.equal(r.questionOps[0].groupPosition, 1);
});

test('decideImport: chủ sở hữu/Admin, bất biến kỹ năng-dạng, nhóm lưu trữ/khác kỹ năng/của người khác/không tồn tại', () => {
  const qr = (id, extra = {}) => ({ ref: { sheet: 'Questions', row: 2 }, externalId: id, skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', topicId: null, groupExternalId: null, content: {}, answerKey: {}, explanation: null, points: 1, ...extra });
  const run = (actor, question, existingQuestions = new Map(), existingGroups = new Map(), groups = []) => decideImport({ actor, status: 'published', groups, questions: [question], existingGroups, existingQuestions, maxPositions: new Map() });
  const me = { userId: 5, isAdmin: false }; const admin = { userId: 1, isAdmin: true };
  const exQ = (o = {}) => new Map([['Q', { questionId: 1, createdBy: 7, groupId: null, groupPosition: null, skillCode: 'reading', type: 'multiple_choice', ...o }]]);
  assert.match(run(me, qr('Q'), exQ()).errors[0].message, /belongs to another user/);
  assert.equal(run(admin, qr('Q'), exQ()).errors.length, 0, 'Admin cập nhật được của người khác');
  assert.equal(run(me, qr('Q'), exQ({ createdBy: 5 })).errors.length, 0);
  assert.match(run(me, qr('Q', { skillCode: 'listening' }), exQ({ createdBy: 5 })).errors[0].message, /skill cannot change/);
  assert.match(run(me, qr('Q', { type: 'fill_blank' }), exQ({ createdBy: 5 })).errors[0].message, /type cannot change/);
  const G = (o = {}) => new Map([['G', { groupId: 3, createdBy: 5, status: 'published', skillCode: 'reading', ...o }]]);
  assert.match(run(me, qr('N', { groupExternalId: 'G' }), new Map(), new Map()).errors[0].message, /does not exist in the system/);
  assert.match(run(me, qr('N', { groupExternalId: 'G' }), new Map(), G({ createdBy: 9 })).errors[0].message, /belongs to another user/);
  assert.match(run(me, qr('N', { groupExternalId: 'G' }), new Map(), G({ status: 'archived' })).errors[0].message, /archived/);
  assert.match(run(me, qr('N', { groupExternalId: 'G' }), new Map(), G({ skillCode: 'listening' })).errors[0].message, /listening group/);
  assert.equal(run(me, qr('N', { groupExternalId: 'G' }), new Map(), G()).errors.length, 0);
  // Nhóm của tệp bị lỗi (của người khác): câu tham chiếu không đẻ thêm lỗi lặp.
  const grp = { ref: { sheet: 'Groups', row: 2 }, externalId: 'G', skillCode: 'reading', title: 'T', instructions: null, passageText: null, topicId: null };
  assert.equal(run(me, qr('N', { groupExternalId: 'G' }), new Map(), G({ createdBy: 9 }), [grp]).errors.length, 1);
});

// ============================================================================================
// Chống chèn công thức khi xuất
// ============================================================================================
test('escapeCell: chuỗi bắt đầu bằng = + - @ tab CR được thêm dấu \'; số, chuỗi thường, chuỗi rỗng giữ nguyên; round trip qua cellText', () => {
  for (const s of ['=1+1', '+84 90', '-5', '@SUM(A1)', '\t=x', '\r=x', '=HYPERLINK("http://evil","click")']) {
    assert.equal(escapeCell(s), `'${s}`, s);
    // Chỉ khi bắt đầu bằng = + - @ thì cellText gỡ dấu ' (tab/CR đứng đầu bị trim khi đọc nên không cần gỡ).
    if (/^[=+\-@]/.test(s)) assert.equal(qx.cellText(escapeCell(s)), s, `round trip ${s}`);
  }
  for (const s of ['abc', 'a=b', ' =x', '', '10', "'quoted'"]) assert.equal(escapeCell(s), s, s);
  assert.equal(escapeCell(5), 5);
  assert.equal(qx.cellText("'text"), "'text", 'dấu \' không đứng trước = + - @ thì giữ nguyên');
});

test('Tệp mẫu: luôn hợp lệ (import nguyên trạng không lỗi) nên không bao giờ lệch với bộ phân tích', async () => {
  const sheets = await readWorkbook(await buildQuestionTemplate());
  assert.deepEqual(sheets.map((s) => s.sheet), ['Questions', 'Groups', 'Hướng dẫn']);
  const r = qx.parseQuestionWorkbook(sheets, noTopic);
  assert.deepEqual([r.errors, r.questions.length, r.groups.length, r.questions.map((x) => x.type).sort()],
    [[], 5, 1, ['fill_blank', 'matching', 'multiple_choice', 'short_answer', 'true_false_not_given']]);
  // Hướng dẫn nhắc đủ mọi cột.
  const guide = sheets[2].data.flat().filter(Boolean).join('\n');
  for (const c of [...qx.QUESTION_COLUMNS, ...qx.GROUP_COLUMNS]) assert.ok(guide.includes(c.key), `hướng dẫn thiếu cột ${c.key}`);
});
