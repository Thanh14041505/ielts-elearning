/**
 * Đọc file CSV (và bảng từ Excel, xem questionExcel.js) câu hỏi trắc nghiệm và kiểm tra từng dòng (PRD QB-05: báo dòng lỗi, không âm thầm bỏ qua).
 * Hàm thuần — không gọi API, dễ test. Dữ liệu trong file là DỮ LIỆU, không bao giờ được thực thi (PRD quy tắc 9).
 */
import { choiceKey } from './questionTypes';

/** Tách CSV theo RFC 4180: hỗ trợ ô có dấu phẩy/xuống dòng trong "ngoặc kép" và "" để ghi dấu ngoặc. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, ''); // bỏ BOM do Excel thêm vào
  const sep = detectDelimiter(s);
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Excel trên Windows tiếng Việt thường lưu CSV bằng dấu ";" — đếm trên dòng tiêu đề để chọn. */
function detectDelimiter(s) {
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const outside = firstLine.replace(/"[^"]*"/g, '');
  return (outside.match(/;/g) || []).length > (outside.match(/,/g) || []).length ? ';' : ',';
}

/** Đọc file với UTF-8; nếu ra ký tự lỗi (file lưu bằng Excel kiểu cũ) thì thử bảng mã tiếng Việt Windows-1258. */
export async function readTextFile(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    return new TextDecoder('windows-1258').decode(buf);
  } catch {
    return utf8;
  }
}

// Tên cột chấp nhận (không phân biệt hoa/thường, khoảng trắng/gạch dưới).
const ALIASES = {
  prompt: ['question_text', 'question', 'prompt', 'cau_hoi', 'noi_dung'],
  A: ['option_a', 'a', 'dap_an_a'],
  B: ['option_b', 'b', 'dap_an_b'],
  C: ['option_c', 'c', 'dap_an_c'],
  D: ['option_d', 'd', 'dap_an_d'],
  correct: ['correct_answer', 'answer', 'correct', 'dap_an_dung'],
  difficulty: ['difficulty', 'do_kho', 'level'],
  topic: ['topic', 'chu_de'],
  skill: ['skill', 'ky_nang'],
  explanation: ['explanation', 'giai_thich'],
  points: ['points', 'diem'],
  externalId: ['question_id', 'id', 'ma_cau'],
  type: ['question_type', 'dang_cau', 'type'],
};
const key = (h) => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[\s-]+/g, '_');

export function mapHeader(header) {
  const map = {};
  header.forEach((h, i) => {
    const k = key(h);
    Object.entries(ALIASES).forEach(([field, names]) => {
      if (names.includes(k) && map[field] === undefined) map[field] = i;
    });
  });
  return map;
}

const DIFF = { easy: 'easy', de: 'easy', medium: 'medium', trung_binh: 'medium', normal: 'medium', hard: 'hard', kho: 'hard' };
const SKILL = { listening: 'listening', nghe: 'listening', reading: 'reading', doc: 'reading', writing: 'writing', viet: 'writing', speaking: 'speaking', noi: 'speaking' };

/**
 * Kiểm tra + chuyển từng dòng thành payload câu hỏi trắc nghiệm.
 * @returns {{ missingColumns: string[], rows: Array<{ line, status: 'ok'|'warning'|'error', errors, warnings, payload }> }}
 */
export function buildRows(table, { defaultSkill, topics, existingPrompts = new Set() }) {
  const [header, ...body] = table;
  const col = mapHeader(header || []);
  const missingColumns = ['prompt', 'A', 'B', 'correct'].filter((f) => col[f] === undefined)
    .map((f) => ({ prompt: 'question_text', A: 'option_a', B: 'option_b', correct: 'correct_answer' }[f]));
  if (missingColumns.length) return { missingColumns, rows: [] };

  const topicByKey = new Map(topics.flatMap((t) => [[key(t.name), t], [key(t.slug), t]]));
  const seen = new Set();

  const rows = body.map((cells, i) => {
    const get = (f) => (col[f] === undefined ? '' : String(cells[col[f]] ?? '').trim());
    const errors = [];
    const warnings = [];
    const prompt = get('prompt');
    const options = ['A', 'B', 'C', 'D'].map((value) => ({ value, text: get(value) })).filter((o) => o.text);
    const correct = get('correct').toUpperCase();

    if (!prompt) errors.push('Thiếu nội dung câu hỏi');
    if (options.length < 2) errors.push('Cần ít nhất 2 đáp án');
    const ids = options.map((o) => o.value);
    // File xuất từ ngân hàng có cột question_type: chỉ nhập lại được câu trắc nghiệm.
    const qType = key(get('type'));
    const notMc = Boolean(qType) && !['multiple_choice', 'trac_nghiem', 'mc'].includes(qType);
    // Backend hiện chỉ có trắc nghiệm MỘT đáp án đúng.
    const accepted = notMc ? [] : correct.split(/[,;\s]+/).filter(Boolean);
    if (!accepted.length) errors.push('Thiếu đáp án đúng');
    else if (accepted.length > 1) errors.push(`Chỉ được một đáp án đúng (đang ghi "${correct}")`);
    else if (!ids.includes(accepted[0])) errors.push(`Đáp án đúng "${correct}" không khớp lựa chọn có nội dung (${ids.join(', ')})`);
    // Lựa chọn phải liên tục A, B, C… (không để trống B rồi có C)
    if (ids.join('') !== 'ABCD'.slice(0, ids.length)) errors.push('Các đáp án phải điền liên tục từ A (không bỏ trống ở giữa)');

    const dRaw = key(get('difficulty'));
    const difficulty = DIFF[dRaw] || 'medium';
    if (dRaw && !DIFF[dRaw]) warnings.push(`Độ khó "${get('difficulty')}" không rõ, dùng "Trung bình"`);

    const sRaw = key(get('skill'));
    const skill = SKILL[sRaw] || defaultSkill;
    if (sRaw && !SKILL[sRaw]) warnings.push(`Kỹ năng "${get('skill')}" không rõ, dùng mặc định`);

    const tRaw = get('topic');
    const topic = tRaw ? topicByKey.get(key(tRaw)) : null;
    if (tRaw && !topic) warnings.push(`Chủ đề "${tRaw}" chưa có trong hệ thống — để trống`);

    const pRaw = get('points');
    let points = 1;
    if (pRaw) {
      points = Number(pRaw.replace(',', '.'));
      if (!(points >= 0)) { errors.push(`Điểm "${pRaw}" không hợp lệ`); points = 1; }
    }

    if (notMc) {
      // Thay toàn bộ lỗi khác (thiếu đáp án A/B…) bằng một lỗi rõ ràng.
      errors.splice(0, errors.length, `Dạng "${get('type')}" chưa nhập được từ file (chỉ hỗ trợ trắc nghiệm)`);
    }

    const norm = prompt.toLowerCase().replace(/\s+/g, ' ');
    if (prompt && existingPrompts.has(norm)) warnings.push('Trùng nội dung với câu đã có trong ngân hàng');
    if (prompt && seen.has(norm)) errors.push('Trùng với một dòng phía trên trong file');
    seen.add(norm);

    return {
      line: i + 2, // dòng 1 là tiêu đề
      externalId: get('externalId') || null,
      status: errors.length ? 'error' : warnings.length ? 'warning' : 'ok',
      errors,
      warnings,
      payload: {
        type: 'multiple_choice', skill, difficulty, topicId: topic?.id ?? null, points,
        content: { prompt, responseType: 'single_choice', options },
        answerKey: choiceKey(accepted[0] || ''),
        explanation: get('explanation') || null,
        rubric: null,
      },
    };
  });
  return { missingColumns: [], rows };
}

/** File mẫu tải về (có BOM để Excel mở đúng tiếng Việt). */
export const TEMPLATE_CSV = '\uFEFF' + [
  'question_text,option_a,option_b,option_c,option_d,correct_answer,difficulty,topic,skill,explanation,points',
  '"She _______ to school every day.",walk,walks,walking,walked,B,Easy,Education,reading,"Chủ ngữ số ít, thì hiện tại đơn",1',
  '"What is the main purpose of the talk?","To give directions","To sell tickets","To introduce a tour","To cancel an event",C,Medium,Travel and Transport,listening,,1',
].join('\r\n') + '\r\n';
