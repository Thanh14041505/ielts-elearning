'use strict';
/**
 * Khi nào học viên được xem KẾT QUẢ (điểm, đúng/sai, đáp án, giải thích) của một lượt. ĐÃ CHỐT (PRD 13.1 mục 7):
 *  - after_submit : ngay sau khi lượt được chốt (nộp tay hoặc tự chốt);
 *  - after_grading: khi chấm xong (lượt chỉ có câu tự chấm thì xong ngay khi chốt; có câu giáo viên chấm thì chờ giáo viên, M9);
 *  - after_close  : từ đúng thời điểm `closesAt` của đề (đề không có `closesAt` thì KHÔNG BAO GIỜ tự công bố: chọn `manual` thay vì để mở âm thầm);
 *  - manual       : chỉ khi giáo viên/Admin đặt `resultsReleased = true`.
 * Ngoài ra `resultsReleased = true` công bố sớm cho MỌI chính sách (giáo viên chủ động mở).
 * Lượt chưa chốt (đang làm) không bao giờ được công bố. Mặc định đóng (fail-closed): chính sách lạ => chưa công bố.
 * Hàm thuần để test bằng bảng chân trị.
 */
const FINISHED = new Set(['submitted', 'auto_submitted', 'graded']);

function resultReleaseState({ assessment, attempt, at }) {
  if (!FINISHED.has(attempt.status)) return { released: false, reason: 'not_submitted', releasesAt: null };
  // Lượt chưa có điểm (chưa được chấm) không có gì để công bố.
  if (attempt.totalScore === null || attempt.totalScore === undefined) return { released: false, reason: 'not_graded', releasesAt: null };
  if (assessment.resultsReleased) return { released: true, reason: 'released_by_teacher', releasesAt: null };
  switch (assessment.releasePolicy) {
    case 'after_submit':
      return { released: true, reason: 'after_submit', releasesAt: null };
    case 'after_grading':
      return ['not_required', 'completed'].includes(attempt.gradingStatus)
        ? { released: true, reason: 'after_grading', releasesAt: null }
        : { released: false, reason: 'waiting_for_grading', releasesAt: null };
    case 'after_close': {
      if (!assessment.closesAt) return { released: false, reason: 'no_close_time', releasesAt: null };
      const closes = new Date(assessment.closesAt);
      return at.getTime() >= closes.getTime()
        ? { released: true, reason: 'after_close', releasesAt: null }
        : { released: false, reason: 'waiting_for_close', releasesAt: closes };
    }
    case 'manual':
      return { released: false, reason: 'waiting_for_teacher', releasesAt: null };
    default:
      return { released: false, reason: 'unknown_policy', releasesAt: null };
  }
}

module.exports = { resultReleaseState };
