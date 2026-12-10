/**
 * Chấm tự động các câu khách quan (PRD GRADE-01) — bản mô phỏng phía FE cho dữ liệu giả.
 * Khi có backend, VIỆC CHẤM LÀ CỦA SERVER; file này để Thanh đối chiếu quy tắc và để FE test.
 *
 * Định dạng `answer` (câu trả lời học viên) theo `content.responseType`:
 *  single_choice (multiple_choice, true_false_not_given)  { value: 'B' }  /  { value: 'NOT GIVEN' }
 *  text          (fill_blank, short_answer)               { text: 'seven' }
 *  matching                                               { pairs: { '1': 'B' } }   (chưa chốt với BE)
 *  essay                                                  { text: '...' }           -> giáo viên chấm
 *  file_submission                                        { files: [{ name, size }] } -> giáo viên chấm
 *
 * Cách chấm `normalized_exact` (giống backend): bỏ khoảng trắng thừa, không phân biệt hoa/thường,
 * đúng nếu câu trả lời khớp MỘT trong answerKey.acceptedAnswers.
 */

/** Chuẩn hóa chữ giống normalize() của backend. */
export function normalize(s) {
  return String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export { countWords } from '../../pages/questions/questionTypes';

const round2 = (n) => Math.round(n * 100) / 100;
const matches = (k, given) => String(given ?? '').trim() !== '' && (k.acceptedAnswers || []).some((x) => normalize(x) === normalize(given));

/**
 * Trả về { autoGraded, isCorrect, score } cho một câu.
 *  - Ghép nối nhiều mục: chấm từng mục, điểm chia đều (partial credit).
 *  - Câu chấm tay: autoGraded=false, score=null (chờ giáo viên).
 */
export function gradeAnswer(type, answerKey, answer, points) {
  const p = Number(points) || 0;
  const a = answer || {};
  const k = answerKey || {};
  switch (type) {
    case 'multiple_choice':
    case 'true_false_not_given': {
      const ok = matches(k, a.value);
      return { autoGraded: true, isCorrect: ok, score: ok ? p : 0 };
    }
    case 'fill_blank':
    case 'short_answer': {
      const ok = matches(k, a.text);
      return { autoGraded: true, isCorrect: ok, score: ok ? p : 0 };
    }
    case 'matching': {
      const ids = Object.keys(k.pairs || {});
      if (!ids.length) return { autoGraded: true, isCorrect: false, score: 0 };
      const hits = ids.filter((id) => a.pairs?.[id] && a.pairs[id] === k.pairs[id]).length;
      return { autoGraded: true, isCorrect: hits === ids.length, score: round2((p * hits) / ids.length) };
    }
    default: // essay, file_submission
      return { autoGraded: false, isCorrect: null, score: null };
  }
}

/** Học viên đã trả lời câu này chưa (để tô màu ô điều hướng). */
export function isAnswered(type, answer) {
  const a = answer || {};
  switch (type) {
    case 'multiple_choice':
    case 'true_false_not_given': return !!a.value;
    case 'matching': return Object.values(a.pairs || {}).some(Boolean);
    case 'file_submission': return (a.files || []).length > 0;
    case 'multiple_select': return (a.values || []).length > 0;
    default: return !!String(a.text || '').trim();
  }
}
