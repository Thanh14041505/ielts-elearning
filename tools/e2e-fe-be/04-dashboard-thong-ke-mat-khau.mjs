// Kiểm thử tích hợp FE↔BE: gọi ĐÚNG các hàm trong frontend/src/api/services.js (chế độ API thật) vào backend đang chạy.
// Chạy qua `bash run.sh 04-dashboard-thong-ke-mat-khau.mjs` (xem README.md cùng thư mục). Mỗi dòng PASS/FAIL là một kiểm tra.
import * as S from '../../frontend/src/api/services.js';
import { api, setAccessToken } from '../../frontend/src/api/client.js';
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  -> ' + x}`); };
const step = async (n, fn) => { try { return await fn(); } catch (e) { fails++; console.log(`FAIL  ${n} -> ${e.status || ''} ${e.code || ''} ${e.message} ${JSON.stringify(e.details || '').slice(0, 300)}`); return null; } };
const login = async (email, pw = 'Sup3r-secret-pass') => { const s = await S.authApi.login(email, pw); setAccessToken(s.accessToken); return s; };
await login('admin@x.co');
const users = (await S.usersApi.list({ pageSize: 50 })).data; const id = (e) => users.find((u) => u.email === e).id;
const course = await S.coursesApi.create({ code: 'c4', title: 'C4', status: 'published' });
const cls = await S.classesApi.create({ courseId: course.id, code: 'k4', name: 'K4', status: 'active' });
await S.classesApi.assignTeacher(cls.id, id('teacher@x.co')); await S.classesApi.enroll(cls.id, id('student@x.co'));
await login('teacher@x.co');
const q = await S.questionsApi.create({ skill: 'reading', type: 'multiple_choice', points: 1, status: 'published', content: { prompt: 'Q', responseType: 'single_choice', options: [{ value: 'A', text: 'a' }, { value: 'B', text: 'b' }] }, answerKey: { answer: 'A', acceptedAnswers: ['A'], gradingMethod: 'normalized_exact' } });
const a = await S.assessmentsApi.create({ title: 'T', assessmentType: 'practice', classId: cls.id, maxAttempts: 1, releasePolicy: 'after_submit', sections: [{ skill: 'reading', title: 'R', questions: [{ questionId: q.id }] }] });
await S.assessmentsApi.publish(a.id);
await login('student@x.co');
const att = await S.attemptsApi.start(a.id); await S.attemptsApi.saveAnswer(att.id, att.sections[0].questions[0].id, { value: 'A' }); await S.attemptsApi.submit(att.id);

const dash = await step('meApi.dashboard', () => S.meApi.dashboard());
ok('dashboard: các field HomePage đọc', dash && dash.averageBestPercentage === 100 && dash.countedAssessmentCount === 1 && Array.isArray(dash.skills) && dash.skills[0].percentage === 100 && dash.assessments[0].best.rawScore === 1 && dash.assessments[0].latest.percentage === 100 && dash.assessments[0].submittedAttempts === 1 && 'awaitingResultCount' in dash, JSON.stringify(dash));

await login('teacher@x.co');
const an = await step('classesApi.analytics', () => S.classesApi.analytics(cls.id));
ok('thống kê lớp: các field ClassAnalyticsPage đọc', an && an.class.name === 'K4' && an.studentCount === 1 && an.submittedAttempts === 1 && an.scoreDistribution.length === 4 && an.scoreDistribution[3].count === 1 && an.assessments[0].submittedAttempts === 1 && an.students[0].fullName && an.skills[0].skillCode === 'reading', JSON.stringify(an)?.slice(0, 300));
await login('teacher2@x.co');
const forb = await (async () => { try { await S.classesApi.analytics(cls.id); return null; } catch (e) { return e; } })();
ok('giáo viên lớp khác: 403', forb?.status === 403);

// đổi mật khẩu
const s0 = await login('student@x.co');
const wrong = await (async () => { try { await S.authApi.changePassword('sai-mat-khau', 'Moi-Passw0rd-123'); return null; } catch (e) { return e; } })();
ok('sai mật khẩu hiện tại: lỗi, token cũ vẫn dùng được', wrong && (wrong.status === 401 || wrong.status === 400 || wrong.status === 422) && (await S.authApi.me()).email === 'student@x.co', `${wrong?.status} ${wrong?.code}`);
const weak = await (async () => { try { await S.authApi.changePassword('Sup3r-secret-pass', '123'); return null; } catch (e) { return e; } })();
ok('mật khẩu mới yếu: 422 theo field newPassword', weak?.status === 422 && !!weak.fieldErrors.newPassword, JSON.stringify(weak?.details));
const changed = await step('đổi mật khẩu', () => S.authApi.changePassword('Sup3r-secret-pass', 'Moi-Passw0rd-123'));
ok('trả phiên mới (accessToken + user)', changed?.accessToken && changed.user?.email === 'student@x.co');
setAccessToken(changed.accessToken);
ok('token mới dùng được ngay', (await S.authApi.me()).email === 'student@x.co');
const old = await (async () => { try { await S.authApi.login('student@x.co', 'Sup3r-secret-pass'); return null; } catch (e) { return e; } })();
ok('mật khẩu cũ không đăng nhập được', old?.status === 401);
ok('mật khẩu mới đăng nhập được', (await S.authApi.login('student@x.co', 'Moi-Passw0rd-123')).accessToken);
console.log(fails ? `\n❌ ${fails} lỗi` : '\n✅ Tất cả đều qua'); process.exit(fails ? 1 : 0);
