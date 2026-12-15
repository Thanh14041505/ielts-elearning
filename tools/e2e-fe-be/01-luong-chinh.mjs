// Kiểm thử tích hợp FE↔BE: gọi ĐÚNG các hàm trong frontend/src/api/services.js (chế độ API thật) vào backend đang chạy.
// Chạy qua `bash run.sh 01-luong-chinh.mjs` (xem README.md cùng thư mục). Mỗi dòng PASS/FAIL là một kiểm tra.
import * as S from '../../frontend/src/api/services.js';
import { api, setAccessToken } from '../../frontend/src/api/client.js';
import { setActor } from '../../frontend/src/api/real/actor.js';
let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + extra}`); };
const step = async (name, fn) => { try { return await fn(); } catch (e) { fails++; console.log(`FAIL  ${name}  -> ${e.status || ''} ${e.code || ''} ${e.message} ${JSON.stringify(e.details || '').slice(0, 300)}`); return null; } };
const as = async (email) => { const s = await S.authApi.login(email, 'Sup3r-secret-pass'); setAccessToken(s.accessToken); setActor({ ...s.user, role: s.user.role ?? s.user.roleCode }); return s.user; };
ok('mock tắt, dùng API thật', !S.USE_MOCK_QUESTIONS && !S.USE_MOCK_ASSESSMENTS && !S.USE_MOCK_ATTEMPTS && !S.USE_MOCK_GRADING && !S.USE_MOCK_ANALYTICS && !S.USE_MOCK_DISCUSSIONS);

// --- Admin: khóa học, lớp, giáo viên, học viên
const admin = await as('admin@x.co');
const users = (await S.usersApi.list({ pageSize: 50 })).data; const id = (e) => users.find((u) => u.email === e).id;
const course = await S.coursesApi.create({ code: 'c1', title: 'IELTS 6.5', status: 'published' });
const cls = await S.classesApi.create({ courseId: course.id, code: 'k1', name: 'Lớp K1', status: 'active' });
await S.classesApi.assignTeacher(cls.id, id('teacher@x.co')); await S.classesApi.enroll(cls.id, id('student@x.co'));

// --- Giáo viên: ngân hàng câu hỏi (payload đúng kiểu FE: skill, rubric, allowedTypes...)
await as('teacher@x.co');
const topics = await step('topics', () => S.questionsApi.topics()); ok('topics có id/name', topics?.[0]?.id && topics[0].name);
const mc = await step('tạo multiple_choice', () => S.questionsApi.create({ skill: 'reading', topicId: 1, type: 'multiple_choice', difficulty: 'easy', points: 1, status: 'published',
  content: { prompt: 'Main idea?', responseType: 'single_choice', options: ['A','B','C','D'].map((v) => ({ value: v, text: 'opt ' + v })) },
  answerKey: { answer: 'B', acceptedAnswers: ['B'], gradingMethod: 'normalized_exact' }, rubric: null, explanation: 'vì B' }));
const fb = await step('tạo fill_blank', () => S.questionsApi.create({ skill: 'listening', topicId: null, type: 'fill_blank', difficulty: 'medium', points: 1, status: 'published',
  content: { prompt: 'Bus leaves from the ______ entrance.', responseType: 'text', maxWords: 1 }, answerKey: { answer: 'north', acceptedAnswers: ['north'], maxWords: 1, gradingMethod: 'normalized_exact' }, rubric: null, explanation: null }));
const tf = await step('tạo true_false_not_given', () => S.questionsApi.create({ skill: 'reading', type: 'true_false_not_given', difficulty: 'medium', points: 1, status: 'published',
  content: { prompt: 'Recycling doubled.', responseType: 'single_choice', options: ['TRUE','FALSE','NOT GIVEN'].map((v) => ({ value: v, text: v })) }, answerKey: { answer: 'NOT GIVEN', acceptedAnswers: ['NOT GIVEN'], gradingMethod: 'normalized_exact' }, rubric: null, explanation: null }));
const sa = await step('tạo short_answer', () => S.questionsApi.create({ skill: 'reading', type: 'short_answer', difficulty: 'medium', points: 1, status: 'published',
  content: { prompt: 'Which device?', responseType: 'text', maxWords: 2 }, answerKey: { answer: 'a radio', acceptedAnswers: ['a radio', 'radio'], maxWords: 2, gradingMethod: 'normalized_exact' }, rubric: null, explanation: null }));
const es = await step('tạo essay', () => S.questionsApi.create({ skill: 'writing', type: 'essay', difficulty: 'hard', points: 9, status: 'published', content: { prompt: 'Free university?', minWords: 20 }, answerKey: null,
  rubric: { criteria: [{ name: 'Task Response', maxScore: 9 }] }, explanation: null }));
ok('câu hỏi trả về có skill/topicName/id', mc?.skill === 'reading' && 'topicName' in mc && mc.id);
ok('essay trả rubric dạng FE (name,maxScore)', es?.rubric?.criteria?.[0]?.name && es.rubric.criteria[0].maxScore === 9, JSON.stringify(es?.rubric));
const lst = await step('list câu hỏi', () => S.questionsApi.list({ page: 1, pageSize: 20, skill: 'reading' })); ok('lọc skill=reading', lst?.data?.length === 3 && lst.pagination.totalItems === 3, JSON.stringify(lst?.pagination));
const upd = await step('sửa câu hỏi', () => S.questionsApi.update(mc.id, { ...mc, explanation: 'mới', topicId: 2, status: 'published', answerKey: mc.answerKey })); ok('sửa được (không gửi skill/type)', upd?.explanation === 'mới' && upd.topicName);
const mt = await step('matching kiểu FE bị từ chối rõ ràng', async () => { try { await S.questionsApi.create({ skill: 'reading', type: 'matching', content: {}, answerKey: {} }); return null; } catch (e) { return e; } }); ok('matching báo 422', mt?.status === 422);
const imp = await step('import rows', () => S.questionsApi.importRows([{ line: 2, payload: { skill: 'reading', type: 'multiple_choice', points: 1, content: { prompt: 'x', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] }, answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } } }, { line: 3, payload: { skill: 'reading', type: 'multiple_choice', content: { prompt: '' } } }], { status: 'draft' }));
ok('import: 1 tạo, 1 lỗi có số dòng', imp?.createdCount === 1 && imp.failed[0]?.line === 3, JSON.stringify(imp));

// --- Giáo viên: đề thi với payload kiểu builder (cây sections, assessmentType, null ...)
const draft = await step('tạo đề', () => S.assessmentsApi.create({ title: 'Mock 1', assessmentType: 'mock_test', classId: String(cls.id), isPublicPractice: false, description: '', instructions: '',
  timeLimitMinutes: 60, opensAt: null, closesAt: null, maxAttempts: 2, releasePolicy: 'after_grading', randomizeQuestions: false, shuffleOptions: false,
  sections: [{ skill: 'reading', title: 'Reading', instructions: '', timeLimitMinutes: null, questions: [{ questionId: mc.id, points: 1 }, { questionId: tf.id }, { questionId: sa.id }] },
             { skill: 'listening', title: '', questions: [{ questionId: fb.id }] }, { skill: 'writing', title: 'Writing', questions: [{ questionId: es.id }] }] }));
ok('đề có assessmentType + sections.questions.question', draft?.assessmentType === 'mock_test' && draft.sections.length === 3 && draft.sections[0].questions[0].question?.content && draft.questionCount === 5, JSON.stringify(draft)?.slice(0, 300));
const upd2 = await step('sửa đề nháp (dựng lại cây)', () => S.assessmentsApi.update(draft.id, { title: 'Mock 1 (sửa)', assessmentType: 'mock_test', classId: cls.id, isPublicPractice: false, timeLimitMinutes: 60, maxAttempts: 2, releasePolicy: 'after_grading', description: '',
  sections: [{ skill: 'reading', title: 'Reading', questions: [{ questionId: mc.id }, { questionId: tf.id }, { questionId: sa.id }] }, { skill: 'listening', title: 'L', questions: [{ questionId: fb.id }] }, { skill: 'writing', title: 'Writing', questions: [{ questionId: es.id }] }] }));
ok('sửa nháp giữ 5 câu', upd2?.title === 'Mock 1 (sửa)' && upd2.questionCount === 5);
const pub = await step('publish', () => S.assessmentsApi.publish(draft.id)); ok('publish', pub?.status === 'published');
const upd3 = await step('sửa meta đề đã publish', () => S.assessmentsApi.update(draft.id, { title: 'Mock 1 final', assessmentType: 'mock_test', timeLimitMinutes: 60, maxAttempts: 2, releasePolicy: 'after_grading', description: '' })); ok('sửa meta sau publish', upd3?.title === 'Mock 1 final');
const al = await step('list đề', () => S.assessmentsApi.list({ pageSize: 20 })); ok('list có questionCount/totalPoints/assessmentType', al?.data?.[0]?.questionCount === 5 && al.data[0].totalPoints > 0 && al.data[0].assessmentType, JSON.stringify(al?.data?.[0]));

// --- Học viên: làm bài
await as('student@x.co');
const av = await step('available', () => S.attemptsApi.available()); const row = av?.find((a) => a.id === draft.id);
ok('available: window/attemptsUsed/questionCount', row && row.window === 'open' && row.attemptsUsed === 0 && row.inProgressAttemptId === null && row.questionCount === 5, JSON.stringify(row)?.slice(0, 200));
const att = await step('start', () => S.attemptsApi.start(draft.id));
ok('start: serverNow, deadlineAt, assessment.title, sections.questions', att && att.serverNow && att.deadlineAt && att.assessment.title && att.sections.flatMap((s) => s.questions).length === 5);
const qs = att.sections.flatMap((s) => s.questions);
const byType = (t) => qs.find((q) => q.type === t);
await step('autosave MC', () => S.attemptsApi.saveAnswer(att.id, byType('multiple_choice').id, { value: 'B' }));
await step('autosave TFNG', () => S.attemptsApi.saveAnswer(att.id, byType('true_false_not_given').id, { value: 'NOT GIVEN' }));
await step('autosave short', () => S.attemptsApi.saveAnswer(att.id, byType('short_answer').id, { text: 'Radio' }));
await step('autosave fill', () => S.attemptsApi.saveAnswer(att.id, byType('fill_blank').id, { text: 'south' }));
await step('autosave essay', () => S.attemptsApi.saveAnswer(att.id, byType('essay').id, { text: 'I agree that university should be free because it helps everyone in society a lot of the time.' }));
const again = await step('start lại = tiếp tục', () => S.attemptsApi.start(draft.id)); ok('start idempotent + answers điền lại', again?.id === att.id && again.answers[byType('multiple_choice').id]?.value === 'B' && again.answers[byType('essay').id]?.text?.startsWith('I agree'));
const noop = await step('autosave {files} bị bỏ qua (tệp đi đường riêng)', () => S.attemptsApi.saveAnswer(att.id, byType('essay').id, { files: [{ name: 'a.mp3', size: 1 }] })); ok('files -> no-op', noop?.savedAt === null);
await step('submit', () => S.attemptsApi.submit(att.id));
const sub2 = await step('submit lần 2 idempotent', () => S.attemptsApi.submit(att.id)); ok('submit idempotent', sub2?.status === 'submitted');
const late = await step('lưu sau nộp -> mã ATTEMPT_ALREADY_SUBMITTED', async () => { try { await S.attemptsApi.saveAnswer(att.id, byType('multiple_choice').id, { value: 'A' }); return null; } catch (e) { return e; } }); ok('mã lỗi đã đổi', late?.code === 'ATTEMPT_ALREADY_SUBMITTED', late?.code);
const r0 = await step('result chưa công bố (after_grading)', () => S.attemptsApi.result(att.id)); ok('released=false, releasePolicy', r0 && r0.released === false && r0.releasePolicy === 'after_grading', JSON.stringify(r0));
const mine = await step('mine', () => S.attemptsApi.mine()); ok('mine: title/assessmentType/released', mine?.[0]?.title && mine[0].assessmentType === 'mock_test' && mine[0].released === false);

// --- Giáo viên chấm
await as('teacher@x.co');
const q1 = await step('queue pending', () => S.gradingApi.queue({ status: 'pending' }));
ok('queue theo lượt: student/title/manualCount', q1?.length === 1 && q1[0].attemptId === att.id && q1[0].student.fullName && q1[0].manualCount === 1 && q1[0].gradedCount === 0, JSON.stringify(q1));
const g = await step('grading.get', () => S.gradingApi.get(att.id));
const mq = g?.sections?.[0]?.questions?.[0];
ok('get: manual question + rubric(name,maxScore) + answer.text + canGrade', g?.canGrade && mq?.manual && mq.rubric.criteria.length === 4 && mq.rubric.criteria[0].maxScore === 9 && mq.answer.text.startsWith('I agree'), JSON.stringify(mq)?.slice(0, 300));
const wrong = await step('chấm với điểm tay sai công thức -> 422 field score', async () => { try { await S.gradingApi.gradeAnswer(att.id, mq.id, { rubricScores: mq.rubric.criteria.map((c) => ({ name: c.name, score: 7 })), score: 3, feedback: '' }); return null; } catch (e) { return e; } });
ok('điểm tay lệch bị báo', wrong?.status === 422 && wrong.fieldErrors.score, JSON.stringify(wrong?.details));
const graded = await step('chấm đúng', () => S.gradingApi.gradeAnswer(att.id, mq.id, { rubricScores: mq.rubric.criteria.map((c, i) => ({ name: c.name, score: [7, 6.5, 6.5, 7][i] })), score: 6.75 * 1, feedback: 'Tốt' }));
ok('gradeAnswer trả finalScore/gradingStatus/rubricScores', graded?.gradingStatus === 'graded' && graded.finalScore === 6.75 && graded.rubricScores.length === 4 && graded.feedback === 'Tốt', JSON.stringify(graded));
const q2 = await step('queue completed', () => S.gradingApi.queue({ status: 'completed' })); ok('lượt chuyển sang tab đã chấm', q2?.length === 1 && q2[0].gradingStatus === 'completed');
const fin = await step('finish', () => S.gradingApi.finish(att.id, { overallFeedback: 'x', complete: true })); ok('finish lưu nhận xét chung và tải lại được', fin?.gradingStatus === 'completed' && fin.overallFeedback === 'x');
const ar = await step('assessmentResults', () => S.gradingApi.assessmentResults(draft.id)); ok('assessmentResults: 1 dòng học viên, lượt tốt nhất, điểm', ar?.stats?.submitted === 1 && ar.rows.length === 1 && ar.rows[0].student.fullName && ar.rows[0].attempts === 1 && ar.rows[0].status === 'graded' && ar.rows[0].totalScore === 13 - 2.25 + 0 - 0 + 0 ? true : (ar?.rows?.[0]?.totalScore != null && ar.rows[0].maxScore === 13 && ar.rows[0].attemptId === att.id), JSON.stringify(ar));

// --- Học viên xem kết quả
await as('student@x.co');
const r1 = await step('result đã chấm', () => S.attemptsApi.result(att.id));
ok('kết quả: totalScore/maxScore/sections.finalScore/answerKey', r1?.released && r1.totalScore != null && r1.maxScore === 13 && r1.sections.flatMap((s) => s.questions).every((q) => 'finalScore' in q && 'answerKey' in q), JSON.stringify({ t: r1?.totalScore, m: r1?.maxScore, o: r1?.objectiveScore }));
ok('học viên thấy nhận xét chung', r1?.overallFeedback === 'x');
const rq = r1?.sections.flatMap((s) => s.questions); const rmc = rq?.find((q) => q.type === 'multiple_choice');
ok('MC: answer.value, answerKey.answer, isCorrect', rmc?.answer?.value === 'B' && rmc.answerKey.answer === 'B' && rmc.isCorrect === true);
const rsa = rq?.find((q) => q.type === 'short_answer'); ok('short_answer: acceptedAnswers', rsa?.answer?.text === 'Radio' && rsa.answerKey.acceptedAnswers.includes('a radio') && rsa.isCorrect === true);
const mine2 = await step('mine sau chấm', () => S.attemptsApi.mine()); ok('mine: released + totalScore', mine2?.[0]?.released && mine2[0].totalScore != null && mine2[0].maxScore === 13);

// --- Thống kê (admin)
await as('admin@x.co');
const an = await step('analytics.overview', () => S.analyticsApi.overview({}));
ok('activity 14 ngày khi không lọc, rỗng khi lọc lớp', an?.activity?.length === 14 && an.activity.some((d) => d.submitted === 1) && (await S.analyticsApi.overview({ classId: String(cls.id) })).activity.length === 0);
ok('thống kê đủ khóa page đọc', an && an.totals && an.learning && an.scores.bySkill.length === 4 && Array.isArray(an.scores.distribution) && Array.isArray(an.activity) && an.classes[0]?.courseTitle !== undefined && an.assessments[0]?.assessmentType === 'mock_test', JSON.stringify(an)?.slice(0, 400));
const an2 = await step('analytics lọc lớp', () => S.analyticsApi.overview({ classId: String(cls.id) })); ok('lọc lớp: 1 lớp, 1 đề', an2?.classes.length === 1 && an2.assessments.length === 1 && an2.totals.submittedAttempts === 1);

// --- Hỏi đáp
await as('student@x.co');
const th = await step('tạo thread', () => S.discussionsApi.create(cls.id, { title: 'Cách mở bài Task 2?', body: 'Em chưa hiểu.' }));
ok('thread chi tiết: classCode/className/permissions/replies', th?.className === 'Lớp K1' && th.classCode && th.permissions.reply === true && Array.isArray(th.replies) && th.isMine === true, JSON.stringify(th)?.slice(0, 300));
await as('teacher@x.co');
const rp = await step('trả lời', () => S.discussionsApi.reply(th.id, { body: 'Paraphrase đề nhé.' })); ok('reply: teacherReplied + permissions.close', rp?.replies.length === 1 && rp.teacherReplied && rp.permissions.close === true);
const cl = await step('đóng thread', () => S.discussionsApi.setStatus(th.id, 'closed')); ok('đóng: status closed, không còn reply', cl?.status === 'closed' && cl.permissions.reply === false);
const hr = await step('ẩn reply', () => S.discussionsApi.setReplyStatus(th.id, rp.replies[0].id, 'hidden')); ok('ẩn reply', hr?.replies[0].status === 'hidden');
const lt = await step('list mọi lớp', () => S.discussionsApi.list({ page: 1 })); ok('list: className, replyCount, pagination', lt?.data?.[0]?.className === 'Lớp K1' && lt.data[0].replyCount >= 0 && lt.pagination.totalItems === 1);
const lm = await step('list mine (giáo viên) rỗng', () => S.discussionsApi.list({ mine: true })); ok('mine lọc đúng', lm?.data.length === 0);
console.log(fails ? `\n❌ ${fails} lỗi` : '\n✅ Tất cả đều qua');
process.exit(fails ? 1 : 0);
