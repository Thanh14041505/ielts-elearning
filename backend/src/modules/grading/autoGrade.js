'use strict';
/**
 * Chấm tự động (M8). Các hàm THUẦN: không đụng DB, không đọc đồng hồ, nên test được bằng dữ liệu giả.
 *
 * Quy tắc chấm `normalized_exact` (khớp docs/QUESTION_BANK_DESIGN.md):
 *  - Chuẩn hóa cả đáp án của học viên lẫn đáp án chấp nhận: Unicode NFC, bỏ khoảng trắng thừa (đầu/cuối, và gộp nhiều khoảng trắng thành một),
 *    không phân biệt hoa/thường. KHÔNG bỏ dấu câu và KHÔNG bỏ dấu tiếng Việt/ký tự có dấu (ví dụ "Café" khác "Cafe").
 *  - Đúng khi khớp `answerKey.answer` hoặc bất kỳ phần tử nào của `acceptedAnswers`.
 *  - Đúng = trọn điểm của câu, sai hoặc bỏ trống = 0 (không có điểm một phần ở các dạng này, TRỪ multiple_select).
 *  - multiple_select (M9d): câu trả lời là MẢNG giá trị. Mỗi giá trị đúng được points/N (N = số đáp án đúng); giá trị sai KHÔNG bị trừ điểm
 *    (số lượng được chọn đã bị chặn <= N lúc lưu câu trả lời); thứ tự không quan trọng; chọn lặp một giá trị chỉ tính một lần.
 *    isCorrect chỉ true khi đạt TRỌN điểm (chọn đúng cả N, không chọn sai); điểm một phần vẫn có score > 0 nhưng isCorrect = false.
 *  - matching và short_answer (M9a) dùng đúng cùng quy tắc: matching như trắc nghiệm (so khớp giá trị lựa chọn), short_answer như fill_blank.
 *  - Giới hạn số từ của fill_blank/short_answer là hướng dẫn hiển thị; việc câu vượt giới hạn có bị tính sai hay không được quyết định bởi danh sách
 *    đáp án chấp nhận (mỗi đáp án chấp nhận đã bị kiểm tra không vượt maxWords lúc soạn câu hỏi), nên câu trả lời dài quá sẽ không khớp.
 */
// Danh sách dạng tự chấm / chấm tay lấy từ nguồn duy nhất (questionTypes.js) để không lệch với schema câu hỏi và kiểm tra câu trả lời.
const { AUTO_GRADED_TYPES: AUTO_LIST, MANUAL_GRADED_TYPES: MANUAL_LIST, isMultiSelectType } = require('../questionBank/questionTypes');
const AUTO_GRADED_TYPES = new Set(AUTO_LIST);
const MANUAL_GRADED_TYPES = new Set(MANUAL_LIST);

const normalize = (v) => String(v).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
// Điểm có tối đa 2 chữ số thập phân (cột DECIMAL(6,2)); làm tròn để tổng nhiều câu không bị sai số dấu phẩy động.
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Chấm một câu. item: { type, points, answerKey }, value: câu trả lời đã lưu (chuỗi) hoặc null/undefined.
 * Trả { auto, needsTeacher, isCorrect, score }:
 *  - dạng tự chấm            => auto=true, needsTeacher=false, isCorrect đúng/sai, score = points hoặc 0;
 *  - dạng chấm tay CÓ bài    => auto=false, needsTeacher=true, isCorrect=null, score=null (chờ giáo viên chấm theo rubric, M9b);
 *  - dạng chấm tay BỎ TRỐNG  => auto=true, needsTeacher=false, isCorrect=null, score=0: không có gì để giáo viên chấm nên 0 điểm
 *    ngay, và KHÔNG chặn việc công bố kết quả `after_grading` (nếu không, một bài trắng sẽ làm lượt chờ chấm mãi);
 *  - dạng không biết         => coi như cần giáo viên (an toàn: không tự cho điểm khi chưa ai quyết định cách chấm).
 */
function gradeMultiSelect(item, value) {
  const key = item.answerKey ?? {};
  const correct = new Set((key.answers ?? []).map(normalize));
  const picked = Array.isArray(value) ? [...new Set(value.map(normalize))] : [];
  // Chọn QUÁ N (không thể xảy ra qua API vì autosave đã chặn, nhưng dữ liệu có thể bị sửa tay): không tính điểm, để quy tắc "chọn tối đa N" đúng cả ở bước chấm.
  if (picked.length === 0 || correct.size === 0 || picked.length > correct.size) return { auto: true, needsTeacher: false, isCorrect: false, score: 0 };
  const hits = picked.filter((v) => correct.has(v)).length;
  const full = hits === correct.size && picked.length === hits; // chọn đúng cả N và không chọn gì sai
  // points/N cho mỗi đáp án đúng; làm tròn 2 chữ số một lần ở cuối để không cộng dồn sai số.
  return { auto: true, needsTeacher: false, isCorrect: full, score: full ? round2(Number(item.points)) : round2((Number(item.points) * hits) / correct.size) };
}

function gradeAnswer(item, value) {
  if (isMultiSelectType(item.type)) return gradeMultiSelect(item, value);
  const hasAnswer = value !== null && value !== undefined && normalize(value) !== '';
  if (MANUAL_GRADED_TYPES.has(item.type)) {
    return hasAnswer ? { auto: false, needsTeacher: true, isCorrect: null, score: null } : { auto: true, needsTeacher: false, isCorrect: null, score: 0 };
  }
  if (!AUTO_GRADED_TYPES.has(item.type)) return { auto: false, needsTeacher: true, isCorrect: null, score: null };
  const answered = hasAnswer;
  if (!answered) return { auto: true, needsTeacher: false, isCorrect: false, score: 0 };
  const key = item.answerKey ?? {};
  const accepted = new Set([key.answer, ...(key.acceptedAnswers ?? [])].filter((a) => a !== undefined && a !== null).map(normalize));
  const isCorrect = accepted.has(normalize(value));
  return { auto: true, needsTeacher: false, isCorrect, score: isCorrect ? round2(Number(item.points)) : 0 };
}

/**
 * Chấm cả lượt. items: [{ assessmentQuestionId, type, points, answerKey }]; answers: Map<assessmentQuestionId, giá trị>.
 * Trả điểm tự chấm, tổng điểm tối đa và trạng thái chấm của lượt:
 *  - 'not_required': mọi câu đều tự chấm xong (không cần giáo viên);
 *  - 'pending': có câu cần giáo viên chấm (M9b); khi đó `totalScore` mới chỉ gồm phần tự chấm (chưa có phần giáo viên).
 *    Khi giáo viên chấm xong từng câu, repository tính lại tổng và đổi sang 'partial' rồi 'completed' (xem attemptRepository.saveGrade).
 */
function gradeAttempt({ items, answers }) {
  const perQuestion = [];
  let objective = 0; let max = 0; let needsTeacher = false;
  for (const item of items) {
    const points = round2(Number(item.points));
    max += points;
    const g = gradeAnswer(item, answers.get(item.assessmentQuestionId));
    if (g.auto) objective += g.score;
    if (g.needsTeacher) needsTeacher = true;
    perQuestion.push({ assessmentQuestionId: item.assessmentQuestionId, ...g });
  }
  const objectiveScore = round2(objective);
  return { perQuestion, objectiveScore, totalScore: objectiveScore, maxScore: round2(max), gradingStatus: needsTeacher ? 'pending' : 'not_required' };
}

module.exports = { gradeAnswer, gradeAttempt, normalize, AUTO_GRADED_TYPES, MANUAL_GRADED_TYPES };
