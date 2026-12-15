// Kiểm thử tích hợp FE↔BE: gọi ĐÚNG các hàm trong frontend/src/api/services.js (chế độ API thật) vào backend đang chạy.
// Chạy qua `bash run.sh 03-ghep-noi.mjs` (xem README.md cùng thư mục). Mỗi dòng PASS/FAIL là một kiểm tra.
import * as S from '../../frontend/src/api/services.js';
import { setAccessToken } from '../../frontend/src/api/client.js';
import { QUESTION_TYPES, newMatchingSet, typeOptions } from '../../frontend/src/pages/questions/questionTypes.js';
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  -> ' + x}`); };
const step = async (n, fn) => { try { return await fn(); } catch (e) { fails++; console.log(`FAIL  ${n} -> ${e.status || ''} ${e.code || ''} ${e.message} ${JSON.stringify(e.details || '').slice(0, 300)}`); return null; } };
const as = async (email) => { const s = await S.authApi.login(email, 'Sup3r-secret-pass'); setAccessToken(s.accessToken); };

ok('danh sách dạng: real có multiple_select, mock thì không', typeOptions(true).some(([k]) => k === 'multiple_select') && !typeOptions(false).some(([k]) => k === 'multiple_select'));
await as('admin@x.co');
const users = (await S.usersApi.list({ pageSize: 50 })).data; const id = (e) => users.find((u) => u.email === e).id;
const course = await S.coursesApi.create({ code: 'c3', title: 'C3', status: 'published' });
const cls = await S.classesApi.create({ courseId: course.id, code: 'k3', name: 'K3', status: 'active' });
await S.classesApi.assignTeacher(cls.id, id('teacher@x.co')); await S.classesApi.enroll(cls.id, id('student@x.co'));
await as('teacher@x.co');

// --- Form soạn bộ ghép nối: dùng đúng cấu trúc newMatchingSet() mà editor tạo ra
const set = newMatchingSet();
set.title = 'Reading 12 - Matching headings'; set.passageText = 'Paragraph A talks about rivers. Paragraph B talks about trade.';
set.headings = set.headings.map((h, i) => ({ ...h, text: ['Origins of the river', 'A surprising discovery', 'Early trade routes', 'Modern conservation', 'Disputed boundaries'][i] }));
set.items = [{ prompt: 'Paragraph A', answer: 'i' }, { prompt: 'Paragraph B', answer: 'iii' }, { prompt: 'Paragraph C', answer: 'ii' }];
const made = await step('createMatchingSet', () => S.questionsApi.createMatchingSet({ skill: 'reading', topicId: null, difficulty: 'medium', points: 1, explanation: null, status: 'published', ...set }));
ok('bộ ghép nối: 1 nhóm + 3 câu', made?.groupId && made.questionIds.length === 3);
const list = await S.questionsApi.list({ type: 'matching', pageSize: 20 });
ok('3 câu matching trong ngân hàng, content theo BE (options value/text, không items)', list.data.length === 3 && list.data.every((q) => q.content.options.length === 5 && !q.content.items));
const item = await S.questionsApi.get(made.questionIds[1]);
ok('mục B: đáp án iii, vị trí trong nhóm 2', item.answerKey.answer === 'iii' && item.groupPosition === 2);
const upd = await step('sửa một mục như trắc nghiệm', () => S.questionsApi.update(item.id, { ...item, topicId: null, explanation: 'Trade is the key.', content: { ...item.content, prompt: 'Paragraph B (sửa)' }, answerKey: { answer: 'iv', acceptedAnswers: ['iv'], gradingMethod: 'normalized_exact' }, status: 'published' }));
ok('sửa mục: prompt + đáp án mới', upd?.content.prompt === 'Paragraph B (sửa)' && upd.answerKey.answer === 'iv' && upd.explanation === 'Trade is the key.');
const legacy = await (async () => { try { await S.questionsApi.create({ skill: 'reading', type: 'matching', content: { prompt: 'x', items: [{ id: '1', text: 'a' }], options: [{ id: 'A', text: 'b' }] }, answerKey: { pairs: { 1: 'A' } } }); return null; } catch (e) { return e; } })();
ok('matching kiểu mock bị từ chối rõ ràng', legacy?.status === 422);
const bad = await (async () => { try { await S.questionsApi.createMatchingSet({ skill: 'reading', status: 'draft', ...set, items: [{ prompt: 'A', answer: 'zzz' }] }); return null; } catch (e) { return e; } })();
ok('đáp án ngoài danh sách tiêu đề: 422 chỉ đúng mục', bad?.status === 422 && bad.details.some((d) => d.field.startsWith('questions[0]')), JSON.stringify(bad?.details));

// --- multiple_select: dùng đúng blank của form
const T = QUESTION_TYPES.multiple_select;
const content = T.newContent(); content.prompt = 'Which TWO are benefits of recycling?'; content.options = content.options.map((o, i) => ({ ...o, text: ['Saves energy', 'Costs more', 'Reduces landfill', 'Makes noise', 'Slows trade'][i] }));
const msq = await step('tạo multiple_select', () => S.questionsApi.create({ skill: 'reading', topicId: null, type: 'multiple_select', difficulty: 'medium', points: 2, content, answerKey: { ...T.newAnswerKey(), answers: ['A', 'C'] }, rubric: null, explanation: null, status: 'published' }));
ok('multiple_select tạo được, điểm 2', msq?.type === 'multiple_select' && msq.points === 2 && msq.answerKey.answers.join() === 'A,C');
const msu = await step('sửa multiple_select', () => S.questionsApi.update(msq.id, { ...msq, topicId: null, explanation: null, answerKey: { ...msq.answerKey, answers: ['A', 'E'] } }));
ok('sửa đáp án đúng', msu?.answerKey.answers.join() === 'A,E');
const badMs = await (async () => { try { await S.questionsApi.create({ skill: 'reading', type: 'multiple_select', points: 2, content, answerKey: { ...T.newAnswerKey(), answers: ['A'] }, status: 'draft' }); return null; } catch (e) { return e; } })();
ok('thiếu đáp án (1/2): 422 ở answerKey.answers', badMs?.status === 422 && !!badMs.fieldErrors['answerKey.answers'], JSON.stringify(badMs?.details));

// --- đề + học viên làm bộ ghép nối và multiple_select
const a = await S.assessmentsApi.create({ title: 'Matching test', assessmentType: 'practice', classId: cls.id, maxAttempts: 1, releasePolicy: 'after_submit',
  sections: [{ skill: 'reading', title: 'Reading', questions: [...made.questionIds, msq.id].map((questionId) => ({ questionId })) }] });
await S.assessmentsApi.publish(a.id);
await as('student@x.co');
const att = await S.attemptsApi.start(a.id);
const qs = att.sections.flatMap((s) => s.questions);
ok('học viên: matching hiển thị như trắc nghiệm (type UI), có groupId; section có đoạn văn', qs.filter((q) => q.origType === 'matching').length === 3 && qs.filter((q) => q.type === 'multiple_choice').length === 3 && att.sections[0].groups?.[0]?.passageText?.startsWith('Paragraph A'), JSON.stringify(att.sections[0].groups));
const [qa, qb, qc] = qs.filter((q) => q.origType === 'matching');
await S.attemptsApi.saveAnswer(att.id, qa.id, { value: 'i' }); await S.attemptsApi.saveAnswer(att.id, qb.id, { value: 'iv' }); await S.attemptsApi.saveAnswer(att.id, qc.id, { value: 'v' });
await S.attemptsApi.saveAnswer(att.id, qs.find((q) => q.type === 'multiple_select').id, { values: ['A', 'E'] });
await S.attemptsApi.submit(att.id);
const r = await S.attemptsApi.result(att.id);
const rq = r.sections.flatMap((s) => s.questions);
ok('kết quả: 2/3 matching đúng + multiple_select đủ điểm = 4', r.totalScore === 4 && r.maxScore === 5, JSON.stringify({ t: r.totalScore, m: r.maxScore }));
ok('matching sai hiện đáp án đúng (ii)', rq.find((q) => q.id === qc.id).answerKey.answer === 'ii' && rq.find((q) => q.id === qc.id).isCorrect === false);
console.log(fails ? `\n❌ ${fails} lỗi` : '\n✅ Tất cả đều qua'); process.exit(fails ? 1 : 0);
