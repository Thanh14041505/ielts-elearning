'use strict';
/** M8: hàm chấm thuần và bảng chân trị công bố kết quả (không cần API). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { gradeAnswer, gradeAttempt, normalize } = require('../src/modules/grading/autoGrade');
const { resultReleaseState } = require('../src/modules/attempt/release');

const key = (answer, accepted = [answer]) => ({ answer, acceptedAnswers: accepted, gradingMethod: 'normalized_exact' });
const item = (type, points, answerKey) => ({ type, points, answerKey });

test('Chuẩn hóa: khoảng trắng thừa, hoa/thường, Unicode NFC; KHÔNG bỏ dấu câu hay dấu tiếng Việt', () => {
  assert.equal(normalize('  Kuala \t  LUMPUR\n'), 'kuala lumpur');
  assert.equal(normalize('Caf\u00e9'), normalize('Cafe\u0301'), 'NFC: é dựng sẵn = e + dấu rời');
  assert.notEqual(normalize('Café'), normalize('Cafe'), 'không bỏ dấu');
  assert.notEqual(normalize('Hà Nội'), normalize('Ha Noi'));
  assert.notEqual(normalize('U.S.A.'), normalize('USA'), 'không bỏ dấu câu');
});

test('Chấm một câu: đúng = trọn điểm; sai/bỏ trống = 0; chấp nhận mọi đáp án trong acceptedAnswers', () => {
  const mc = item('multiple_choice', 1, key('B'));
  assert.deepEqual(gradeAnswer(mc, 'B'), { auto: true, needsTeacher: false, isCorrect: true, score: 1 });
  assert.deepEqual(gradeAnswer(mc, 'A'), { auto: true, needsTeacher: false, isCorrect: false, score: 0 });
  assert.deepEqual(gradeAnswer(mc, null), { auto: true, needsTeacher: false, isCorrect: false, score: 0 });
  assert.deepEqual(gradeAnswer(mc, undefined), { auto: true, needsTeacher: false, isCorrect: false, score: 0 });
  assert.deepEqual(gradeAnswer(mc, '   '), { auto: true, needsTeacher: false, isCorrect: false, score: 0 }, 'chỉ có khoảng trắng = bỏ trống');
  const f = item('fill_blank', 2.5, key('Kuala Lumpur', ['Kuala Lumpur', 'KL']));
  assert.equal(gradeAnswer(f, ' kl ').score, 2.5);
  assert.equal(gradeAnswer(f, 'kuala   lumpur').isCorrect, true);
  assert.equal(gradeAnswer(f, 'Kuala').isCorrect, false, 'khớp từng phần không được tính');
  assert.equal(gradeAnswer(f, 'Kuala Lumpur city').isCorrect, false, 'vượt số từ => không khớp đáp án nào');
  // answer luôn được chấp nhận kể cả khi acceptedAnswers (dữ liệu lỗi) thiếu nó
  assert.equal(gradeAnswer(item('true_false_not_given', 1, { answer: 'NOT GIVEN', acceptedAnswers: [] }), 'not given').isCorrect, true);
  assert.equal(gradeAnswer(item('multiple_choice', 1, { answer: 'B' }), 'B').isCorrect, true, 'thiếu acceptedAnswers vẫn chấm được');
});

test('Bỏ trống KHÔNG BAO GIỜ được chấm đúng, kể cả khi đáp án đúng là chữ "null"/"undefined" (không để String(null) khớp nhầm)', () => {
  for (const word of ['null', 'undefined', 'NULL', 'None']) {
    const f = item('fill_blank', 1, key(word));
    assert.equal(gradeAnswer(f, null).isCorrect, false, `null vs đáp án "${word}"`);
    assert.equal(gradeAnswer(f, undefined).isCorrect, false, `undefined vs đáp án "${word}"`);
    assert.equal(gradeAnswer(f, '').isCorrect, false);
    assert.equal(gradeAnswer(f, word).isCorrect, true, 'còn gõ đúng chữ đó thì vẫn đúng');
  }
});

test('Dạng chấm tay (essay): có bài => chờ giáo viên (không có điểm); bỏ trống => 0 điểm ngay, không chờ ai; dạng lạ => chờ giáo viên', () => {
  assert.deepEqual(gradeAnswer(item('essay', 9, null), 'my essay'), { auto: false, needsTeacher: true, isCorrect: null, score: null });
  for (const blank of [null, undefined, '', '   \n\t ']) {
    assert.deepEqual(gradeAnswer(item('essay', 9, null), blank), { auto: true, needsTeacher: false, isCorrect: null, score: 0 }, `bỏ trống: ${JSON.stringify(blank)}`);
  }
  assert.deepEqual(gradeAnswer(item('file_submission', 5, null), 'x'), { auto: false, needsTeacher: true, isCorrect: null, score: null }, 'dạng chưa biết: không tự cho điểm');
});

test('Chấm cả lượt: tổng điểm, điểm tối đa (làm tròn 2 chữ số, không sai số dấu phẩy động), trạng thái chấm', () => {
  const items = [
    { assessmentQuestionId: 1, ...item('multiple_choice', 0.1, key('A')) },
    { assessmentQuestionId: 2, ...item('multiple_choice', 0.2, key('A')) },
    { assessmentQuestionId: 3, ...item('fill_blank', 1, key('x')) },
  ];
  const r = gradeAttempt({ items, answers: new Map([[1, 'A'], [2, 'A']]) });
  assert.equal(r.objectiveScore, 0.3, '0.1 + 0.2 phải ra đúng 0.3');
  assert.equal(r.maxScore, 1.3);
  assert.equal(r.totalScore, 0.3);
  assert.equal(r.gradingStatus, 'not_required');
  assert.deepEqual(r.perQuestion.map((q) => [q.assessmentQuestionId, q.isCorrect, q.score]), [[1, true, 0.1], [2, true, 0.2], [3, false, 0]]);
  const empty = gradeAttempt({ items: [], answers: new Map() });
  assert.deepEqual([empty.totalScore, empty.maxScore, empty.gradingStatus], [0, 0, 'not_required']);
  const withEssay = gradeAttempt({ items: [...items, { assessmentQuestionId: 4, ...item('essay', 5, null) }], answers: new Map([[4, 'a real essay']]) });
  assert.equal(withEssay.gradingStatus, 'pending', 'có bài essay chờ giáo viên chấm => pending'); assert.equal(withEssay.maxScore, 6.3);
  assert.equal(withEssay.totalScore, 0, 'điểm tạm thời chỉ gồm phần tự chấm');
  const blankEssay = gradeAttempt({ items: [...items, { assessmentQuestionId: 4, ...item('essay', 5, null) }], answers: new Map([[4, '   ']]) });
  assert.equal(blankEssay.gradingStatus, 'not_required', 'essay bỏ trống không chặn việc công bố after_grading');
});

// ---- Bảng chân trị công bố ----
const T = new Date('2026-12-01T10:00:00Z');
const att = (o = {}) => ({ status: 'submitted', totalScore: 5, gradingStatus: 'not_required', ...o });
const asm = (o = {}) => ({ releasePolicy: 'after_submit', resultsReleased: false, closesAt: null, ...o });
const state = (assessment, attempt, at = T) => { const s = resultReleaseState({ assessment, attempt, at }); return [s.released, s.reason]; };

test('Công bố kết quả: bảng chân trị theo releasePolicy', () => {
  const close = new Date('2026-12-01T12:00:00Z');
  // Lượt chưa chốt: không bao giờ công bố, kể cả khi giáo viên đã bật resultsReleased
  assert.deepEqual(state(asm(), att({ status: 'in_progress' })), [false, 'not_submitted']);
  assert.deepEqual(state(asm({ resultsReleased: true }), att({ status: 'in_progress' })), [false, 'not_submitted']);
  // after_submit
  assert.deepEqual(state(asm(), att()), [true, 'after_submit']);
  assert.deepEqual(state(asm(), att({ status: 'auto_submitted' })), [true, 'after_submit']);
  // after_grading: chỉ khi chấm xong (not_required hoặc completed)
  assert.deepEqual(state(asm({ releasePolicy: 'after_grading' }), att()), [true, 'after_grading']);
  assert.deepEqual(state(asm({ releasePolicy: 'after_grading' }), att({ gradingStatus: 'completed', status: 'graded' })), [true, 'after_grading']);
  assert.deepEqual(state(asm({ releasePolicy: 'after_grading' }), att({ gradingStatus: 'pending' })), [false, 'waiting_for_grading']);
  assert.deepEqual(state(asm({ releasePolicy: 'after_grading' }), att({ gradingStatus: 'partial' })), [false, 'waiting_for_grading']);
  // after_close: đúng ranh giới closesAt (>=); không có closesAt thì không bao giờ tự mở
  const ac = asm({ releasePolicy: 'after_close', closesAt: close });
  assert.deepEqual(state(ac, att(), new Date(close.getTime() - 1)), [false, 'waiting_for_close']);
  assert.deepEqual(state(ac, att(), close), [true, 'after_close']);
  assert.equal(resultReleaseState({ assessment: ac, attempt: att(), at: T }).releasesAt.toISOString(), close.toISOString());
  assert.deepEqual(state(asm({ releasePolicy: 'after_close', closesAt: null }), att()), [false, 'no_close_time']);
  // manual: chỉ khi resultsReleased
  assert.deepEqual(state(asm({ releasePolicy: 'manual' }), att()), [false, 'waiting_for_teacher']);
  assert.deepEqual(state(asm({ releasePolicy: 'manual', resultsReleased: true }), att()), [true, 'released_by_teacher']);
  // resultsReleased công bố sớm cho mọi chính sách
  assert.deepEqual(state(asm({ releasePolicy: 'after_close', closesAt: close, resultsReleased: true }), att()), [true, 'released_by_teacher']);
  assert.deepEqual(state(asm({ releasePolicy: 'after_grading', resultsReleased: true }), att({ gradingStatus: 'pending' })), [true, 'released_by_teacher']);
  // Chưa có điểm => chưa có gì để công bố; chính sách lạ => đóng
  assert.deepEqual(state(asm(), att({ totalScore: null })), [false, 'not_graded']);
  assert.deepEqual(state(asm({ releasePolicy: 'whatever' }), att()), [false, 'unknown_policy']);
});
