'use strict';
/**
 * Định dạng Excel của NGÂN HÀNG CÂU HỎI (M12): danh sách cột (nguồn sự thật duy nhất cho phân tích, tạo tệp mẫu và xuất),
 * và hàm THUẦN chuyển các sheet đã đọc thành câu hỏi/nhóm hợp lệ + danh sách lỗi theo dòng.
 *
 * Vì sao hàm thuần: nhận mảng ô đã đọc, không đụng DB/tệp => test bằng bảng nhỏ, và bản MySQL lẫn bản giả lập dùng chung.
 * Kiểm tra cấu trúc/đáp án của từng dạng câu KHÔNG viết lại ở đây: gọi lại `validateQuestionPayload` (cùng bộ luật với API tạo câu thủ công),
 * nên import không bao giờ lưu được câu mà API từ chối.
 *
 * QUY TẮC ĐÃ CHỐT (PRD 13.3): hỗ trợ 5 dạng tự chấm (multiple_choice, true_false_not_given, matching, fill_blank, short_answer);
 * essay/file_submission nhập tay. Công thức Excel KHÔNG được thực thi. Toàn bộ tệp được kiểm tra trước khi ghi bất cứ thứ gì.
 */
const { validateQuestionPayload } = require('../questionBank/questionSchemas');
const { AUTO_GRADED_TYPES, CHOICE_TYPES, TEXT_TYPES, isMultiSelectType, isManualType, allowedSkillsFor } = require('../questionBank/questionTypes');

const MAX_QUESTION_ROWS = 2000;
const MAX_GROUP_ROWS = 500;
const MAX_ERRORS = 200; // chỉ trả/lưu tối đa chừng này lỗi (đếm tổng riêng), tránh phản hồi khổng lồ khi cả tệp sai

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const GROUP_SKILLS = ['listening', 'reading'];
const EXTERNAL_ID = /^[A-Za-z0-9._:/-]{1,120}$/;

// `desc` là mô tả hiển thị trong sheet hướng dẫn của tệp mẫu (tiếng Việt, vì giáo viên dùng).
const QUESTION_COLUMNS = Object.freeze([
  { key: 'externalId', required: true, desc: 'Mã ổn định của câu (duy nhất, tối đa 120 ký tự: chữ, số, . _ : / -). Import lại cùng mã sẽ CẬP NHẬT câu, không tạo trùng.' },
  { key: 'skillCode', required: true, desc: 'listening hoặc reading (5 dạng tự chấm chỉ dùng cho hai kỹ năng này).' },
  { key: 'type', required: true, desc: 'multiple_choice | true_false_not_given | matching | fill_blank | short_answer | multiple_select (chọn nhiều đáp án). (essay và file_submission: nhập tay trong hệ thống.)' },
  { key: 'difficulty', desc: 'easy | medium | hard. Bỏ trống = medium.' },
  { key: 'topic', desc: 'Chủ đề: slug hoặc tên đúng như trong danh sách chủ đề của hệ thống (GET /topics). Bỏ trống = không gắn chủ đề.' },
  { key: 'groupExternalId', desc: 'Mã nhóm (đoạn đọc/audio) chứa câu này: một nhóm trong sheet Groups của tệp này, hoặc nhóm đã có trong hệ thống (do bạn sở hữu). Bỏ trống = câu đứng riêng.' },
  { key: 'prompt', required: true, desc: 'Nội dung câu hỏi. fill_blank: dùng ______ cho ô trống.' },
  { key: 'options', desc: 'Các lựa chọn, ngăn cách bằng | . Ghi nhãn kiểu "A: nội dung | B: nội dung" (hoặc không ghi nhãn: tự gán A, B, C...). multiple_choice 2-8 lựa chọn; matching 2-20; true_false_not_given để trống (TRUE/FALSE/NOT GIVEN; nếu đáp án là YES/NO thì YES/NO/NOT GIVEN). KHÔNG dùng cho fill_blank/short_answer.' },
  { key: 'answer', required: true, desc: 'Đáp án đúng. Dạng chọn đáp án: nhãn của lựa chọn (vd B). Dạng gõ chữ: đáp án chuẩn. multiple_select: các nhãn đúng ngăn cách bằng | (vd B|D); số nhãn = số đáp án phải chọn (2-5), cần 3-10 lựa chọn.' },
  { key: 'acceptedAnswers', desc: 'CHỈ cho fill_blank/short_answer: các đáp án chấp nhận thêm, ngăn cách bằng ; (đáp án chính được tự thêm vào).' },
  { key: 'maxWords', desc: 'BẮT BUỘC với fill_blank/short_answer: số từ tối đa của đáp án (1-10). Không dùng cho dạng chọn đáp án.' },
  { key: 'explanation', desc: 'Giải thích (chỉ học viên thấy sau khi kết quả được công bố). Tối đa 5000 ký tự.' },
  { key: 'points', desc: 'Điểm của câu (> 0, tối đa 100, tối đa 2 chữ số thập phân). Bỏ trống = 1 (multiple_select: bỏ trống = số đáp án đúng, mỗi đáp án đúng được points/N).' },
]);
const GROUP_COLUMNS = Object.freeze([
  { key: 'externalId', required: true, desc: 'Mã ổn định của nhóm (duy nhất).' },
  { key: 'skillCode', required: true, desc: 'listening hoặc reading. Câu trong nhóm phải cùng kỹ năng.' },
  { key: 'title', required: true, desc: 'Tiêu đề nhóm (tối đa 200 ký tự).' },
  { key: 'topic', desc: 'Chủ đề (slug hoặc tên). Có thể bỏ trống.' },
  { key: 'instructions', desc: 'Hướng dẫn làm bài của nhóm (tối đa 5000 ký tự).' },
  { key: 'passageText', desc: 'Đoạn văn Reading. (Audio của Listening gắn qua hệ thống, không nhập bằng Excel.)' },
]);
// Cột chỉ để THAM KHẢO khi xuất tệp: nhận ra nhưng bỏ qua khi import, để tệp xuất ra import lại được.
const INFO_COLUMNS = Object.freeze(['id', 'status']);
const SHEET_QUESTIONS = 'Questions'; const SHEET_GROUPS = 'Groups';

class CellError extends Error {}

/**
 * Chuẩn hóa một ô thành chuỗi: NFC, bỏ khoảng trắng hai đầu, xuống dòng thống nhất. Số -> chuỗi. Ô công thức chưa có giá trị đọc ra null.
 * Dấu ' đứng trước = + - @ là dấu chống chèn công thức do CHÍNH hệ thống thêm khi xuất, nên gỡ ra để xuất rồi import lại không đổi nội dung.
 */
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') {
    const s = v.normalize('NFC').replace(/\r\n?/g, '\n').trim();
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  throw new CellError('Cell must contain text or a number (not a date, boolean or error).');
}

const norm = (s) => String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const isBlankRow = (row) => row.every((c) => c === null || c === undefined || (typeof c === 'string' && c.trim() === ''));

/**
 * Đọc một bảng: dòng 1 là tiêu đề. Trả { rows: [{ row, raw }], fatal }. Báo lỗi tiêu đề thiếu/lạ/trùng.
 * `row` là số dòng THẬT trong Excel (dòng 1 = tiêu đề, dữ liệu bắt đầu từ dòng 2) để người dùng tìm lỗi đúng chỗ.
 */
function readTable(sheetName, data, columns, maxRows, errors, { strictColumns = false, readCell = cellText } = {}) {
  const add = (row, field, message) => errors.push({ sheet: sheetName, row, field, message });
  const known = new Map(columns.map((c) => [c.key.toLowerCase(), c.key]));
  for (const c of columns) {
    if (c.header) known.set(norm(c.header), c.key);
    for (const alias of c.aliases ?? []) known.set(norm(alias), c.key);
  }
  if (!strictColumns) for (const k of INFO_COLUMNS) known.set(k, null); // null = nhận ra nhưng bỏ qua
  if (!data.length || isBlankRow(data[0])) { add(1, null, 'The first row must contain the column headers.'); return { rows: [], fatal: true }; }

  const index = new Map(); let headerBad = false;
  data[0].forEach((h, i) => {
    let name; try { name = cellText(h); } catch { name = ''; }
    if (!name) return; // cột không tên: bỏ qua
    const key = known.get(norm(name));
    if (key === undefined) { add(1, name, `Unknown column "${name}". Allowed: ${columns.map((c) => c.key).join(', ')}.`); headerBad = true; return; }
    if (key === null) return;
    if (index.has(key)) { add(1, key, `Duplicate column "${key}".`); headerBad = true; return; }
    index.set(key, i);
  });
  for (const c of columns) if (c.required && !index.has(c.key)) { add(1, c.key, `Missing required column "${c.key}".`); headerBad = true; }
  if (headerBad) return { rows: [], fatal: true };

  const columnIndexes = new Set(index.values());
  const rows = []; let nonBlank = 0;
  for (let r = 1; r < data.length; r += 1) {
    if (isBlankRow(data[r])) continue;
    nonBlank += 1;
    if (nonBlank > maxRows) { add(r + 1, null, `Too many rows: at most ${maxRows} data rows are allowed per sheet.`); return { rows: [], fatal: true }; }
    const raw = {}; let ok = true;
    if (strictColumns && data[r].some((value, i) => !columnIndexes.has(i) && !isBlankRow([value]))) {
      add(r + 1, null, 'A value was entered in a column without a header.');
      continue;
    }
    for (const [key, i] of index) {
      try { raw[key] = readCell(data[r][i], key); } catch (e) { add(r + 1, key, e.message); ok = false; }
    }
    if (ok) rows.push({ row: r + 1, raw });
  }
  return { rows, fatal: false, nonBlank };
}

// "A: nội dung | B: nội dung" hoặc "nội dung | nội dung" (tự gán nhãn A, B, C...). Trả { options } hoặc { error }.
const LABEL = /^([A-Za-z0-9]{1,10}):\s*(\S[\s\S]*)$/;
function parseOptions(text) {
  const pieces = text.split('|').map((s) => s.trim()).filter(Boolean);
  if (!pieces.length) return { options: [] };
  const labeled = pieces.map((p) => LABEL.exec(p));
  const count = labeled.filter(Boolean).length;
  if (count === 0) {
    if (pieces.length > 26) return { error: 'Too many unlabeled options (max 26); label them explicitly.' };
    return { options: pieces.map((t, i) => ({ value: String.fromCharCode(65 + i), text: t })) };
  }
  if (count !== pieces.length) return { error: 'Label either every option ("A: text | B: text") or none of them.' };
  return { options: labeled.map((m) => ({ value: m[1], text: m[2].trim() })) };
}

// Ánh xạ đường dẫn lỗi của schema (vd "content.options.0.value") về tên cột Excel để người dùng biết sửa ô nào.
function fieldOfPath(path) {
  if (path.startsWith('content.prompt')) return 'prompt';
  if (path.startsWith('content.options')) return 'options';
  if (path.startsWith('content.maxWords') || path.startsWith('answerKey.maxWords')) return 'maxWords';
  if (path.startsWith('answerKey.acceptedAnswers')) return 'acceptedAnswers';
  if (path.startsWith('content.selectCount')) return 'answer';
  if (path.startsWith('answerKey')) return 'answer';
  if (path.startsWith('content')) return 'prompt';
  return path;
}

function parsePoints(text) {
  if (text === '') return { value: 1 };
  const n = Number(text.replace(',', '.')); // người dùng Việt Nam hay gõ 0,5
  if (!Number.isFinite(n) || n <= 0 || n > 100) return { error: 'points must be a number greater than 0 and at most 100.' };
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-9) return { error: 'points can have at most 2 decimal places.' };
  return { value: Math.round(n * 100) / 100 };
}

function buildQuestion(raw, row, ctx, errors) {
  const E = (field, message) => errors.push({ sheet: SHEET_QUESTIONS, row, field, message });
  const before = errors.length;

  const externalId = raw.externalId;
  if (!EXTERNAL_ID.test(externalId)) E('externalId', 'externalId is required: 1-120 characters (letters, digits, . _ : / -).');
  const skillCode = raw.skillCode.toLowerCase();
  const type = raw.type.toLowerCase();
  if (!['listening', 'reading', 'writing', 'speaking'].includes(skillCode)) E('skillCode', `Unknown skill "${raw.skillCode}". Use listening or reading.`);
  if (!type) E('type', 'type is required.');
  else if (isManualType(type)) E('type', `Type "${type}" is graded by a teacher and cannot be imported from Excel; create it in the system.`);
  else if (!AUTO_GRADED_TYPES.includes(type)) E('type', `Unknown type "${raw.type}". Supported: ${AUTO_GRADED_TYPES.join(', ')}.`);
  else if (['listening', 'reading', 'writing', 'speaking'].includes(skillCode) && !allowedSkillsFor(type).includes(skillCode)) E('skillCode', `Type "${type}" is only valid for ${allowedSkillsFor(type).join(' or ')} questions.`);

  const difficulty = raw.difficulty ? raw.difficulty.toLowerCase() : 'medium';
  if (!DIFFICULTIES.includes(difficulty)) E('difficulty', `Unknown difficulty "${raw.difficulty}". Use easy, medium or hard.`);

  let topicId = null;
  if (raw.topic) { topicId = ctx.resolveTopic(raw.topic) ?? null; if (topicId === null) E('topic', `Unknown topic "${raw.topic}". Use a slug or name from the topic list.`); }

  if (raw.groupExternalId && !EXTERNAL_ID.test(raw.groupExternalId)) E('groupExternalId', 'groupExternalId has an invalid format.');
  if (!raw.prompt) E('prompt', 'prompt is required.');
  if (!raw.answer) E('answer', 'answer is required.');
  const explanation = raw.explanation === '' ? null : raw.explanation;
  if (explanation && explanation.length > 5000) E('explanation', 'explanation is too long (max 5000 characters).');
  const pts = parsePoints(raw.points);
  if (pts.error) E('points', pts.error);

  // Phần phụ thuộc dạng câu: chỉ xét khi dạng hợp lệ, để một lỗi gốc không đẻ ra hàng loạt lỗi phụ.
  let content; let answerKey; let points = pts.value;
  const isChoice = CHOICE_TYPES.includes(type); const isText = TEXT_TYPES.includes(type); const isMulti = isMultiSelectType(type);
  if (isChoice) {
    if (raw.maxWords) E('maxWords', `maxWords is not used by type "${type}".`);
    if (raw.acceptedAnswers) E('acceptedAnswers', `acceptedAnswers is only used by fill_blank and short_answer, not "${type}".`);
    let options = [];
    if (raw.options) { const p = parseOptions(raw.options); if (p.error) E('options', p.error); else options = p.options; }
    else if (type === 'true_false_not_given') options = ['YES', 'NO'].includes(raw.answer.toUpperCase()) ? ['YES', 'NO', 'NOT GIVEN'].map((v) => ({ value: v, text: v })) : ['TRUE', 'FALSE', 'NOT GIVEN'].map((v) => ({ value: v, text: v }));
    else E('options', `options are required for type "${type}".`);
    // Đáp án: khớp nhãn chính xác; nếu không thì khớp không phân biệt hoa/thường khi DUY NHẤT (vd "b" -> "B", "not given" -> "NOT GIVEN").
    let answer = raw.answer;
    if (!options.some((o) => o.value === answer)) {
      const hit = options.filter((o) => norm(o.value) === norm(answer));
      if (hit.length === 1) answer = hit[0].value;
    }
    content = { prompt: raw.prompt, responseType: 'single_choice', options };
    answerKey = { answer, acceptedAnswers: [answer], gradingMethod: 'normalized_exact' };
  } else if (isMulti) {
    // multiple_select (M9d): `answer` là TẬP nhãn ngăn cách bằng | (vd "B|D"); selectCount = số nhãn (không có cột riêng để khỏi lệch với đáp án).
    if (raw.maxWords) E('maxWords', `maxWords is not used by type "${type}".`);
    if (raw.acceptedAnswers) E('acceptedAnswers', `acceptedAnswers is only used by fill_blank and short_answer, not "${type}".`);
    let options = [];
    if (raw.options) { const p = parseOptions(raw.options); if (p.error) E('options', p.error); else options = p.options; }
    else E('options', `options are required for type "${type}".`);
    const answers = raw.answer.split('|').map((s) => s.trim()).filter(Boolean).map((a) => {
      if (options.some((o) => o.value === a)) return a;
      const hit = options.filter((o) => norm(o.value) === norm(a)); // "b" -> "B" khi duy nhất
      return hit.length === 1 ? hit[0].value : a;
    });
    content = { prompt: raw.prompt, responseType: 'multi_choice', options, selectCount: answers.length };
    answerKey = { answers, gradingMethod: 'normalized_exact' };
    if (raw.points === '') points = answers.length; // mỗi đáp án đúng 1 điểm
  } else if (isText) {
    if (raw.options) E('options', `options are not used by type "${type}".`);
    let maxWords;
    if (raw.maxWords === '') E('maxWords', `maxWords is required for type "${type}" (1-10).`);
    else { maxWords = Number(raw.maxWords); if (!Number.isInteger(maxWords)) { E('maxWords', 'maxWords must be a whole number (1-10).'); maxWords = undefined; } }
    const accepted = []; const seen = new Set();
    for (const a of [raw.answer, ...raw.acceptedAnswers.split(';').map((s) => s.trim())]) if (a && !seen.has(norm(a))) { seen.add(norm(a)); accepted.push(a); }
    content = { prompt: raw.prompt, responseType: 'text', maxWords };
    answerKey = { answer: raw.answer, acceptedAnswers: accepted, maxWords, gradingMethod: 'normalized_exact' };
  }

  if (errors.length > before) return null;
  const result = validateQuestionPayload({ type, content, answerKey });
  if (!result.ok) {
    for (const i of result.issues) {
      // Dạng chọn đáp án: acceptedAnswers là giá trị suy ra từ `answer` (không phải cột người dùng điền); lỗi thật đã được báo ở cột answer.
      if (isChoice && i.path.startsWith('answerKey.acceptedAnswers')) continue;
      E(fieldOfPath(i.path), i.message);
    }
    return null;
  }
  return {
    ref: { sheet: SHEET_QUESTIONS, row }, externalId, skillCode, type, difficulty, topicId, groupExternalId: raw.groupExternalId || null,
    content: result.content, answerKey: result.answerKey, explanation, points,
  };
}

function buildGroup(raw, row, ctx, errors) {
  const E = (field, message) => errors.push({ sheet: SHEET_GROUPS, row, field, message });
  const before = errors.length;
  if (!EXTERNAL_ID.test(raw.externalId)) E('externalId', 'externalId is required: 1-120 characters (letters, digits, . _ : / -).');
  const skillCode = raw.skillCode.toLowerCase();
  if (!GROUP_SKILLS.includes(skillCode)) E('skillCode', `Group skill must be ${GROUP_SKILLS.join(' or ')}.`);
  if (!raw.title) E('title', 'title is required.');
  else if (raw.title.length > 200) E('title', 'title is too long (max 200 characters).');
  if (raw.instructions.length > 5000) E('instructions', 'instructions are too long (max 5000 characters).');
  if (raw.passageText.length > 100000) E('passageText', 'passageText is too long.');
  let topicId = null;
  if (raw.topic) { topicId = ctx.resolveTopic(raw.topic) ?? null; if (topicId === null) E('topic', `Unknown topic "${raw.topic}". Use a slug or name from the topic list.`); }
  if (errors.length > before) return null;
  return { ref: { sheet: SHEET_GROUPS, row }, externalId: raw.externalId, skillCode, title: raw.title, instructions: raw.instructions || null, passageText: raw.passageText || null, topicId };
}

/**
 * Phân tích toàn bộ workbook. `resolveTopic(text) -> topicId | undefined` do người gọi cung cấp (tra slug/tên).
 * Trả { groups, questions, errors, totalRows }. Có lỗi thì người gọi KHÔNG ĐƯỢC ghi gì (xem importService).
 */
function parseQuestionWorkbook(sheets, { resolveTopic }) {
  const errors = []; const ctx = { resolveTopic };
  const find = (name) => sheets.find((s) => s.sheet.trim().toLowerCase() === name.toLowerCase());
  const qSheet = find(SHEET_QUESTIONS); const gSheet = find(SHEET_GROUPS);
  if (!qSheet) {
    errors.push({ sheet: null, row: null, field: null, message: `The workbook must contain a sheet named "${SHEET_QUESTIONS}".` });
    return { groups: [], questions: [], errors, totalRows: 0 };
  }
  const groups = []; const questions = []; let totalRows = 0;

  const qTable = readTable(SHEET_QUESTIONS, qSheet.data, QUESTION_COLUMNS, MAX_QUESTION_ROWS, errors);
  const gTable = gSheet ? readTable(SHEET_GROUPS, gSheet.data, GROUP_COLUMNS, MAX_GROUP_ROWS, errors) : { rows: [], fatal: false };
  totalRows = qTable.rows.length + gTable.rows.length;
  // Chỉ báo "không có dòng dữ liệu" khi sheet THẬT SỰ trống (dòng có ô sai kiểu đã được báo riêng, không báo thêm lỗi giả này).
  if (qTable.nonBlank === 0 && !qTable.fatal) errors.push({ sheet: SHEET_QUESTIONS, row: null, field: null, message: 'The sheet has no data rows.' });

  const seen = (map, id, row, sheet, what) => {
    if (map.has(id)) { errors.push({ sheet, row, field: 'externalId', message: `Duplicate ${what} externalId "${id}" (first used in row ${map.get(id)}).` }); return true; }
    map.set(id, row); return false;
  };
  const gIds = new Map(); const qIds = new Map();
  for (const { row, raw } of gTable.rows) { const g = buildGroup(raw, row, ctx, errors); if (g && !seen(gIds, g.externalId, row, SHEET_GROUPS, 'group')) groups.push(g); }
  for (const { row, raw } of qTable.rows) { const q = buildQuestion(raw, row, ctx, errors); if (q && !seen(qIds, q.externalId, row, SHEET_QUESTIONS, 'question')) questions.push(q); }
  return { groups, questions, errors, totalRows };
}

module.exports = {
  MAX_QUESTION_ROWS, MAX_GROUP_ROWS, MAX_ERRORS, QUESTION_COLUMNS, GROUP_COLUMNS, INFO_COLUMNS, SHEET_QUESTIONS, SHEET_GROUPS,
  cellText, parseOptions, parseQuestionWorkbook, readTable, isBlankRow,
};
