// Kiểm thử tích hợp FE↔BE: gọi ĐÚNG các hàm trong frontend/src/api/services.js (chế độ API thật) vào backend đang chạy.
// Chạy qua `bash run.sh 05-excel.mjs` (xem README.md cùng thư mục). Mỗi dòng PASS/FAIL là một kiểm tra.
import * as S from '../../frontend/src/api/services.js';
import { setAccessToken, ApiError } from '../../frontend/src/api/client.js';
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  -> ' + x}`); };
const step = async (n, fn) => { try { return await fn(); } catch (e) { fails++; console.log(`FAIL  ${n} -> ${e.status || ''} ${e.code || ''} ${e.message} ${JSON.stringify(e.details || '').slice(0, 400)}`); return null; } };
const login = async (email) => { const s = await S.authApi.login(email, 'Sup3r-secret-pass'); setAccessToken(s.accessToken); return s; };
const isXlsx = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); return b[0] === 0x50 && b[1] === 0x4b; };
const toFile = (blob, name) => new File([blob], name, { type: blob.type || 'application/octet-stream' });

await login('teacher@x.co');
const tpl = await step('tải tệp mẫu câu hỏi', () => S.excelApi.questionTemplate());
ok('mẫu là .xlsx có tên tệp', tpl && (await isXlsx(tpl.blob)) && /xlsx/.test(tpl.filename || ''), tpl?.filename);
const id1 = await step('upload tệp import', () => S.excelApi.uploadImportFile(toFile(tpl.blob, tpl.filename || 'mau.xlsx')));
const dry = await step('dryRun', () => S.excelApi.importQuestions(id1, { status: 'draft', dryRun: true }));
ok('dryRun hợp lệ, có summary, chưa ghi', dry?.data.valid === true && dry.data.dryRun === true && dry.data.summary.questionsCreated > 0, JSON.stringify(dry?.data));
const before = await S.questionsApi.list({ pageSize: 5 });
ok('dryRun không tạo câu nào', before.pagination.totalItems === 0);
const real = await step('nhập thật', () => S.excelApi.importQuestions(id1, { status: 'draft' }));
ok('nhập thật: job completed, đã tạo câu', real?.data.status === 'completed' && real.data.summary.questionsCreated === dry.data.summary.questionsCreated, JSON.stringify(real?.data));
const after = await S.questionsApi.list({ pageSize: 50 });
ok('câu xuất hiện trong ngân hàng qua adapter', after.pagination.totalItems >= real.data.summary.questionsCreated);
const again = await step('nhập lại cùng tệp = cập nhật', () => S.excelApi.importQuestions(id1, { status: 'draft' }));
ok('nhập lại: cập nhật, không tạo trùng', again?.data.summary.questionsCreated === 0 && again.data.summary.questionsUpdated > 0, JSON.stringify(again?.data?.summary));

// tệp hỏng: lỗi rõ ràng, không ghi gì
const bad = await (async () => { try { const id = await S.excelApi.uploadImportFile(new File([new Uint8Array([1, 2, 3, 4])], 'hong.xlsx', { type: 'application/octet-stream' })); await S.excelApi.importQuestions(id, { dryRun: true }); return null; } catch (e) { return e; } })();
ok('tệp hỏng bị từ chối (ApiError 4xx)', bad instanceof ApiError && bad.status >= 400 && bad.status < 500, `${bad?.status} ${bad?.code}`);

const exp = await step('xuất ngân hàng câu hỏi', () => S.excelApi.exportQuestions({ skillCode: 'reading', status: 'draft' }));
ok('xuất ra .xlsx', exp && (await isXlsx(exp.blob)) && exp.blob.size > 1000);

// kết quả lớp (cần lớp): admin tạo
await login('admin@x.co');
const users = (await S.usersApi.list({ pageSize: 50 })).data; const id = (e) => users.find((u) => u.email === e).id;
const course = await S.coursesApi.create({ code: 'c5', title: 'C5', status: 'published' });
const cls = await S.classesApi.create({ courseId: course.id, code: 'k5', name: 'K5', status: 'active' });
await S.classesApi.assignTeacher(cls.id, id('teacher@x.co')); await S.classesApi.enroll(cls.id, id('student@x.co'));
const cr = await step('xuất kết quả lớp', () => S.excelApi.exportClassResults(cls.id));
ok('kết quả lớp .xlsx', cr && (await isXlsx(cr.blob)));
const forbid = await (async () => { await login('student@x.co'); try { await S.excelApi.exportClassResults(cls.id); return null; } catch (e) { return e; } })();
ok('học viên xuất kết quả lớp: 403 (ApiError, không phải blob lỗi)', forbid instanceof ApiError && forbid.status === 403);

// nhập học viên (Admin)
await login('admin@x.co');
// 1) lớp chưa tồn tại: lỗi theo dòng/cột, không ghi gì
const st0 = await S.excelApi.studentTemplate();
const sid0 = await S.excelApi.uploadImportFile(toFile(st0.blob, 'hv.xlsx'));
const e0 = await S.excelApi.importStudents(sid0, { dryRun: true });
ok('lớp trong mẫu chưa có: dryRun báo lỗi đúng dòng/cột', e0.data.valid === false && e0.data.errors[0].sheet === 'Students' && e0.data.errors[0].row === 2 && e0.data.errors[0].field === 'classCode', JSON.stringify(e0.data.errors));
const e1 = await (async () => { try { await S.excelApi.importStudentsXlsx(sid0); return null; } catch (e) { return e; } })();
ok('nhập thật bị chặn: ApiError IMPORT_FAILED có details', e1 instanceof ApiError && e1.code === 'IMPORT_FAILED' && e1.details[0].row === 2 && e1.details.some((d) => d.sheet), JSON.stringify(e1?.details));
// 2) có lớp IELTS-01 thì nhập được
await S.classesApi.create({ courseId: course.id, code: 'IELTS-01', name: 'IELTS 01', status: 'active' });
const st = await step('tải mẫu học viên', () => S.excelApi.studentTemplate());
const sid = await step('upload', () => S.excelApi.uploadImportFile(toFile(st.blob, st.filename || 'hv.xlsx')));
const sdry = await step('dryRun học viên', () => S.excelApi.importStudents(sid, { dryRun: true }));
ok('dryRun học viên hợp lệ', sdry?.data.valid === true, JSON.stringify(sdry?.data));
const sx = await step('nhập học viên nhận tệp xlsx', () => S.excelApi.importStudentsXlsx(sid));
ok('nhận tệp kết quả .xlsx (chứa mật khẩu tạm)', sx && (await isXlsx(sx.blob)) && sx.blob.size > 1000, sx?.filename);
const tNoAdmin = await (async () => { await login('teacher@x.co'); try { await S.excelApi.studentTemplate(); return null; } catch (e) { return e; } })();
ok('giáo viên không nhập học viên: 403', tNoAdmin?.status === 403);
console.log(fails ? `\n❌ ${fails} lỗi` : '\n✅ Tất cả đều qua'); process.exit(fails ? 1 : 0);
