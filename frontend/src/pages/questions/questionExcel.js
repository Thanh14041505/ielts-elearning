/**
 * Nhập / xuất ngân hàng câu hỏi bằng file Excel (.xlsx) — đề cương: "Import/Export Excel".
 *
 * - Đọc: .xlsx (sheet đầu tiên) hoặc .csv → bảng chữ (mảng dòng, mỗi dòng mảng ô) rồi dùng chung
 *   buildRows() trong importCsv.js để kiểm tra. Nhờ vậy CSV và Excel có cùng quy tắc, cùng báo lỗi theo dòng.
 * - Ghi: danh sách câu hỏi → .xlsx. Cột trùng tên với cột nhập, nên file xuất ra có thể sửa rồi nhập lại
 *   (với câu trắc nghiệm). Các dạng khác vẫn được xuất để xem/lưu trữ, nhưng khi nhập sẽ bị báo lỗi.
 *
 * Hai thư viện chỉ được tải khi người dùng thật sự bấm nhập/xuất (import động) để trang đầu nhẹ hơn.
 * Ô được ghi kiểu chữ (String) nên nội dung như "=1+1" không bị Excel chạy như công thức.
 */
import { parseCsv, readTextFile } from './importCsv';
import { DIFFICULTIES, SKILLS, typeName } from './questionTypes';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Đọc file người dùng chọn thành bảng chữ. Ném Error với thông báo tiếng Việt nếu không đọc được. */
export async function readQuestionTable(file) {
  if (/\.csv$/i.test(file.name)) return parseCsv(await readTextFile(file));
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error('Chỉ nhận file .xlsx hoặc .csv. File .xls (Excel 97–2003) hãy mở bằng Excel rồi lưu lại dạng .xlsx.');
  }
  const { readSheet } = await import('read-excel-file/browser');
  let rows;
  try {
    rows = await readSheet(file);
  } catch {
    throw new Error('Không đọc được file Excel. File có thể bị hỏng hoặc đang đặt mật khẩu.');
  }
  return rows
    .map((r) => r.map(cellText))
    .filter((r) => r.some((c) => c.trim() !== ''));
}

/** Ô Excel có thể là số, true/false, ngày → đổi hết về chữ như người dùng nhìn thấy. */
function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

// ---------- Xuất ----------

/** Cột của file xuất. 11 cột đầu giống hệt file mẫu nhập; các cột sau chỉ để tham khảo (nhập lại sẽ bỏ qua). */
const COLUMNS = [
  { header: 'question_text', width: 50, get: (q) => q.content?.prompt ?? '' },
  { header: 'option_a', width: 18, get: (q) => optionText(q, 'A') },
  { header: 'option_b', width: 18, get: (q) => optionText(q, 'B') },
  { header: 'option_c', width: 18, get: (q) => optionText(q, 'C') },
  { header: 'option_d', width: 18, get: (q) => optionText(q, 'D') },
  { header: 'correct_answer', width: 16, get: answerText },
  { header: 'difficulty', width: 10, get: (q) => ({ easy: 'Easy', medium: 'Medium', hard: 'Hard' }[q.difficulty] || '') },
  { header: 'topic', width: 20, get: (q) => q.topicName || '' },
  { header: 'skill', width: 11, get: (q) => q.skill || '' },
  { header: 'explanation', width: 30, get: (q) => q.explanation || '' },
  { header: 'points', width: 7, get: (q) => q.points ?? 1, number: true },
  { header: 'question_type', width: 16, get: (q) => q.type },
  { header: 'question_type_name', width: 22, get: (q) => typeName(q.type) },
  { header: 'status', width: 10, get: (q) => q.status || '' },
  { header: 'question_id', width: 11, get: (q) => q.id, number: true },
];

function optionText(q, id) {
  if (q.type !== 'multiple_choice') return '';
  return q.content?.options?.find((o) => o.value === id)?.text || '';
}

/** Đáp án ghi thành một ô chữ. Trắc nghiệm: "B" (đúng định dạng nhập). Dạng chữ: các đáp án chấp nhận cách nhau bằng |. */
export function answerText(q) {
  const k = q.answerKey;
  if (!k) return '';
  switch (q.type) {
    case 'multiple_choice':
    case 'true_false_not_given': return k.answer || '';
    case 'short_answer':
    case 'fill_blank': return (k.acceptedAnswers || []).join(' | ');
    case 'matching': return Object.entries(k.pairs || {}).map(([item, opt]) => `${item}-${opt}`).join(', ');
    default: return '';
  }
}

/** Dựng dữ liệu sheet (mảng dòng) — tách riêng để dễ kiểm tra mà không cần trình duyệt. */
export function questionsToSheet(questions) {
  const header = COLUMNS.map((c) => ({ value: c.header, fontWeight: 'bold', backgroundColor: '#E8EEF7' }));
  const body = questions.map((q) => COLUMNS.map((c) => {
    const v = c.get(q);
    if (c.number && v !== '' && v != null && Number.isFinite(Number(v))) return { type: Number, value: Number(v) };
    return { type: String, value: v == null ? '' : String(v) };
  }));
  return [header, ...body];
}

async function saveXlsx(sheets, fileName) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const blob = await writeXlsxFile(
    sheets.map((s) => ({ data: s.data, sheet: s.name, columns: s.columns, stickyRowsCount: 1 })),
  ).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const widths = () => COLUMNS.map((c) => ({ width: c.width }));

/** Tải danh sách câu hỏi thành file .xlsx (sheet "Cau hoi" + sheet "Huong dan"). */
export async function downloadQuestionsXlsx(questions, fileName) {
  await saveXlsx([
    { name: 'Cau hoi', data: questionsToSheet(questions), columns: widths() },
    { name: 'Huong dan', data: guideSheet(true), columns: [{ width: 22 }, { width: 90 }] },
  ], fileName);
}

/** File mẫu .xlsx để nhập: 2 câu ví dụ + sheet hướng dẫn. */
export async function downloadTemplateXlsx() {
  const sample = [
    {
      type: 'multiple_choice', skill: 'reading', difficulty: 'easy', topicName: 'Education', points: 1,
      content: { prompt: 'She _______ to school every day.', options: [{ value: 'A', text: 'walk' }, { value: 'B', text: 'walks' }, { value: 'C', text: 'walking' }, { value: 'D', text: 'walked' }] },
      answerKey: { answer: 'B' }, explanation: 'Chủ ngữ số ít, thì hiện tại đơn',
    },
    {
      type: 'multiple_choice', skill: 'listening', difficulty: 'medium', topicName: 'Travel and Transport', points: 1,
      content: { prompt: 'What is the main purpose of the talk?', options: [{ value: 'A', text: 'To give directions' }, { value: 'B', text: 'To sell tickets' }, { value: 'C', text: 'To introduce a tour' }, { value: 'D', text: 'To cancel an event' }] },
      answerKey: { answer: 'C' }, explanation: '',
    },
  ];
  // File mẫu chỉ cần 11 cột nhập.
  const data = questionsToSheet(sample).map((row) => row.slice(0, 11));
  await saveXlsx([
    { name: 'Cau hoi', data, columns: widths().slice(0, 11) },
    { name: 'Huong dan', data: guideSheet(false), columns: [{ width: 22 }, { width: 90 }] },
  ], 'mau-nhap-cau-hoi.xlsx');
}

function guideSheet(isExport) {
  const rows = [
    ['Cột', 'Ý nghĩa'],
    ['question_text', 'Nội dung câu hỏi (bắt buộc)'],
    ['option_a … option_d', 'Các lựa chọn. Bắt buộc A và B; điền liên tục từ A, không bỏ trống ở giữa'],
    ['correct_answer', 'Chữ cái của đáp án đúng, ví dụ B (mỗi câu một đáp án)'],
    ['difficulty', `Easy / Medium / Hard (hoặc ${DIFFICULTIES.map((d) => d.name).join(' / ')}). Bỏ trống = Medium`],
    ['topic', 'Tên chủ đề đã có trong hệ thống. Không khớp thì để trống'],
    ['skill', `${SKILLS.map((s) => s.code).join(' / ')}. Bỏ trống = kỹ năng mặc định chọn trên trang nhập`],
    ['explanation', 'Giải thích đáp án (không bắt buộc)'],
    ['points', 'Điểm của câu, mặc định 1'],
    ['', ''],
    ['Lưu ý', 'Chỉ đọc sheet đầu tiên. Dòng 1 là tên cột. Tối đa 500 câu, file tối đa 2 MB. Hiện chỉ nhập được câu trắc nghiệm.'],
  ];
  if (isExport) {
    rows.push(['question_type, status, question_id', 'Chỉ để tham khảo. Khi nhập lại, dòng có question_type khác multiple_choice sẽ bị báo lỗi; question_id không dùng để cập nhật câu cũ (nhập lại luôn tạo câu mới).']);
  }
  return rows.map((r, i) => r.map((v) => (i === 0 ? { value: v, fontWeight: 'bold' } : { type: String, value: v })));
}
