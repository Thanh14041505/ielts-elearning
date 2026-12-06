'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateQuestionPayload, SUPPORTED_TYPES, countWords } = require('../src/modules/questionBank/questionSchemas');
const { planDemoImport, runDemoImport, mapDemoQuestion } = require('../src/modules/questionBank/demoImport');
const { toStudentQuestion, toStaffQuestion, toStudentGroup } = require('../src/modules/questionBank/serializers');

const DEMO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo-data', 'question_bank_demo.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const plan = () => planDemoImport(clone(DEMO));

// Biến câu từ plan thành dạng như đọc từ DB (để thử serializer).
const asDbRow = (q, i) => ({ questionId: i + 1, groupPosition: q.groupPosition, type: q.type, difficulty: q.difficulty, status: 'published', points: 1,
  externalId: q.externalId, content: q.content, answerKey: q.answerKey, explanation: q.explanation });

// ============================================================================================
// A. DỮ LIỆU DEMO PHẢI HỢP LỆ THEO SCHEMA
// ============================================================================================
test('Toàn bộ dữ liệu demo hợp lệ: 2 nhóm, 20 câu (4 TFNG, 4 trắc nghiệm, 12 điền từ)', () => {
  const p = plan();
  assert.deepEqual(p.errors, []);
  assert.equal(p.sets.length, 2);
  const all = p.sets.flatMap((s) => s.questions);
  assert.equal(all.length, 20);
  const byType = {};
  for (const q of all) byType[q.type] = (byType[q.type] ?? 0) + 1;
  assert.deepEqual(byType, { true_false_not_given: 4, multiple_choice: 4, fill_blank: 12 });
  assert.deepEqual(p.sets.map((s) => s.skill), ['reading', 'listening'], 'mã kỹ năng được chuyển về chữ thường như trong DB');
  for (const s of p.sets) assert.deepEqual(s.questions.map((q) => q.groupPosition), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('Định dạng nội bộ: camelCase, prompt nằm trong content, không còn question_order/snake_case', () => {
  const q = plan().sets[0].questions[7]; // read-q08, điền từ
  assert.equal(q.externalId, 'read-q08');
  assert.deepEqual(Object.keys(q.content).sort(), ['maxWords', 'placeholder', 'prompt', 'responseType']);
  assert.equal(q.content.maxWords, 1);
  assert.deepEqual(Object.keys(q.answerKey).sort(), ['acceptedAnswers', 'answer', 'gradingMethod', 'maxWords']);
  for (const s of plan().sets) for (const x of s.questions) {
    const text = JSON.stringify([x.content, x.answerKey]);
    assert.ok(!/question_order|response_type|max_words|accepted_answers|grading_method/.test(text), x.externalId);
  }
});

test('Dữ liệu demo gốc có đáp án chấp nhận vượt giới hạn từ: bị bắt (bản gốc trong uploads, nếu có)', () => {
  const originals = { 'listen-q04': 'half past three', 'listen-q07': 'two hundred and four' };
  const broken = clone(DEMO);
  for (const s of broken.sets) for (const q of s.questions) if (originals[q.id]) q.answer.accepted_answers.push(originals[q.id]);
  const errs = planDemoImport(broken).errors;
  assert.equal(errs.length, 2);
  assert.ok(errs.every((e) => /more than \d word/.test(e.message)));
});

// ============================================================================================
// B. DỮ LIỆU SAI PHẢI BỊ TỪ CHỐI (mỗi trường hợp là một lỗi mà validator phải bắt)
// ============================================================================================
const mc = () => ({ type: 'multiple_choice', content: { prompt: 'Q?', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }, { value: 'C', text: 'c' }] }, answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' } });
const tf = () => ({ type: 'true_false_not_given', content: { prompt: 'S.', responseType: 'single_choice', options: ['TRUE', 'FALSE', 'NOT GIVEN'].map((v) => ({ value: v, text: v })) }, answerKey: { answer: 'FALSE', acceptedAnswers: ['FALSE'], gradingMethod: 'normalized_exact' } });
const fb = () => ({ type: 'fill_blank', content: { prompt: 'Year: ____', responseType: 'text', maxWords: 2, placeholder: 'x' }, answerKey: { answer: 'two words', acceptedAnswers: ['two words', '12'], maxWords: 2, gradingMethod: 'normalized_exact' } });

// M9a: matching (ghép tiêu đề: mỗi mục một câu, lựa chọn là danh sách tiêu đề) và short_answer (như fill_blank nhưng không có ô trống).
const HEADINGS = ['i', 'ii', 'iii', 'iv', 'v', 'vi'].map((v) => ({ value: v, text: `Heading ${v}` }));
const ma = () => ({ type: 'matching', content: { prompt: 'Paragraph B', responseType: 'single_choice', options: HEADINGS }, answerKey: { answer: 'iii', acceptedAnswers: ['iii'], gradingMethod: 'normalized_exact' } });
const fsub = () => ({ type: 'file_submission', content: { prompt: 'Describe your hometown.', responseType: 'file' }, answerKey: undefined });
const es = () => ({ type: 'essay', content: { prompt: 'Write about the chart.', responseType: 'long_text', minWords: 150 }, answerKey: undefined });
const sa = () => ({ type: 'short_answer', content: { prompt: 'Who designed the bridge?', responseType: 'text', maxWords: 2, placeholder: 'No more than two words' }, answerKey: { answer: 'John Smith', acceptedAnswers: ['John Smith', 'Smith'], maxWords: 2, gradingMethod: 'normalized_exact' } });

test('Câu mẫu hợp lệ cho từng dạng', () => {
  for (const make of [mc, tf, fb, ma, sa, es, fsub]) assert.equal(validateQuestionPayload(make()).ok, true, make().type);
  assert.deepEqual(SUPPORTED_TYPES, ['multiple_choice', 'true_false_not_given', 'fill_blank', 'matching', 'short_answer', 'essay', 'file_submission', 'multiple_select']);
});

test('matching: một tiêu đề có thể dùng cho nhiều mục, tới 20 lựa chọn; sai cấu trúc bị từ chối đúng chỗ', () => {
  // Nhiều mục dùng chung một danh sách tiêu đề và cùng một đáp án (được phép: IELTS cho dùng một tiêu đề nhiều lần khi đề ghi rõ)
  const reuse = ma(); reuse.answerKey = { answer: 'i', acceptedAnswers: ['i'], gradingMethod: 'normalized_exact' };
  assert.equal(validateQuestionPayload(reuse).ok, true);
  const twenty = ma(); twenty.content.options = Array.from({ length: 20 }, (_, i) => ({ value: `h${i}`, text: `H ${i}` })); twenty.answerKey = { answer: 'h19', acceptedAnswers: ['h19'], gradingMethod: 'normalized_exact' };
  assert.equal(validateQuestionPayload(twenty).ok, true, '20 lựa chọn là mức tối đa');
  const bad = (label, mutate, fragment) => {
    const q = ma(); mutate(q);
    const r = validateQuestionPayload(q);
    assert.equal(r.ok, false, label);
    assert.ok(r.issues.map((i) => `${i.path} ${i.message}`).join(' | ').includes(fragment), `${label}: ${JSON.stringify(r.issues)}`);
  };
  bad('21 lựa chọn', (q) => { q.content.options = Array.from({ length: 21 }, (_, i) => ({ value: `h${i}`, text: `H ${i}` })); }, 'content.options');
  bad('1 lựa chọn', (q) => { q.content.options = [HEADINGS[0]]; q.answerKey = { answer: 'i', acceptedAnswers: ['i'], gradingMethod: 'normalized_exact' }; }, 'content.options');
  bad('đáp án ngoài danh sách tiêu đề', (q) => { q.answerKey = { answer: 'x', acceptedAnswers: ['x'], gradingMethod: 'normalized_exact' }; }, 'answerKey.answer');
  bad('tiêu đề trùng giá trị', (q) => { q.content.options = [HEADINGS[0], { value: 'I', text: 'dup' }, HEADINGS[2]]; }, 'unique');
  bad('responseType sai (text)', (q) => { q.content.responseType = 'text'; }, 'content.responseType');
  bad('có maxWords (field của dạng gõ chữ)', (q) => { q.content.maxWords = 2; }, 'content');
  bad('đáp án thiếu gradingMethod', (q) => { delete q.answerKey.gradingMethod; }, 'answerKey.gradingMethod');
});

test('short_answer: cùng luật với fill_blank (số từ, đáp án chấp nhận), khác ở chỗ không bắt buộc có ô trống', () => {
  assert.equal(validateQuestionPayload(sa()).ok, true, 'câu hỏi đứng riêng, không có ______');
  const bad = (label, mutate, fragment) => {
    const q = sa(); mutate(q);
    const r = validateQuestionPayload(q);
    assert.equal(r.ok, false, label);
    assert.ok(r.issues.map((i) => `${i.path} ${i.message}`).join(' | ').includes(fragment), `${label}: ${JSON.stringify(r.issues)}`);
  };
  bad('maxWords của đáp án lệch với câu hỏi', (q) => { q.answerKey.maxWords = 3; }, 'maxWords must equal');
  bad('đáp án chấp nhận vượt số từ', (q) => { q.answerKey.acceptedAnswers = ['John Smith', 'John Q Smith']; }, 'more than 2 word');
  bad('thiếu đáp án chính trong danh sách chấp nhận', (q) => { q.answerKey.acceptedAnswers = ['Smith']; }, 'must include the main answer');
  bad('đáp án chấp nhận trùng', (q) => { q.answerKey.acceptedAnswers = ['John Smith', 'john  smith']; }, 'duplicates');
  bad('responseType sai (single_choice)', (q) => { q.content.responseType = 'single_choice'; }, 'content.responseType');
  bad('có options (field của dạng chọn)', (q) => { q.content.options = HEADINGS; }, 'content');
});

test('Các dữ liệu sai bị từ chối với thông báo đúng chỗ', () => {
  const cases = [
    ['MC: đáp án không nằm trong lựa chọn', () => { const q = mc(); q.answerKey.answer = 'Z'; q.answerKey.acceptedAnswers = ['Z']; return q; }, 'answerKey.answer'],
    ['MC: đáp án chấp nhận không thuộc lựa chọn', () => { const q = mc(); q.answerKey.acceptedAnswers = ['B', 'Q']; return q; }, 'acceptedAnswers'],
    ['MC: lựa chọn trùng giá trị (kể cả khác hoa thường)', () => { const q = mc(); q.content.options[1].value = 'a'; return q; }, 'content.options'],
    ['MC: chỉ có 1 lựa chọn', () => { const q = mc(); q.content.options = [q.content.options[0]]; return q; }, 'content.options'],
    ['MC: 9 lựa chọn', () => { const q = mc(); q.content.options = Array.from({ length: 9 }, (_, i) => ({ value: `V${i}`, text: `t${i}` })); return q; }, 'content.options'],
    ['TFNG: bộ lựa chọn sai', () => { const q = tf(); q.content.options[2] = { value: 'MAYBE', text: 'MAYBE' }; return q; }, 'content.options'],
    ['TFNG: 4 lựa chọn', () => { const q = tf(); q.content.options.push({ value: 'X', text: 'X' }); return q; }, 'content.options'],
    ['TFNG: lẫn bộ YES với TRUE', () => { const q = tf(); q.content.options[0] = { value: 'YES', text: 'YES' }; return q; }, 'content.options'],
    ['Điền từ: đáp án vượt giới hạn từ', () => { const q = fb(); q.answerKey.acceptedAnswers.push('one two three'); return q; }, 'more than 2 word'],
    ['Điền từ: maxWords của đáp án khác của câu hỏi', () => { const q = fb(); q.answerKey.maxWords = 3; return q; }, 'answerKey.maxWords'],
    ['Điền từ: maxWords = 0', () => { const q = fb(); q.content.maxWords = 0; q.answerKey.maxWords = 0; return q; }, 'maxWords'],
    ['Đáp án chấp nhận thiếu đáp án chính', () => { const q = fb(); q.answerKey.acceptedAnswers = ['12']; return q; }, 'must include the main answer'],
    ['Đáp án chấp nhận trùng nhau (khác hoa thường)', () => { const q = fb(); q.answerKey.acceptedAnswers.push('TWO  Words'); return q; }, 'duplicates'],
    ['content có field lạ (nguy cơ lẫn đáp án vào phần học viên thấy)', () => { const q = mc(); q.content.correct = 'B'; return q; }, 'content'],
    ['content có đáp án lẫn trong option', () => { const q = mc(); q.content.options[1].isCorrect = true; return q; }, 'content.options'],
    ['answerKey có field lạ', () => { const q = mc(); q.answerKey.hint = 'x'; return q; }, 'answerKey'],
    ['gradingMethod không hỗ trợ', () => { const q = mc(); q.answerKey.gradingMethod = 'fuzzy'; return q; }, 'gradingMethod'],
    ['prompt rỗng', () => { const q = mc(); q.content.prompt = '   '; return q; }, 'prompt'],
    ['thiếu answerKey', () => { const q = mc(); delete q.answerKey; return q; }, 'answerKey'],
    ['responseType sai dạng', () => { const q = fb(); q.content.responseType = 'single_choice'; return q; }, 'responseType'],
  ];
  for (const [label, make, expectedFragment] of cases) {
    const r = validateQuestionPayload(make());
    assert.equal(r.ok, false, `${label}: phải bị từ chối`);
    const text = r.issues.map((i) => `${i.path}: ${i.message}`).join(' | ');
    assert.ok(text.includes(expectedFragment), `${label}: thông báo "${text}" không chứa "${expectedFragment}"`);
  }
});

test('Dạng lạ bị từ chối rõ ràng, không lưu nhầm', () => {
  // Cả 7 dạng của PRD đã được hỗ trợ (matching, short_answer: M9a; essay: M9b; file_submission: M9c); dạng không có trong danh sách thì từ chối.
  for (const type of ['bogus', 'multi_select']) { // `multiple_select` đã được hỗ trợ từ M9d nên không còn là dạng lạ
    const r = validateQuestionPayload({ type, content: { prompt: 'x' }, answerKey: null });
    assert.equal(r.ok, false);
    assert.match(r.issues[0].message, /not supported yet/);
  }
});

test('Đếm từ: số, gạch nối, nhiều khoảng trắng', () => {
  assert.equal(countWords('2019'), 1);
  assert.equal(countWords('two-oh-four'), 1);
  assert.equal(countWords('  half   past three '), 3);
});

test('planDemoImport bắt lỗi cấu trúc: trùng id/order, kỹ năng/độ khó lạ, lệch question_order, file rỗng', () => {
  const run = (mutate) => { const d = clone(DEMO); mutate(d); return planDemoImport(d).errors.map((e) => `${e.where} ${e.message}`).join('\n'); };
  assert.match(run((d) => { d.sets[0].questions[1].id = d.sets[0].questions[0].id; }), /Duplicate question id/);
  assert.match(run((d) => { d.sets[1].questions[0].id = d.sets[0].questions[0].id; }), /Duplicate question id/);
  assert.match(run((d) => { d.sets[0].questions[1].order = 1; }), /Duplicate order 1/);
  assert.match(run((d) => { d.sets[0].skill = 'GRAMMAR'; }), /Unknown skill/);
  assert.match(run((d) => { d.sets[0].difficulty = 'impossible'; }), /Unknown difficulty/);
  assert.match(run((d) => { d.sets[0].questions[0].content.question_order = 9; }), /does not match "order"/);
  assert.match(run((d) => { d.sets[1].external_id = d.sets[0].external_id; }), /Duplicate set external_id/);
  assert.match(run((d) => { d.sets[0].questions = []; }), /at least one question/);
  assert.match(run((d) => { d.sets[0].questions[0].order = 0; }), /positive integer/);
  assert.match(planDemoImport({}).errors[0].message, /non-empty "sets"/);
  assert.match(planDemoImport({ sets: [] }).errors[0].message, /non-empty "sets"/);
});

// ============================================================================================
// C. KHÔNG LỘ ĐÁP ÁN CHO HỌC VIÊN
// ============================================================================================
const FORBIDDEN_KEYS = ['answerKey', 'acceptedAnswers', 'answer', 'explanation', 'gradingMethod', 'externalId', 'rubric', 'isCorrect', 'correct', 'difficulty', 'status'];
const keysDeep = (o, acc = new Set()) => {
  if (Array.isArray(o)) o.forEach((x) => keysDeep(x, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc.add(k); keysDeep(v, acc); }
  return acc;
};

const stringValuesDeep = (o, acc = []) => {
  if (typeof o === 'string') acc.push(o);
  else if (Array.isArray(o)) o.forEach((x) => stringValuesDeep(x, acc));
  else if (o && typeof o === 'object') Object.values(o).forEach((x) => stringValuesDeep(x, acc));
  return acc;
};

test('Mặt nhìn của HỌC VIÊN: không có đáp án/giải thích/khóa nội bộ ở bất kỳ cấp nào, cho cả 20 câu demo', () => {
  const rows = plan().sets.flatMap((s) => s.questions).map(asDbRow);
  for (const row of rows) {
    const view = toStudentQuestion(row);
    const keys = keysDeep(view);
    for (const bad of FORBIDDEN_KEYS) assert.ok(!keys.has(bad), `${row.externalId}: lộ field "${bad}"`);
    // Không lộ đáp án qua giá trị: đáp án điền từ không xuất hiện trong nội dung học viên thấy
    // (So khớp theo GIÁ TRỊ chuỗi và ranh giới từ; so trên JSON thô sẽ khớp nhầm khóa như "id" với đáp án "ID".)
    if (row.type === 'fill_blank') {
      const values = stringValuesDeep(view);
      for (const a of row.answerKey.acceptedAnswers) {
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
        assert.ok(!values.some((v) => re.test(v)), `${row.externalId}: đáp án "${a}" xuất hiện trong nội dung học viên thấy`);
      }
    }
    // Lựa chọn của câu trắc nghiệm không bị đánh dấu đúng/sai
    for (const o of view.content.options ?? []) assert.deepEqual(Object.keys(o).sort(), ['text', 'value']);
  }
});

test('Mặt nhìn của STAFF có đủ đáp án và giải thích; mặt nhìn học viên là tập con của nó', () => {
  const row = asDbRow(plan().sets[0].questions[0], 0);
  const staff = toStaffQuestion(row);
  assert.equal(staff.answerKey.answer, 'FALSE');
  assert.match(staff.explanation, /Paragraph A/);
  const student = toStudentQuestion(row);
  for (const [k, v] of Object.entries(student)) assert.deepEqual(staff[k], v);
});

test('Nhóm câu hỏi cho học viên: có đoạn đọc/hướng dẫn, chỉ báo có audio nhưng không lộ file id nội bộ', () => {
  const s = plan().sets[1];
  const group = { groupId: 7, ...s.group, audioFileId: 42 };
  const view = toStudentGroup(group, s.questions.map(asDbRow));
  assert.equal(view.hasAudio, true);
  assert.equal(view.questions.length, 10);
  const text = JSON.stringify(view);
  assert.ok(!text.includes('audioFileId') && !text.includes('42"') && !text.includes('externalId'));
  assert.ok(view.passageText.length > 100);
  assert.equal(toStudentGroup({ ...group, audioFileId: null }, []).hasAudio, false);
});

// ============================================================================================
// D. IMPORT: idempotent, audio, lỗi
// ============================================================================================
function fakeQbRepo() {
  const groups = new Map(); const questions = new Map(); const calls = [];
  return {
    groups, questions, calls,
    async findSkillIdByCode(code) { return { listening: 1, reading: 2 }[code] ?? null; },
    async findGroupByExternalId(id) { return groups.get(id) ?? null; },
    async saveGroupWithQuestions(g) {
      calls.push(g.externalId);
      const existing = groups.get(g.externalId);
      groups.set(g.externalId, { groupId: existing?.groupId ?? groups.size + 1, audioFileId: g.audioFileId ?? existing?.audioFileId ?? null });
      let created = 0; let updated = 0;
      for (const q of g.questions) { if (questions.has(q.externalId)) updated += 1; else created += 1; questions.set(q.externalId, q); }
      return { groupId: groups.get(g.externalId).groupId, questionsCreated: created, questionsUpdated: updated };
    },
  };
}
const quiet = { info() {} };

test('Import chạy lại không tạo trùng: lần 1 tạo 20, lần 2 cập nhật 20', async () => {
  const qbRepo = fakeQbRepo();
  const run = () => runDemoImport(plan(), { qbRepo, createdBy: 1, audioFor: async () => null, logger: quiet });
  const a = await run(); const b = await run();
  assert.deepEqual([a.groups, a.questionsCreated, a.questionsUpdated], [2, 20, 0]);
  assert.deepEqual([b.groups, b.questionsCreated, b.questionsUpdated], [2, 0, 20]);
  assert.equal(qbRepo.questions.size, 20);
});

test('Audio: thiếu file => cảnh báo nhưng vẫn nạp; có file => gắn một lần, lần sau không tải lại', async () => {
  const qbRepo = fakeQbRepo();
  let uploads = 0;
  const first = await runDemoImport(plan(), { qbRepo, createdBy: 1, audioFor: async () => null, logger: quiet });
  assert.equal(first.audioAttached, 0);
  assert.match(first.warnings[0], /listening-campus-services\.mp3/);
  const second = await runDemoImport(plan(), { qbRepo, createdBy: 1, audioFor: async () => { uploads += 1; return 99; }, logger: quiet });
  assert.equal(second.audioAttached, 1);
  await runDemoImport(plan(), { qbRepo, createdBy: 1, audioFor: async () => { uploads += 1; return 100; }, logger: quiet });
  assert.equal(uploads, 1, 'đã có audio thì không tải lại');
  assert.equal(qbRepo.groups.get('demo-listening-campus-museum-001').audioFileId, 99);
});

test('Import dừng nếu kỹ năng chưa có trong DB (chưa chạy seed 03)', async () => {
  const repo = fakeQbRepo(); repo.findSkillIdByCode = async () => null;
  await assert.rejects(() => runDemoImport(plan(), { qbRepo: repo, createdBy: 1, audioFor: async () => null, logger: quiet }), /03_seed_reference_data/);
});

test('mapDemoQuestion không làm thay đổi dữ liệu nguồn', () => {
  const src = clone(DEMO); const before = JSON.stringify(src);
  mapDemoQuestion(src.sets[0], src.sets[0].questions[0]);
  assert.equal(JSON.stringify(src), before);
});
