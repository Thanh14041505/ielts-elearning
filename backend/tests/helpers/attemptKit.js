'use strict';
/**
 * Bộ dựng dữ liệu dùng chung cho test làm bài (M7) và kết quả (M8): đồng hồ giả, câu hỏi mẫu, đề đã publish, "thế giới" có học viên.
 */
const assert = require('node:assert/strict');
const { buildWorld } = require('./world');

const T0 = new Date('2026-12-01T09:00:00.000Z');
const MIN = 60_000; const SEC = 1000;
const at = (base, ms) => new Date(base.getTime() + ms);
const iso = (d) => d.toISOString();

// Đáp án/giải thích "bí mật": nếu bất kỳ response của học viên chứa chúng thì test lộ đáp án sẽ fail.
const SECRET_EXPLANATION = 'EXPLAIN-SECRET-TEXT';
const SECRET_FILL = 'ZANZIBAR-ANSWER';
const FORBIDDEN_KEYS = ['answerKey', 'acceptedAnswers', 'gradingMethod', 'explanation', 'rubric', 'isCorrect', 'autoScore', 'finalScore', 'objectiveScore', 'correctAnswer'];
function assertNoLeak(body, label = '') {
  const text = JSON.stringify(body);
  for (const k of FORBIDDEN_KEYS) assert.ok(!text.includes(`"${k}"`), `${label} lộ khóa ${k}`);
  assert.ok(!text.includes(SECRET_EXPLANATION), `${label} lộ giải thích`);
  assert.ok(!text.toLowerCase().includes('zanzibar'), `${label} lộ đáp án điền`);
}

// ---- Dữ liệu mẫu ----
const opts = (...vs) => vs.map((v) => ({ value: v, text: `Option ${v}` }));
const mc = (o = {}) => ({
  skillCode: 'reading', type: 'multiple_choice', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'Pick one?', responseType: 'single_choice', options: opts('A', 'B', 'C', 'D') },
  answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, ...o,
});
const tf = (o = {}) => ({
  skillCode: 'reading', type: 'true_false_not_given', difficulty: 'medium', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'The writer agrees?', responseType: 'single_choice', options: opts('TRUE', 'FALSE', 'NOT GIVEN') },
  answerKey: { answer: 'TRUE', acceptedAnswers: ['TRUE'], gradingMethod: 'normalized_exact' }, ...o,
});
const fb = (o = {}) => ({
  skillCode: 'reading', type: 'fill_blank', difficulty: 'easy', status: 'published', explanation: SECRET_EXPLANATION,
  content: { prompt: 'The island is called ______.', responseType: 'text', maxWords: 2 },
  answerKey: { answer: SECRET_FILL, acceptedAnswers: [SECRET_FILL], maxWords: 2, gradingMethod: 'normalized_exact' }, ...o,
});
const mkQ = async (w, body) => (await w.ok(w.call('post', '/questions', w.tokens.teacherA, body))).id;

/**
 * Dựng một đề ĐÃ PUBLISH của lớp A (teacherA): 1 section Reading với 4 câu (mc, mc, tfng, fill_blank).
 * `over` ghi đè field của đề (timeLimitMinutes, opensAt, closesAt, maxAttempts...). Trả id đề và id câu TRONG ĐỀ.
 */
async function mkPublished(w, over = {}, { sectionOver = {}, questions } = {}) {
  const A = w.tokens.teacherA;
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Reading mock', type: 'mock_test', timeLimitMinutes: 30, maxAttempts: 1, ...over }));
  const s = await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading', ...sectionOver }));
  const sid = s.sections.at(-1).id;
  const srcIds = [];
  for (const body of questions ?? [mc(), mc({ content: { ...mc().content, prompt: 'Second pick?' } }), tf(), fb()]) srcIds.push(await mkQ(w, body));
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: srcIds }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const staff = (await w.ok(w.call('get', `/assessments/${a.id}`, A), 200));
  const aq = staff.sections.flatMap((x) => x.questions).map((x) => x.id);
  return { id: a.id, sid, srcIds, aq, staff };
}

async function world() {
  let current = new Date(T0);
  const w = await buildWorld({ clock: () => new Date(current) });
  w.setNow = (d) => { current = new Date(d); };
  w.now = () => new Date(current);
  w.start = (id, who = 'student1') => w.call('post', `/assessments/${id}/attempts`, w.tokens[who]);
  w.getAttempt = (id, who = 'student1') => w.call('get', `/attempts/${id}`, w.tokens[who]);
  w.save = (aid, aq, answer, who = 'student1') => w.call('put', `/attempts/${aid}/answers/${aq}`, w.tokens[who], { answer });
  w.submit = (aid, who = 'student1') => w.call('post', `/attempts/${aid}/submit`, w.tokens[who]);
  return w;
}
const questionsOf = (att) => att.sections.flatMap((s) => s.questions);

module.exports = { T0, MIN, SEC, at, iso, SECRET_EXPLANATION, SECRET_FILL, assertNoLeak, opts, mc, tf, fb, mkQ, mkPublished, world, questionsOf };
