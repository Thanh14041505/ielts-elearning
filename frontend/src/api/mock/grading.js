/**
 * Chấm tự động các câu khách quan (PRD GRADE-01) — bản mô phỏng phía FE cho dữ liệu giả.
 * Khi có backend, VIỆC CHẤM LÀ CỦA SERVER; file này để Thanh đối chiếu quy tắc và để FE test.
 *
 * Định dạng `answer` (câu trả lời học viên) theo từng dạng:
 *  multiple_choice      { selected: ['A'] }
 *  fill_blank           { blanks: { '1': 'seven' } }
 *  true_false_not_given { answer: 'TRUE' | 'FALSE' | 'NOT_GIVEN' }
 *  matching             { pairs: { '1': 'B' } }
 *  short_answer         { text: 'a radio' }
 *  essay                { text: '...' }                 -> giáo viên chấm
 *  file_submission      { files: [{ name, size }] }     -> giáo viên chấm
 */

/** Chuẩn hóa chữ: bỏ khoảng trắng hai đầu, gộp khoảng trắng, (mặc định) không phân biệt hoa/thường. */
export function normalize(s, caseSensitive = false) {
  const t = String(s ?? '').trim().replace(/\s+/g, ' ');
  return caseSensitive ? t : t.toLowerCase();
}

export const countWords = (s) => (String(s ?? '').trim() ? String(s).trim().split(/\s+/).length : 0);

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Trả về { autoGraded, isCorrect, score } cho một câu.
 *  - Câu nhiều ý (điền nhiều chỗ trống, ghép nối nhiều mục): chấm từng ý, điểm chia đều (partial credit).
 *  - Câu chấm tay: autoGraded=false, score=null (chờ giáo viên).
 */
export function gradeAnswer(questionType, answerKey, answer, points) {
  const p = Number(points) || 0;
  const a = answer || {};
  const k = answerKey || {};
  switch (questionType) {
    case 'multiple_choice': {
      const chosen = [...new Set(a.selected || [])].sort();
      const right = [...new Set(k.acceptedOptionIds || [])].sort();
      const ok = chosen.length > 0 && JSON.stringify(chosen) === JSON.stringify(right);
      return { autoGraded: true, isCorrect: ok, score: ok ? p : 0 };
    }
    case 'true_false_not_given': {
      const ok = !!a.answer && a.answer === k.answer;
      return { autoGraded: true, isCorrect: ok, score: ok ? p : 0 };
    }
    case 'short_answer': {
      const ok = (k.accepted || []).some((x) => normalize(x, k.caseSensitive) === normalize(a.text, k.caseSensitive));
      return { autoGraded: true, isCorrect: ok, score: ok ? p : 0 };
    }
    case 'fill_blank': {
      const ids = Object.keys(k.blanks || {});
      if (!ids.length) return { autoGraded: true, isCorrect: false, score: 0 };
      const hits = ids.filter((id) => (k.blanks[id] || []).some((x) => normalize(x, k.caseSensitive) === normalize(a.blanks?.[id], k.caseSensitive))).length;
      return { autoGraded: true, isCorrect: hits === ids.length, score: round2((p * hits) / ids.length) };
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
export function isAnswered(questionType, answer) {
  const a = answer || {};
  switch (questionType) {
    case 'multiple_choice': return (a.selected || []).length > 0;
    case 'true_false_not_given': return !!a.answer;
    case 'fill_blank': return Object.values(a.blanks || {}).some((v) => String(v).trim());
    case 'matching': return Object.values(a.pairs || {}).some(Boolean);
    case 'file_submission': return (a.files || []).length > 0;
    default: return !!String(a.text || '').trim();
  }
}
