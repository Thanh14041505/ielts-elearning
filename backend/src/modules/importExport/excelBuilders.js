'use strict';
/**
 * Tạo tệp .xlsx cho tải xuống (M12): tệp MẪU import câu hỏi, XUẤT ngân hàng câu hỏi, XUẤT kết quả lớp.
 *
 * CHỐNG CHÈN CÔNG THỨC (CSV/Excel injection): mọi ô văn bản do người dùng nhập mà bắt đầu bằng = + - @ (hoặc tab/CR) đều bị thêm
 * dấu ' ở đầu (`escapeCell`) để Excel/Google Sheets/LibreOffice không bao giờ coi đó là công thức khi người khác mở tệp xuất.
 * Bên import có bước gỡ dấu ' này (questionExcel.cellText) nên xuất rồi import lại không đổi nội dung.
 * Số liệu (điểm, %) ghi dạng SỐ chứ không phải chuỗi nên không cần thoát.
 */
const { QUESTION_COLUMNS, GROUP_COLUMNS, SHEET_QUESTIONS, SHEET_GROUPS, MAX_QUESTION_ROWS, MAX_GROUP_ROWS } = require('./questionExcel');
const { CHOICE_TYPES, TEXT_TYPES, isMultiSelectType, isManualType } = require('../questionBank/questionTypes');

// write-excel-file là ESM thuần: nạp động một lần.
let writerModule;
const loadWriter = async () => (writerModule ??= (await import('write-excel-file/node')).default);

const FORMULA_START = /^[=+\-@\t\r]/;
const escapeCell = (s) => (typeof s === 'string' && FORMULA_START.test(s) ? `'${s}` : s);

const H = (v) => ({ value: v, type: String, fontWeight: 'bold' });
const T = (v) => (v === null || v === undefined || v === '' ? null : { value: escapeCell(String(v)), type: String });
const N = (v) => (v === null || v === undefined ? null : { value: Number(v), type: Number });
const widths = (cols) => cols.map((w) => ({ width: w }));

async function toBuffer(sheets) {
  const write = await loadWriter();
  return write(sheets.map((s) => ({ ...s, stickyRowsCount: 1 }))).toBuffer();
}

// ----------------------------------------------------------------------------------------------
// Tệp MẪU: luôn đồng bộ với bộ phân tích vì lấy cột từ QUESTION_COLUMNS; có test bảo đảm tệp mẫu import được không lỗi.
// ----------------------------------------------------------------------------------------------
const SAMPLE_QUESTIONS = [
  { externalId: 'EXAMPLE-MC-1', skillCode: 'reading', type: 'multiple_choice', difficulty: 'easy', prompt: 'What is the capital of France?', options: 'A: London | B: Paris | C: Rome', answer: 'B', explanation: 'Paris is the capital of France.', points: 1 },
  { externalId: 'EXAMPLE-TFNG-1', skillCode: 'reading', type: 'true_false_not_given', difficulty: 'medium', prompt: 'The writer says the museum is free on Sundays.', answer: 'NOT GIVEN' },
  { externalId: 'EXAMPLE-MATCH-1', skillCode: 'reading', type: 'matching', groupExternalId: 'EXAMPLE-G1', prompt: 'Paragraph A', options: 'i: Early life | ii: A surprising discovery | iii: Future plans', answer: 'ii' },
  { externalId: 'EXAMPLE-FB-1', skillCode: 'reading', type: 'fill_blank', groupExternalId: 'EXAMPLE-G1', prompt: 'The museum opens at ______.', answer: '9 am', acceptedAnswers: '9am; 9 a.m.', maxWords: 2 },
  { externalId: 'EXAMPLE-MS-1', skillCode: 'reading', type: 'multiple_select', prompt: 'Which TWO facts about the museum does the writer mention?', options: 'A: It is free | B: It has a cafe | C: It opens at 9 am | D: It is closed on Mondays | E: It has a gift shop', answer: 'B|C' },
  { externalId: 'EXAMPLE-SA-1', skillCode: 'reading', type: 'short_answer', groupExternalId: 'EXAMPLE-G1', difficulty: 'hard', prompt: 'What is the main topic of the passage?', answer: 'climate change', maxWords: 3, points: 2 },
];
const SAMPLE_GROUPS = [
  { externalId: 'EXAMPLE-G1', skillCode: 'reading', title: 'Sample passage', instructions: 'Read the passage and answer the questions.', passageText: 'Paragraph A: ...\nParagraph B: ...' },
];

async function buildQuestionTemplate() {
  const qHeader = QUESTION_COLUMNS.map((c) => H(c.key));
  const qRows = SAMPLE_QUESTIONS.map((r) => QUESTION_COLUMNS.map((c) => (typeof r[c.key] === 'number' ? N(r[c.key]) : T(r[c.key]))));
  const gHeader = GROUP_COLUMNS.map((c) => H(c.key));
  const gRows = SAMPLE_GROUPS.map((r) => GROUP_COLUMNS.map((c) => T(r[c.key])));
  const guide = [
    [H('Hướng dẫn import câu hỏi')],
    [T('1. Xóa các dòng ví dụ (mã EXAMPLE-...) trước khi import, hoặc đổi mã; nếu không các câu ví dụ sẽ được tạo thật.')],
    [T(`2. Sheet "${SHEET_QUESTIONS}" là bắt buộc (tối đa ${MAX_QUESTION_ROWS} dòng); sheet "${SHEET_GROUPS}" là tùy chọn (tối đa ${MAX_GROUP_ROWS} dòng) để tạo nhóm đoạn đọc kèm theo.`)],
    [T('3. Dòng 1 của mỗi sheet là tiêu đề cột, giữ nguyên tên cột (không phân biệt hoa/thường). Cột lạ bị báo lỗi để tránh gõ nhầm tên cột.')],
    [T('4. Cả tệp được kiểm tra trước khi ghi: chỉ cần một dòng sai thì KHÔNG có gì được lưu, và hệ thống báo lỗi theo từng dòng/cột.')],
    [T('5. Import lại cùng mã (externalId) sẽ CẬP NHẬT câu/nhóm đó chứ không tạo trùng. Chỉ chủ sở hữu hoặc Admin được cập nhật; kỹ năng và dạng của câu không đổi được.')],
    [T('6. Thứ tự câu trong nhóm là thứ tự dòng trong tệp. Công thức Excel KHÔNG được tính: chỉ đọc giá trị đã lưu.')],
    [T('7. Câu essay/file_submission (Writing/Speaking) không import bằng Excel; tạo trong hệ thống.')],
    [null],
    [H('Cột'), H('Bắt buộc'), H('Ý nghĩa'), H('Sheet')],
    ...QUESTION_COLUMNS.map((c) => [T(c.key), T(c.required ? 'Có' : ''), T(c.desc), T(SHEET_QUESTIONS)]),
    ...GROUP_COLUMNS.map((c) => [T(c.key), T(c.required ? 'Có' : ''), T(c.desc), T(SHEET_GROUPS)]),
  ];
  return toBuffer([
    { sheet: SHEET_QUESTIONS, data: [qHeader, ...qRows], columns: widths([18, 11, 20, 11, 14, 16, 45, 45, 14, 22, 10, 30, 8]) },
    { sheet: SHEET_GROUPS, data: [gHeader, ...gRows], columns: widths([16, 11, 28, 14, 40, 60]) },
    { sheet: 'Hướng dẫn', data: guide, columns: widths([110, 10, 110, 12]) },
  ]);
}

// ----------------------------------------------------------------------------------------------
// XUẤT ngân hàng câu hỏi: sheet Questions + Groups import lại được; câu chấm tay nằm ở sheet Manual (chỉ để xem).
// ----------------------------------------------------------------------------------------------
const norm = (s) => String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
function questionRow(q) {
  const c = q.content; const a = q.answerKey;
  const isChoice = CHOICE_TYPES.includes(q.type) || isMultiSelectType(q.type); const isText = TEXT_TYPES.includes(q.type);
  const val = {
    externalId: q.externalId, skillCode: q.skillCode, type: q.type, difficulty: q.difficulty, topic: q.topicSlug, groupExternalId: q.group?.externalId ?? null,
    prompt: c.prompt,
    // true_false_not_given dùng bộ lựa chọn mặc định (suy ra từ đáp án) nên để trống cho gọn.
    options: isChoice && q.type !== 'true_false_not_given' ? c.options.map((o) => `${o.value}: ${o.text}`).join(' | ') : null,
    // multiple_select: các nhãn đúng nối bằng | (đúng định dạng import lại được).
    answer: isMultiSelectType(q.type) ? a.answers.join('|') : a.answer,
    acceptedAnswers: isText ? a.acceptedAnswers.filter((x) => norm(x) !== norm(a.answer)).join('; ') : null,
    maxWords: isText ? c.maxWords : null, explanation: q.explanation, points: q.points, id: q.questionId, status: q.status,
  };
  return [...QUESTION_COLUMNS.map((col) => (typeof val[col.key] === 'number' ? N(val[col.key]) : T(val[col.key]))), N(val.id), T(val.status)];
}

async function buildQuestionExport(rows) {
  const auto = rows.filter((q) => !isManualType(q.type));
  const manual = rows.filter((q) => isManualType(q.type));
  const groups = new Map();
  for (const q of auto) if (q.group?.externalId && !groups.has(q.group.externalId)) groups.set(q.group.externalId, q.group);
  const qHeader = [...QUESTION_COLUMNS.map((c) => H(c.key)), H('id'), H('status')];
  const gHeader = GROUP_COLUMNS.map((c) => H(c.key));
  const gRows = [...groups.entries()].map(([ext, g]) => GROUP_COLUMNS.map((c) => T({ externalId: ext, skillCode: g.skillCode, title: g.title, topic: g.topicSlug, instructions: g.instructions, passageText: g.passageText }[c.key])));
  const mHeader = ['id', 'skillCode', 'type', 'difficulty', 'topic', 'prompt', 'points', 'status', 'details'].map(H);
  const mRows = manual.map((q) => [N(q.questionId), T(q.skillCode), T(q.type), T(q.difficulty), T(q.topicSlug), T(q.content.prompt), N(q.points), T(q.status),
    T(q.type === 'essay' ? `minWords=${q.content.minWords}${q.content.maxWords ? `, maxWords=${q.content.maxWords}` : ''}` : `maxFiles=${q.content.maxFiles}, extensions=${q.content.allowedExtensions.join('/')}`)]);
  const buffer = await toBuffer([
    { sheet: SHEET_QUESTIONS, data: [qHeader, ...auto.map(questionRow)], columns: widths([18, 11, 20, 11, 14, 16, 45, 45, 14, 22, 10, 30, 8, 8, 11]) },
    { sheet: SHEET_GROUPS, data: [gHeader, ...gRows], columns: widths([16, 11, 28, 14, 40, 60]) },
    { sheet: 'Manual', data: [mHeader, ...mRows], columns: widths([8, 11, 16, 11, 14, 60, 8, 11, 40]) },
  ]);
  return { buffer, counts: { questions: auto.length, groups: groups.size, manual: manual.length } };
}

// ----------------------------------------------------------------------------------------------
// XUẤT kết quả lớp (điểm thô và %, không band). Dữ liệu do analyticsService.classResultsExport tính sẵn.
// ----------------------------------------------------------------------------------------------
const STATE_LABEL = { graded: 'Đã có điểm', pending_grading: 'Chờ chấm', in_progress: 'Đang làm', not_started: 'Chưa làm' };
async function buildClassResults({ students, assessments, cells }) {
  const sHeader = ['Học viên', 'Email', 'Số đề đã có điểm', 'Điểm TB các lượt tốt nhất (%)', 'Số lượt chờ chấm'].map(H);
  const sRows = students.map((s) => [T(s.fullName), T(s.hasContactEmail === false ? null : s.email), N(s.gradedAssessments), N(s.averageBestPercentage), N(s.pendingGradingCount)]);
  const dHeader = ['Học viên', 'Email', 'Đề', 'Loại', 'Trạng thái', 'Điểm tốt nhất', 'Điểm tối đa', 'Tốt nhất (%)', 'Số lượt đã nộp'].map(H);
  const sById = new Map(students.map((s) => [s.id, s])); const aById = new Map(assessments.map((a) => [a.id, a]));
  const dRows = cells.map((c) => {
    const s = sById.get(c.studentId); const a = aById.get(c.assessmentId);
    return [T(s.fullName), T(s.hasContactEmail === false ? null : s.email), T(a.title), T(a.type), T(STATE_LABEL[c.state]), N(c.bestRaw), N(c.bestMax), N(c.bestPercentage), N(c.submittedAttempts)];
  });
  return toBuffer([
    { sheet: 'Tổng hợp', data: [sHeader, ...sRows], columns: widths([28, 30, 16, 28, 16]) },
    { sheet: 'Chi tiết', data: [dHeader, ...dRows], columns: widths([28, 30, 36, 12, 14, 14, 14, 14, 14]) },
  ]);
}

// ----------------------------------------------------------------------------------------------
// IMPORT HỌC VIÊN: tệp mẫu và tệp KẾT QUẢ (chứa mật khẩu tạm, chỉ sinh một lần ở response, không lưu ở đâu).
// ----------------------------------------------------------------------------------------------
const { STUDENT_COLUMNS, INPUT_COLUMNS, SHEET_STUDENTS, SHEET_INPUT, MAX_STUDENT_ROWS } = require('./studentExcel');

// Dùng đuôi `.invalid` (RFC 2606: không bao giờ là tên miền thật) để dòng ví dụ không thể trùng email của người thật.
const SAMPLE_STUDENTS = [
  { email: 'hoc.vien.1@example.invalid', fullName: 'Nguyễn Văn A', phone: '0901234567', classCode: 'IELTS-01' },
  { email: 'hoc.vien.2@example.invalid', fullName: 'Trần Thị B', phone: '', classCode: '' },
];

async function buildStudentTemplate(format) {
  if (format === 'input') {
    const guide = [
      [H('Nhập học viên từ INPUT')],
      [T('Nhập họ tên và chọn một định danh: Email hoặc Mã học viên. Dùng lại mã học viên khi nhập lần sau.')],
      [T('Ngày sinh có thể bỏ trống. Dùng ô kiểu ngày Excel, DD/MM/YYYY, DD-MM-YYYY hoặc YYYY-MM-DD.')],
      [T('Mã học viên và số điện thoại nên lưu dạng văn bản. Mã lớp có thể bỏ trống.')],
      [T(`Giữ nguyên hàng tiêu đề. Nhập tối đa ${MAX_STUDENT_ROWS} dòng, không dùng công thức hoặc nhập mật khẩu.`)],
    ];
    return toBuffer([
      { sheet: SHEET_INPUT, data: [INPUT_COLUMNS.map((c) => H(c.header))], columns: widths([8, 26, 18, 26, 38, 21, 31, 21, 16]) },
      { sheet: 'Hướng dẫn', data: guide, columns: widths([112]) },
    ]);
  }
  const header = STUDENT_COLUMNS.map((c) => H(c.key));
  const rows = SAMPLE_STUDENTS.map((r) => STUDENT_COLUMNS.map((c) => T(r[c.key])));
  const guide = [
    [H('Hướng dẫn import học viên')],
    [T('1. Xóa các dòng ví dụ (đuôi @example.invalid) trước khi import; nếu không các tài khoản ví dụ sẽ được tạo thật.')],
    [T(`2. Sheet "${SHEET_STUDENTS}" là bắt buộc, tối đa ${MAX_STUDENT_ROWS} dòng. Dòng 1 là tiêu đề cột, giữ nguyên tên cột.`)],
    [T('3. Mật khẩu KHÔNG nhập trong tệp: hệ thống tự sinh mật khẩu tạm cho từng tài khoản MỚI và trả về MỘT lần duy nhất sau khi import (tệp kết quả). Hãy lưu lại và gửi cho học viên, yêu cầu đổi mật khẩu ngay lần đăng nhập đầu.')],
    [T('4. Cả tệp được kiểm tra trước khi ghi: một dòng sai thì KHÔNG có tài khoản hay ghi danh nào được tạo; lỗi báo theo từng dòng/cột. Có thể chạy thử (dryRun) trước.')],
    [T('5. Email đã có tài khoản học viên đang hoạt động: không tạo lại, không đổi mật khẩu/hồ sơ, chỉ ghi danh thêm vào lớp (nếu có classCode). Email của tài khoản không phải học viên hoặc đang bị khóa: báo lỗi.')],
    [T('6. Lớp phải tồn tại, chưa hoàn thành/lưu trữ và còn chỗ (sĩ số). Công thức Excel không được tính.')],
    [null],
    [H('Cột'), H('Bắt buộc'), H('Ý nghĩa')],
    ...STUDENT_COLUMNS.map((c) => [T(c.key), T(c.required ? 'Có' : ''), T(c.desc)]),
  ];
  return toBuffer([
    { sheet: SHEET_STUDENTS, data: [header, ...rows], columns: widths([30, 28, 16, 14]) },
    { sheet: 'Hướng dẫn', data: guide, columns: widths([110, 10, 110]) },
  ]);
}

const ACCOUNT_LABEL = { true: 'Đã tạo mới', false: 'Đã có sẵn' };
const ENROLL_LABEL = { created: 'Đã ghi danh', reactivated: 'Ghi danh lại', already_enrolled: 'Đã ghi danh trước đó' };
async function buildStudentResults(accounts, format) {
  const note = [[H('Lưu ý')], [T('Gửi thông tin đăng nhập cho từng học viên qua kênh riêng. Hãy đổi mật khẩu tạm sau khi đăng nhập. Mật khẩu chỉ có trong kết quả của lần cấp tài khoản.')]];
  if (format === 'input') {
    const header = [
      'STT', 'Họ và tên đệm (INPUT)', 'Tên (INPUT)', 'Ngày, tháng, năm sinh', 'Nơi sinh',
      'Tài khoản đăng nhập (không đổi)', 'Mật khẩu tạm (đổi được)', 'Mã học viên', 'Mã lớp',
      'Tình trạng tài khoản', 'Ghi danh', 'Họ và tên trong hồ sơ',
    ].map(H);
    const rows = accounts.map((a, index) => [
      T(a.sourceOrdinal ?? String(index + 1)), T(a.familyMiddleName), T(a.givenName), T(a.dateOfBirth),
      T(a.placeOfBirth), T(a.username), T(a.temporaryPassword), T(a.studentCode), T(a.classCode),
      T(ACCOUNT_LABEL[a.created]), T(ENROLL_LABEL[a.enrollment] ?? ''), T(a.fullName),
    ]);
    note.push([T('Hai cột tên tách lấy từ INPUT. Cột họ tên trong hồ sơ, ngày sinh và nơi sinh lấy từ tài khoản đã lưu. Ô mật khẩu của tài khoản đã có để trống.')]);
    return toBuffer([
      { sheet: 'OUTPUT', data: [header, ...rows], columns: widths([8, 26, 18, 26, 34, 34, 26, 20, 16, 23, 25, 32]) },
      { sheet: 'Lưu ý', data: note, columns: widths([115]) },
    ]);
  }
  const header = ['Dòng', 'Email', 'Họ tên', 'Mã lớp', 'Tài khoản', 'Ghi danh', 'Mật khẩu tạm'].map(H);
  const rows = accounts.map((a) => [N(a.row), T(a.email), T(a.fullName), T(a.classCode), T(ACCOUNT_LABEL[a.created]), T(ENROLL_LABEL[a.enrollment] ?? ''), T(a.temporaryPassword)]);
  return toBuffer([
    { sheet: 'Kết quả', data: [header, ...rows], columns: widths([8, 32, 28, 14, 14, 22, 18]) },
    { sheet: 'Lưu ý', data: note, columns: widths([110]) },
  ]);
}

module.exports = { escapeCell, buildQuestionTemplate, buildQuestionExport, buildClassResults, buildStudentTemplate, buildStudentResults, SAMPLE_QUESTIONS, SAMPLE_GROUPS, SAMPLE_STUDENTS };
