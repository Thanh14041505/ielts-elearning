'use strict';
/** M9b: rubric chấm tay (hàm thuần): kiểm tra điểm theo tiêu chí và công thức điểm câu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { WRITING_RUBRIC, defaultRubricFor, validateRubricScores, computeManualScore } = require('../src/modules/grading/rubrics');

const rubric = defaultRubricFor('essay');
const scores = (a, b, c, d) => ({ task_response: a, coherence_cohesion: b, lexical_resource: c, grammatical_range_accuracy: d });

test('Rubric Writing mặc định: 4 tiêu chí IELTS, thang 0-9 bước 0,5; bản sao độc lập với hằng số', () => {
  assert.deepEqual(rubric.criteria.map((c) => c.key), ['task_response', 'coherence_cohesion', 'lexical_resource', 'grammatical_range_accuracy']);
  assert.deepEqual(rubric.scale, { min: 0, max: 9, step: 0.5 });
  rubric.criteria[0].label = 'đã bị sửa';
  assert.notEqual(WRITING_RUBRIC.criteria[0].label, 'đã bị sửa', 'sửa bản sao không được làm đổi hằng số dùng chung');
  assert.equal(defaultRubricFor('multiple_choice'), null, 'dạng không chấm tay thì không có rubric');
  assert.ok(Object.isFrozen(WRITING_RUBRIC) && Object.isFrozen(WRITING_RUBRIC.criteria));
});

test('Điểm theo tiêu chí hợp lệ: biên 0 và 9, bước 0,5; trả theo đúng thứ tự tiêu chí', () => {
  const r = validateRubricScores(defaultRubricFor('essay'), { grammatical_range_accuracy: 9, task_response: 0, lexical_resource: 4.5, coherence_cohesion: 6.5 });
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.scores), ['task_response', 'coherence_cohesion', 'lexical_resource', 'grammatical_range_accuracy']);
});

test('Điểm theo tiêu chí sai bị từ chối đúng chỗ: thiếu, thừa, ngoài thang, sai bước, sai kiểu', () => {
  const R = defaultRubricFor('essay');
  const bad = (input, field, fragment) => {
    const r = validateRubricScores(R, input);
    assert.equal(r.ok, false, JSON.stringify(input));
    const hit = r.issues.find((i) => i.field === field);
    assert.ok(hit, `${field} phải bị báo: ${JSON.stringify(r.issues)}`);
    assert.ok(hit.message.includes(fragment), hit.message);
  };
  bad({ task_response: 6, coherence_cohesion: 6, lexical_resource: 6 }, 'rubricScores.grammatical_range_accuracy', 'required');
  bad({ ...scores(6, 6, 6, 6), pronunciation: 6 }, 'rubricScores.pronunciation', 'Unknown criterion');
  bad(scores(9.5, 6, 6, 6), 'rubricScores.task_response', 'between 0 and 9');
  bad(scores(6, -0.5, 6, 6), 'rubricScores.coherence_cohesion', 'between 0 and 9');
  bad(scores(6, 6, 6.25, 6), 'rubricScores.lexical_resource', 'multiple of 0.5');
  bad(scores(6, 6, 6, 6.1), 'rubricScores.grammatical_range_accuracy', 'multiple of 0.5');
  bad(scores('6', 6, 6, 6), 'rubricScores.task_response', 'must be a number');
  bad(scores(NaN, 6, 6, 6), 'rubricScores.task_response', 'must be a number');
  bad(scores(Infinity, 6, 6, 6), 'rubricScores.task_response', 'must be a number');
  bad(scores(null, 6, 6, 6), 'rubricScores.task_response', 'must be a number');
  for (const nonObject of [null, 'x', 5, [], undefined]) assert.equal(validateRubricScores(R, nonObject).ok, false, `không phải object: ${JSON.stringify(nonObject)}`);
});

test('Điểm câu = trung bình tiêu chí quy theo points (2 chữ số thập phân, không làm tròn kiểu band)', () => {
  assert.equal(computeManualScore(rubric, scores(7, 6, 6.5, 7), 9), 6.63, '(7+6+6.5+7)/4 = 6.625 -> 6.63, KHÔNG làm tròn về 6.5');
  assert.equal(computeManualScore(rubric, scores(7, 6.5, 6.5, 7), 9), 6.75);
  assert.equal(computeManualScore(rubric, scores(7, 6.5, 6.5, 7), 18), 13.5, 'points 18 (Task 2 tính gấp đôi)');
  assert.equal(computeManualScore(rubric, scores(9, 9, 9, 9), 9), 9);
  assert.equal(computeManualScore(rubric, scores(0, 0, 0, 0), 9), 0);
  assert.equal(computeManualScore(rubric, scores(4.5, 4.5, 4.5, 4.5), 1), 0.5, 'points 1: chỉ là tỉ lệ');
  assert.equal(computeManualScore(rubric, scores(5, 5, 5, 5.5), 9), 5.13, '5.125 -> 5.13');
});
