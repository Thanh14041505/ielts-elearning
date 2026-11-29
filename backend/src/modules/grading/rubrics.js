'use strict';
/**
 * Rubric chấm tay (M9b): các tiêu chí giáo viên chấm cho câu Writing (essay) và sau này Speaking (file_submission).
 *
 * Ý ĐỒ THIẾT KẾ (đã chốt với người dùng):
 *  - Rubric Writing = 4 tiêu chí của IELTS, mỗi tiêu chí chấm 0-9, bước 0,5 (giáo viên quen thang này).
 *  - Điểm của câu = TRUNG BÌNH 4 tiêu chí, quy theo `points` của câu: score = (trung bình / 9) * points. Với points mặc định 9 thì
 *    điểm câu chính là trung bình tiêu chí. KHÔNG làm tròn kiểu band (.25 -> .5): giữ 2 chữ số thập phân, và hệ thống gọi đó là
 *    "điểm giáo viên chấm", không gọi là band (chưa có bảng quy đổi chính thức đã xác minh).
 *  - Rubric được LƯU KÈM câu hỏi (cột rubric_json) rồi được sao vào snapshot của đề lúc publish. Chấm và chấm lại luôn dùng rubric trong
 *    snapshot, nên dù sau này đổi rubric mặc định thì bài đã có vẫn chấm theo đúng bộ tiêu chí lúc ra đề.
 *  - Hàm ở đây là hàm THUẦN (không đụng DB/đồng hồ) để test kỹ bằng dữ liệu giả.
 */
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Thang điểm dùng chung cho mọi tiêu chí (IELTS band: 0-9, bước 0,5).
const IELTS_SCALE = Object.freeze({ min: 0, max: 9, step: 0.5 });

const WRITING_RUBRIC = Object.freeze({
  version: 1,
  scale: IELTS_SCALE,
  criteria: Object.freeze([
    Object.freeze({ key: 'task_response', label: 'Task Achievement / Response' }),
    Object.freeze({ key: 'coherence_cohesion', label: 'Coherence and Cohesion' }),
    Object.freeze({ key: 'lexical_resource', label: 'Lexical Resource' }),
    Object.freeze({ key: 'grammatical_range_accuracy', label: 'Grammatical Range and Accuracy' }),
  ]),
});

// Rubric Speaking (M9c): 4 tiêu chí IELTS Speaking, cùng thang 0-9 bước 0,5 và cùng công thức điểm như Writing
// (để giáo viên chấm cả hai kỹ năng theo một cách quen thuộc, và để toàn bộ cơ chế chấm tay dùng chung không rẽ nhánh theo kỹ năng).
const SPEAKING_RUBRIC = Object.freeze({
  version: 1,
  scale: IELTS_SCALE,
  criteria: Object.freeze([
    Object.freeze({ key: 'fluency_coherence', label: 'Fluency and Coherence' }),
    Object.freeze({ key: 'lexical_resource', label: 'Lexical Resource' }),
    Object.freeze({ key: 'grammatical_range_accuracy', label: 'Grammatical Range and Accuracy' }),
    Object.freeze({ key: 'pronunciation', label: 'Pronunciation' }),
  ]),
});

// Bản sao SÂU để lưu vào câu hỏi (tránh để object đóng băng dùng chung bị sửa nhầm, và JSON lưu độc lập với hằng số).
const clone = (o) => JSON.parse(JSON.stringify(o));
// Mỗi dạng chấm tay có rubric mặc định riêng: essay (Writing) và file_submission (Speaking). Dạng khác không có rubric.
const defaultRubricFor = (type) => (type === 'essay' ? clone(WRITING_RUBRIC) : type === 'file_submission' ? clone(SPEAKING_RUBRIC) : null);

const isMultipleOf = (value, step) => Math.abs(value / step - Math.round(value / step)) < 1e-9;

/**
 * Kiểm tra điểm theo tiêu chí do giáo viên nhập.
 *  - Phải có ĐÚNG các tiêu chí của rubric (thiếu hay thừa tiêu chí đều bị từ chối, vì thiếu sẽ làm điểm trung bình sai âm thầm).
 *  - Mỗi điểm là số hữu hạn trong [min, max] và là bội của `step`.
 * Trả { ok: true, scores } (theo đúng thứ tự tiêu chí của rubric) hoặc { ok: false, issues: [{ field, message }] }.
 */
function validateRubricScores(rubric, input) {
  const issues = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, issues: [{ field: 'rubricScores', message: 'rubricScores must be an object.' }] };
  const { min, max, step } = rubric.scale;
  const keys = rubric.criteria.map((c) => c.key);
  for (const k of Object.keys(input)) if (!keys.includes(k)) issues.push({ field: `rubricScores.${k}`, message: `Unknown criterion. Expected: ${keys.join(', ')}.` });
  const scores = {};
  for (const k of keys) {
    const v = input[k];
    if (v === undefined) { issues.push({ field: `rubricScores.${k}`, message: 'Score is required for every criterion.' }); continue; }
    if (typeof v !== 'number' || !Number.isFinite(v)) { issues.push({ field: `rubricScores.${k}`, message: 'Score must be a number.' }); continue; }
    if (v < min || v > max) { issues.push({ field: `rubricScores.${k}`, message: `Score must be between ${min} and ${max}.` }); continue; }
    if (!isMultipleOf(v, step)) { issues.push({ field: `rubricScores.${k}`, message: `Score must be a multiple of ${step}.` }); continue; }
    scores[k] = v;
  }
  return issues.length ? { ok: false, issues } : { ok: true, scores };
}

/** Điểm câu = (trung bình các tiêu chí / điểm tối đa của thang) * points của câu, 2 chữ số thập phân. */
function computeManualScore(rubric, scores, points) {
  const values = rubric.criteria.map((c) => scores[c.key]);
  const average = values.reduce((s, v) => s + v, 0) / values.length;
  return round2((average / rubric.scale.max) * Number(points));
}

module.exports = { WRITING_RUBRIC, SPEAKING_RUBRIC, IELTS_SCALE, defaultRubricFor, validateRubricScores, computeManualScore };
