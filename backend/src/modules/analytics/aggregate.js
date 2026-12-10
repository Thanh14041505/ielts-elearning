'use strict';
/**
 * Các hàm THUẦN tính thống kê (M10). Không đụng DB, nhận dữ liệu thô từ analyticsRepository rồi tính.
 *
 * Vì sao tính ở đây mà không viết hết bằng SQL?
 *  - Quy tắc "lượt nào được tính", "lượt tốt nhất" nằm ở MỘT chỗ duy nhất, bản MySQL và bản giả lập cho CÙNG kết quả
 *    (bản giả lập chỉ cần trả dữ liệu thô, không phải mô phỏng lại SQL GROUP BY phức tạp).
 *  - Test được bằng bảng dữ liệu nhỏ, không cần dựng cả hệ thống.
 *
 * QUY TẮC ĐÃ CHỐT (PRD 13.2):
 *  1. Chỉ dùng dữ liệu thật; chỉ điểm thô và %, KHÔNG quy đổi band.
 *  2. Chỉ tính lượt ĐÃ CHẤM XONG: đã chốt (submitted/auto_submitted/graded) và grading_status ∈ {not_required, completed}.
 *     Lượt còn câu chờ chấm (pending/partial) KHÔNG vào trung bình, chỉ đếm riêng ở `pendingGradingCount`.
 *  3. Học viên có nhiều lượt ở một đề: lấy lượt TỐT NHẤT theo % (hòa thì lấy lượt mới hơn), kèm số lượt và lượt mới nhất.
 *  4. Học viên chỉ thấy số liệu từ lượt ĐÃ CÔNG BỐ (theo releasePolicy) — xem `isVisibleToStudent`.
 */
const { resultReleaseState } = require('../attempt/release');

const FINISHED = new Set(['submitted', 'auto_submitted', 'graded']);
const GRADED_OK = new Set(['not_required', 'completed']);

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
// % = điểm / tối đa; tối đa 0 (đề không có điểm) thì không có %, tránh chia 0.
const percentOf = (score, max) => (max > 0 ? round1((Number(score) / Number(max)) * 100) : null);

const isFinished = (a) => FINISHED.has(a.status);
// Lượt "tính được" = đã chốt + chấm xong + có điểm + có điểm tối đa > 0.
const isCountable = (a) => isFinished(a) && GRADED_OK.has(a.gradingStatus) && a.totalScore !== null && a.totalScore !== undefined && Number(a.maxScore) > 0;
// Lượt đã chốt nhưng còn câu chờ giáo viên chấm.
const isPendingGrading = (a) => isFinished(a) && ['pending', 'partial'].includes(a.gradingStatus);

/**
 * Lượt mà HỌC VIÊN được phép thấy trong thống kê: phải tính được VÀ đã được công bố theo chính sách của đề.
 * Dùng lại đúng `resultReleaseState` của M8 để thống kê không bao giờ "lộ sớm" hơn trang kết quả.
 */
function isVisibleToStudent(attempt, assessment, at) {
  if (!isCountable(attempt)) return false;
  return resultReleaseState({ assessment, attempt, at }).released;
}

/**
 * Nhóm lượt theo (học viên, đề) và chọn lượt tốt nhất.
 * Đầu vào: mảng lượt đã lọc (thường là các lượt tính được). Mỗi lượt cần: studentId, assessmentId, attemptId, attemptNo, totalScore, maxScore, submittedAt.
 * Trả về Map key `${studentId}:${assessmentId}` -> { best, latest, attemptCount }.
 */
function pickBestPerStudentAssessment(attempts) {
  const groups = new Map();
  for (const a of attempts) {
    const key = `${a.studentId}:${a.assessmentId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  const out = new Map();
  for (const [key, list] of groups) {
    // Hòa % thì lượt có attemptNo lớn hơn (mới hơn) thắng: phản ánh tiến bộ gần nhất.
    const best = list.reduce((b, x) => {
      const px = percentOf(x.totalScore, x.maxScore); const pb = percentOf(b.totalScore, b.maxScore);
      return px > pb || (px === pb && x.attemptNo > b.attemptNo) ? x : b;
    });
    const latest = list.reduce((l, x) => (x.attemptNo > l.attemptNo ? x : l));
    out.set(key, { best, latest, attemptCount: list.length });
  }
  return out;
}

const average = (nums) => (nums.length ? round1(nums.reduce((s, n) => s + n, 0) / nums.length) : null);

/**
 * Gộp điểm theo kỹ năng từ các dòng { skillCode, score, max }: % = tổng điểm / tổng điểm tối đa (trọng số theo điểm,
 * không phải trung bình cộng của các %). Kỹ năng không có dữ liệu thì không xuất hiện.
 */
function mergeSkillRows(rows) {
  const by = new Map();
  for (const r of rows) {
    const cur = by.get(r.skillCode) ?? { skillCode: r.skillCode, score: 0, max: 0, attemptCount: 0 };
    cur.score += Number(r.score); cur.max += Number(r.max); cur.attemptCount += Number(r.attemptCount ?? 1);
    by.set(r.skillCode, cur);
  }
  const ORDER = ['listening', 'reading', 'writing', 'speaking'];
  return [...by.values()]
    .sort((a, b) => ORDER.indexOf(a.skillCode) - ORDER.indexOf(b.skillCode))
    .map((s) => ({ skillCode: s.skillCode, percentage: percentOf(s.score, s.max), rawScore: round2(s.score), maxScore: round2(s.max), attemptCount: s.attemptCount }));
}

// Các khoảng điểm (%) của biểu đồ phân bố. Khoảng cuối gồm cả 100%.
const SCORE_BANDS = [
  { label: '<50%', min: 0, max: 50 }, { label: '50-64%', min: 50, max: 65 },
  { label: '65-79%', min: 65, max: 80 }, { label: '80-100%', min: 80, max: 100.0001 },
];
/** Đếm số phần tử theo khoảng điểm; `percents` là các % (null bị bỏ qua). Luôn trả đủ mọi khoảng, kể cả khoảng 0. */
const scoreBands = (percents) => SCORE_BANDS.map((b) => ({
  label: b.label, min: b.min, max: Math.min(b.max, 100), count: percents.filter((p) => p !== null && p !== undefined && p >= b.min && p < b.max).length,
}));

/**
 * Trạng thái nộp của MỘT học viên với MỘT bài tập (LESSON-05). Hạn nộp = `closesAt` của đề `assignment`.
 *  submitted   : có ít nhất một lượt đã chốt;
 *  in_progress : đang làm dở (chưa chốt);
 *  overdue     : chưa nộp/chưa làm và đã quá hạn;
 *  not_started : chưa làm và còn hạn (hoặc không có hạn).
 * Lượt chốt tự động lúc hết giờ vẫn tính là đã nộp (có bài để chấm).
 */
function submissionState(attemptsOfStudent, assessment, at) {
  if (attemptsOfStudent.some(isFinished)) return 'submitted';
  if (attemptsOfStudent.some((a) => a.status === 'in_progress')) {
    // Đang làm nhưng đã quá hạn đề: chưa ai chốt, coi là quá hạn (lệnh quét sẽ chốt sau).
    return assessment.closesAt && at.getTime() > new Date(assessment.closesAt).getTime() ? 'overdue' : 'in_progress';
  }
  return assessment.closesAt && at.getTime() > new Date(assessment.closesAt).getTime() ? 'overdue' : 'not_started';
}

module.exports = {
  FINISHED, round1, round2, percentOf, average, isFinished, isCountable, isPendingGrading, isVisibleToStudent,
  pickBestPerStudentAssessment, mergeSkillRows, submissionState, scoreBands,
};
