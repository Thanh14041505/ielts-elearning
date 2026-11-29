'use strict';
/**
 * M7: làm bài có thời gian (start / get / autosave / submit / tự chốt khi hết giờ).
 * Chạy trên repository giả lập (mặc định) và trên MySQL thật (TEST_DB=1, xem npm run test:integration).
 * Đồng hồ giả: mọi mốc thời gian trong test đều do `w.setNow()` quyết định, không phụ thuộc giờ máy.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorld } = require('./helpers/world');
const { closeAllPools, request, bearer } = require('./helpers/testApp');
const { createAttemptService } = require('../src/services/attemptService');

test.after(closeAllPools);

const { T0, MIN, SEC, at, iso, assertNoLeak, opts, mc, tf, fb, mkQ, mkPublished, world, questionsOf } = require('./helpers/attemptKit');

// ============================================================================================
// A. BẮT ĐẦU LÀM BÀI
// ============================================================================================
test('Bắt đầu: 201 + deadline do server tính + không lộ đáp án; gọi lại trả đúng lượt đang làm (200, idempotent)', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const res = await w.start(t.id);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const att = res.body.data;
  assert.equal(att.status, 'in_progress');
  assert.equal(att.attemptNo, 1);
  assert.equal(att.startedAt, iso(T0));
  assert.equal(att.deadlineAt, iso(at(T0, 30 * MIN)), 'bắt đầu + timeLimitMinutes');
  assert.equal(att.remainingSeconds, 1800);
  assert.equal(att.serverTime, iso(T0));
  assert.equal(att.submittedAt, null);
  assert.deepEqual(att.assessment, { id: t.id, title: 'Reading mock', type: 'mock_test', instructions: null, timeLimitMinutes: 30 });
  const qs = questionsOf(att);
  assert.equal(qs.length, 4);
  assert.deepEqual(qs.map((q) => q.number), [1, 2, 3, 4], 'đánh số hiển thị do server');
  assert.deepEqual(qs.map((q) => q.id).sort((a, b) => a - b), [...t.aq].sort((a, b) => a - b), 'id câu = id câu TRONG ĐỀ (dùng cho autosave)');
  assert.ok(qs.every((q) => q.answer === null && q.savedAt === null));
  assertNoLeak(res.body, 'start');

  w.setNow(at(T0, 5 * MIN));
  const again = await w.start(t.id);
  assert.equal(again.status, 200, 'lượt đang làm dở được trả lại');
  assert.equal(again.body.data.id, att.id);
  assert.equal(again.body.data.startedAt, iso(T0), 'không đổi thời điểm bắt đầu');
  assert.equal(again.body.data.remainingSeconds, 1500, 'thời gian còn lại tính lại theo giờ server');
  assertNoLeak(again.body, 'start lần hai');
});

test('Bắt đầu: phân quyền - chỉ học viên đúng lớp; nháp/lưu trữ 404; Admin/Manager/Teacher/ẩn danh bị chặn', async () => {
  const w = await world();
  const t = await mkPublished(w);
  assert.equal((await w.call('post', `/assessments/${t.id}/attempts`, null)).status, 401);
  for (const who of ['admin', 'manager', 'teacherA', 'teacherB']) assert.equal((await w.start(t.id, who)).status, 403, `${who} không được làm bài`);
  assert.equal((await w.start(t.id, 'student2')).status, 403, 'học viên không ghi danh lớp này');
  assert.equal((await w.start(99999)).status, 404);

  // Nháp: học viên nhận 404 (không tiết lộ tồn tại)
  const draft = await w.ok(w.call('post', '/assessments', w.tokens.teacherA, { classId: w.classA.id, title: 'Draft', type: 'practice' }));
  assert.equal((await w.start(draft.id)).status, 404);
  // Lưu trữ: 404
  await w.ok(w.call('patch', `/assessments/${t.id}`, w.tokens.teacherA, { status: 'archived' }), 200);
  assert.equal((await w.start(t.id)).status, 404);
  // Đề công khai (Admin tạo) thì học viên bất kỳ làm được
  const pub = await w.ok(w.call('post', '/assessments', w.tokens.admin, { isPublicPractice: true, title: 'Public', type: 'practice', timeLimitMinutes: 10 }));
  const sec = await w.ok(w.call('post', `/assessments/${pub.id}/sections`, w.tokens.admin, { skillCode: 'reading', title: 'R' }));
  const qid = await mkQ(w, mc());
  await w.ok(w.call('post', `/assessments/${pub.id}/sections/${sec.sections[0].id}/questions`, w.tokens.admin, { questionIds: [qid] }));
  await w.ok(w.call('post', `/assessments/${pub.id}/publish`, w.tokens.admin), 200);
  assert.equal((await w.start(pub.id, 'student2')).status, 201, 'đề công khai: học viên chưa ghi danh vẫn làm được');
  // Học viên bị rút khỏi lớp thì không bắt đầu được lượt mới
  const t2 = await mkPublished(w);
  const enr = await w.ok(w.call('get', `/classes/${w.classA.id}/enrollments`, w.tokens.admin), 200);
  const e1 = enr.find((e) => e.studentId === w.users.student1.userId || e.student?.id === w.users.student1.userId);
  await w.ok(w.call('patch', `/classes/${w.classA.id}/enrollments/${e1.id}`, w.tokens.admin, { status: 'withdrawn' }), 200);
  assert.equal((await w.start(t2.id)).status, 403, 'đã rút khỏi lớp');
});

test('Bắt đầu: cửa sổ mở/đóng và deadline = min(bắt đầu + thời lượng, closesAt)', async () => {
  const w = await world();
  // Chưa mở
  const early = await mkPublished(w, { opensAt: iso(at(T0, 60 * MIN)), closesAt: iso(at(T0, 5 * 60 * MIN)) });
  const r1 = await w.start(early.id);
  assert.equal(r1.status, 409); assert.equal(r1.body.error.code, 'ASSESSMENT_NOT_OPEN');
  // Đã đóng
  const closing = await mkPublished(w, { opensAt: iso(at(T0, -60 * MIN)), closesAt: iso(at(T0, 20 * MIN)), timeLimitMinutes: 30 });
  // Bắt đầu lúc còn 10 phút trước giờ đóng => bị closesAt cắt: deadline = closesAt (không phải bắt đầu + 30 phút)
  w.setNow(at(T0, 10 * MIN));
  const r2 = await w.start(closing.id);
  assert.equal(r2.status, 201);
  assert.equal(r2.body.data.deadlineAt, iso(at(T0, 20 * MIN)), 'min với closesAt');
  assert.equal(r2.body.data.remainingSeconds, 600);
  // Quá giờ đóng: đề đóng
  w.setNow(at(T0, 21 * MIN));
  const other = await mkPublished(w, { opensAt: iso(at(T0, -60 * MIN)), closesAt: iso(at(T0, 22 * MIN)) });
  w.setNow(at(T0, 23 * MIN));
  const r3 = await w.start(other.id);
  assert.equal(r3.status, 409); assert.equal(r3.body.error.code, 'ASSESSMENT_CLOSED');
});

test('Deadline khi đề không có timeLimitMinutes: tổng thời lượng section (nếu section nào cũng có) -> closesAt -> không giới hạn', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  // Đề 2 section, mỗi section 20 phút, không có timeLimitMinutes => 40 phút
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Full', type: 'mock_test' }));
  const mkSec = async (title, mins) => (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title, ...(mins ? { timeLimitMinutes: mins } : {}) }))).sections.at(-1).id;
  const s1 = await mkSec('R1', 20); const s2 = await mkSec('R2', 20);
  for (const sid of [s1, s2]) await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: [await mkQ(w, mc())] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  assert.equal((await w.start(a.id)).body.data.deadlineAt, iso(at(T0, 40 * MIN)), 'tổng thời lượng section');

  // Chỉ một section có thời lượng => không dùng được tổng => không giới hạn (không có closesAt)
  const b = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Partial', type: 'mock_test' }));
  const bs = [];
  for (const mins of [20, null]) bs.push((await w.ok(w.call('post', `/assessments/${b.id}/sections`, A, { skillCode: 'reading', title: 'S', ...(mins ? { timeLimitMinutes: mins } : {}) }))).sections.at(-1).id);
  for (const sid of bs) await w.ok(w.call('post', `/assessments/${b.id}/sections/${sid}/questions`, A, { questionIds: [await mkQ(w, mc())] }));
  await w.ok(w.call('post', `/assessments/${b.id}/publish`, A), 200);
  const rb = await w.start(b.id);
  assert.equal(rb.body.data.deadlineAt, null); assert.equal(rb.body.data.remainingSeconds, null, 'không giới hạn thời gian');

  // Không có thời lượng nào nhưng có closesAt => deadline = closesAt
  const c = await mkPublished(w, { timeLimitMinutes: undefined, closesAt: iso(at(T0, 90 * MIN)) });
  assert.equal((await w.start(c.id)).body.data.deadlineAt, iso(at(T0, 90 * MIN)));
});

test('Số lượt: chỉ lượt đã chốt mới tính vào maxAttempts; lượt dở không chiếm thêm lượt', async () => {
  const w = await world();
  const t = await mkPublished(w, { maxAttempts: 2 });
  const a1 = (await w.start(t.id)).body.data;
  assert.equal((await w.start(t.id)).body.data.id, a1.id, 'bắt đầu lại khi đang làm dở không tốn lượt');
  await w.ok(w.submit(a1.id), 200);
  const a2 = await w.start(t.id);
  assert.equal(a2.status, 201); assert.equal(a2.body.data.attemptNo, 2); assert.notEqual(a2.body.data.id, a1.id);
  await w.ok(w.submit(a2.body.data.id), 200);
  const a3 = await w.start(t.id);
  assert.equal(a3.status, 409); assert.equal(a3.body.error.code, 'ATTEMPT_LIMIT_REACHED');
});

// ============================================================================================
// B. AUTOSAVE
// ============================================================================================
test('Autosave: upsert an toàn khi retry, kiểm tra theo dạng câu hỏi, bỏ chọn bằng null, và hiện lại khi tải lại', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  const [mc1, mc2, tfq, fbq] = t.aq;

  const s1 = await w.save(att.id, mc1, 'B');
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  assert.deepEqual([s1.body.data.assessmentQuestionId, s1.body.data.answer, s1.body.data.status], [mc1, 'B', 'in_progress']);
  assert.equal(s1.body.data.remainingSeconds, 1800);
  // Retry cùng nội dung: kết quả như cũ, không tạo bản ghi trùng
  assert.equal((await w.save(att.id, mc1, 'B')).status, 200);
  // Ghi đè
  w.setNow(at(T0, 1 * MIN));
  assert.equal((await w.save(att.id, mc1, 'A')).body.data.answer, 'A');
  assert.equal((await w.save(att.id, tfq, 'NOT GIVEN')).status, 200);
  assert.equal((await w.save(att.id, fbq, '  island  ')).body.data.answer, 'island', 'điền: cắt khoảng trắng hai đầu');
  assert.equal((await w.save(att.id, mc2, 'D')).status, 200);
  assert.equal((await w.save(att.id, mc2, null)).body.data.answer, null, 'bỏ chọn');
  assert.equal((await w.save(att.id, fbq, '   ')).body.data.answer, null, 'điền toàn khoảng trắng = xóa');
  assert.equal((await w.save(att.id, fbq, 'Kuala Lumpur')).status, 200);

  const got = (await w.getAttempt(att.id)).body.data;
  const byId = Object.fromEntries(questionsOf(got).map((q) => [q.id, q]));
  assert.equal(byId[mc1].answer, 'A'); assert.equal(byId[mc1].savedAt, iso(at(T0, 1 * MIN)));
  assert.equal(byId[tfq].answer, 'NOT GIVEN'); assert.equal(byId[mc2].answer, null); assert.equal(byId[fbq].answer, 'Kuala Lumpur');
  assertNoLeak(got, 'get sau autosave');

  // Validate
  const bad = (p) => p.then((r) => r.status);
  assert.equal(await bad(w.save(att.id, mc1, 'Z')), 422, 'giá trị không thuộc lựa chọn');
  assert.equal(await bad(w.save(att.id, mc1, 'b')), 422, 'phân biệt hoa thường với giá trị lựa chọn');
  assert.equal(await bad(w.save(att.id, tfq, 'YES')), 422, 'T/F/NG chỉ nhận đúng 3 giá trị của câu');
  assert.equal(await bad(w.save(att.id, fbq, 'x'.repeat(301))), 422);
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${mc1}`, w.tokens.student1, { answer: 5 })).status, 422);
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${mc1}`, w.tokens.student1, { answer: 'A', score: 10 })).status, 422, 'field lạ');
  assert.equal((await w.call('put', `/attempts/${att.id}/answers/${mc1}`, w.tokens.student1, {})).status, 422, 'thiếu answer');
  assert.equal(await bad(w.save(att.id, 99999, 'A')), 404, 'câu không thuộc lượt');
  // Câu của ĐỀ KHÁC không autosave vào lượt này được
  const other = await mkPublished(w);
  assert.equal(await bad(w.save(att.id, other.aq[0], 'A')), 404);
});

test('Lượt của học viên khác: GET/PUT/submit đều 404; staff không dùng được API làm bài', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  // student2 vào lớp A để thử truy cập chéo (không ghi danh vẫn phải bị chặn vì lượt không phải của họ)
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));
  assert.equal((await w.getAttempt(att.id, 'student2')).status, 404);
  assert.equal((await w.save(att.id, t.aq[0], 'A', 'student2')).status, 404);
  assert.equal((await w.submit(att.id, 'student2')).status, 404);
  for (const who of ['admin', 'manager', 'teacherA']) {
    assert.equal((await w.getAttempt(att.id, who)).status, 403, `${who} GET`);
    assert.equal((await w.save(att.id, t.aq[0], 'A', who)).status, 403, `${who} PUT`);
    assert.equal((await w.submit(att.id, who)).status, 403, `${who} submit`);
  }
  assert.equal((await request(w.app).get(`/api/v1/attempts/${att.id}`)).status, 401);
  assert.equal((await w.getAttempt(99999)).status, 404);
  // Lượt của student1 vẫn nguyên vẹn, không bị student2 chạm vào
  assert.equal((await w.getAttempt(att.id)).body.data.status, 'in_progress');
});

// ============================================================================================
// C. HẾT GIỜ, NỘP BÀI, TỰ CHỐT (đồng hồ giả)
// ============================================================================================
test('Hết giờ: autosave trong thời gian ân hạn được nhận; quá ân hạn bị từ chối và lượt được chốt auto_submitted với submitted_at = deadline', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  const deadline = at(T0, 30 * MIN);
  await w.ok(w.save(att.id, t.aq[0], 'A'), 200);

  w.setNow(at(deadline, 5 * SEC)); // đúng mốc ân hạn (5 giây): vẫn nhận
  const late = await w.save(att.id, t.aq[1], 'C');
  assert.equal(late.status, 200, 'trong ân hạn');
  assert.equal(late.body.data.remainingSeconds, 0);

  w.setNow(at(deadline, 5 * SEC + 1000)); // 6 giây sau deadline: quá ân hạn
  const tooLate = await w.save(att.id, t.aq[2], 'TRUE');
  assert.equal(tooLate.status, 409); assert.equal(tooLate.body.error.code, 'ATTEMPT_CLOSED');
  const after = (await w.getAttempt(att.id)).body.data;
  assert.equal(after.status, 'auto_submitted');
  assert.equal(after.submittedAt, iso(deadline), 'submitted_at = deadline, không phải lúc request chạm tới');
  assert.equal(after.timeSpentSeconds, 1800);
  assert.equal(after.remainingSeconds, 0);
  const byId = Object.fromEntries(questionsOf(after).map((q) => [q.id, q]));
  assert.equal(byId[t.aq[0]].answer, 'A'); assert.equal(byId[t.aq[1]].answer, 'C', 'câu trễ trong ân hạn được giữ');
  assert.equal(byId[t.aq[2]].answer, null, 'câu quá ân hạn KHÔNG được lưu');
  assertNoLeak(after, 'get sau hết giờ');
});

test('Hết giờ mà không ai gửi gì: request chạm tới (GET) tự chốt lượt (lazy finalize); trong ân hạn thì chưa chốt', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  const deadline = at(T0, 30 * MIN);
  w.setNow(at(deadline, 3 * SEC));
  assert.equal((await w.getAttempt(att.id)).body.data.status, 'in_progress', 'đang trong ân hạn');
  w.setNow(at(deadline, 10 * MIN)); // học viên bỏ đi 10 phút
  const got = (await w.getAttempt(att.id)).body.data;
  assert.equal(got.status, 'auto_submitted'); assert.equal(got.submittedAt, iso(deadline)); assert.equal(got.timeSpentSeconds, 1800);
  // Bắt đầu lại sau khi lượt hết hạn: lượt cũ được chốt, nếu hết lượt thì báo hết lượt (maxAttempts=1)
  const t2 = await mkPublished(w);
  const a2 = (await w.start(t2.id)).body.data;
  w.setNow(at(w.now(), 40 * MIN));
  const r = await w.start(t2.id);
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'ATTEMPT_LIMIT_REACHED');
  assert.equal((await w.getAttempt(a2.id)).body.data.status, 'auto_submitted');
  // Còn lượt thì tạo lượt mới sau khi chốt lượt hết hạn
  const t3 = await mkPublished(w, { maxAttempts: 2 });
  const b1 = (await w.start(t3.id)).body.data;
  w.setNow(at(w.now(), 40 * MIN));
  const b2 = await w.start(t3.id);
  assert.equal(b2.status, 201); assert.equal(b2.body.data.attemptNo, 2);
  assert.equal((await w.getAttempt(b1.id)).body.data.status, 'auto_submitted');
});

test('Nộp bài: idempotent; nộp muộn trong ân hạn = submitted với submitted_at bị chặn ở deadline; quá ân hạn = auto_submitted', async () => {
  const w = await world();
  const t = await mkPublished(w, { maxAttempts: 3 });
  // 1) Nộp sớm
  const a1 = (await w.start(t.id)).body.data;
  await w.ok(w.save(a1.id, t.aq[0], 'B'), 200);
  w.setNow(at(T0, 12 * MIN + 400)); // 12 phút 0,4 giây
  const s1 = await w.submit(a1.id);
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  assert.deepEqual([s1.body.data.status, s1.body.data.submittedAt, s1.body.data.timeSpentSeconds, s1.body.data.remainingSeconds], ['submitted', iso(at(T0, 12 * MIN)), 720, 0]);
  const s1b = await w.submit(a1.id); // nộp lại: cùng kết quả, không đổi gì
  assert.equal(s1b.status, 200); assert.deepEqual(s1b.body.data, { ...s1.body.data, serverTime: s1b.body.data.serverTime });
  w.setNow(at(w.now(), 5 * MIN));
  assert.equal((await w.submit(a1.id)).body.data.submittedAt, iso(at(T0, 12 * MIN)), 'nộp lại sau này không đổi submitted_at');
  assert.equal((await w.save(a1.id, t.aq[0], 'C')).status, 409, 'đã nộp thì không autosave được');

  // 2) Nộp muộn trong ân hạn (3 giây sau deadline) => submitted, submitted_at = deadline
  w.setNow(at(T0, 100 * MIN));
  const a2 = (await w.start(t.id)).body.data; const d2 = new Date(a2.deadlineAt);
  w.setNow(at(d2, 3 * SEC));
  const s2 = await w.submit(a2.id);
  assert.deepEqual([s2.body.data.status, s2.body.data.submittedAt, s2.body.data.timeSpentSeconds], ['submitted', iso(d2), 1800]);

  // 3) Nộp quá ân hạn => auto_submitted
  w.setNow(at(T0, 200 * MIN));
  const a3 = (await w.start(t.id)).body.data; const d3 = new Date(a3.deadlineAt);
  w.setNow(at(d3, 30 * SEC));
  const s3 = await w.submit(a3.id);
  assert.equal(s3.status, 200); assert.deepEqual([s3.body.data.status, s3.body.data.submittedAt], ['auto_submitted', iso(d3)]);
  assert.equal((await w.start(t.id)).status, 409, 'hết 3 lượt');
});

test('Đề không giới hạn thời gian: không bao giờ tự hết giờ', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Untimed', type: 'practice' }));
  const sid = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'R' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: [await mkQ(w, mc())] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  const att = (await w.start(a.id)).body.data;
  assert.equal(att.deadlineAt, null); assert.equal(att.remainingSeconds, null);
  w.setNow(at(T0, 1000 * 24 * 60 * MIN));
  const got = (await w.getAttempt(att.id)).body.data;
  assert.equal(got.status, 'in_progress');
  assert.equal((await w.save(att.id, got.sections[0].questions[0].id, 'A')).status, 200);
  const sw = createAttemptService({ ...w.repos, graceSeconds: 5, now: w.now });
  assert.deepEqual(await sw.finalizeExpired(), { scanned: 0, finalized: 0 }, 'lệnh quét bỏ qua lượt không có deadline');
});

test('Lệnh quét định kỳ: chốt đúng các lượt quá hạn (kể cả không ai chạm tới), bỏ qua lượt còn hạn/trong ân hạn, chạy lại vô hại', async () => {
  const w = await world();
  const t = await mkPublished(w, { maxAttempts: 2 });
  const pub = await w.ok(w.call('post', '/assessments', w.tokens.admin, { isPublicPractice: true, title: 'Public', type: 'practice', timeLimitMinutes: 60 }));
  const sec = await w.ok(w.call('post', `/assessments/${pub.id}/sections`, w.tokens.admin, { skillCode: 'reading', title: 'R' }));
  await w.ok(w.call('post', `/assessments/${pub.id}/sections/${sec.sections[0].id}/questions`, w.tokens.admin, { questionIds: [await mkQ(w, mc())] }));
  await w.ok(w.call('post', `/assessments/${pub.id}/publish`, w.tokens.admin), 200);

  const expired = (await w.start(t.id)).body.data;                 // hết hạn lúc T0+30'
  const stillOpen = (await w.start(pub.id, 'student2')).body.data; // hết hạn lúc T0+60'
  const sw = createAttemptService({ ...w.repos, graceSeconds: 5, now: w.now });

  w.setNow(at(T0, 30 * MIN + 5 * SEC)); // đúng mốc ân hạn: chưa quá hạn
  assert.deepEqual(await sw.finalizeExpired(), { scanned: 0, finalized: 0 });
  w.setNow(at(T0, 31 * MIN));
  assert.deepEqual(await sw.finalizeExpired(), { scanned: 1, finalized: 1 });
  assert.deepEqual(await sw.finalizeExpired(), { scanned: 0, finalized: 0 }, 'chạy lại: không còn gì để chốt');
  const e = (await w.getAttempt(expired.id)).body.data;
  assert.deepEqual([e.status, e.submittedAt, e.timeSpentSeconds], ['auto_submitted', iso(at(T0, 30 * MIN)), 1800]);
  assert.equal((await w.getAttempt(stillOpen.id, 'student2')).body.data.status, 'in_progress', 'lượt còn hạn không bị đụng');
  const audits = (await w.audits()).filter((x) => x.action === 'attempt.auto_submit');
  assert.equal(audits.length, 1);
  assert.ok(!JSON.stringify(audits).includes('answer'), 'audit không chứa câu trả lời');
});

// ============================================================================================
// D. TRỘN THỨ TỰ
// ============================================================================================
test('Trộn: ổn định khi tải lại; chỉ trộn trong section; nhóm đứng liền nhau; chỉ trộn lựa chọn của multiple_choice', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  const grp = async (title) => (await w.ok(w.call('post', '/question-groups', A, { skillCode: 'reading', title, passageText: `Passage ${title}`, status: 'published' }))).id;
  const g1 = await grp('G1'); const g2 = await grp('G2');
  const qs = [];
  for (let i = 0; i < 4; i += 1) qs.push(await mkQ(w, mc({ groupId: g1, content: { ...mc().content, prompt: `G1 Q${i}` } })));
  for (let i = 0; i < 3; i += 1) qs.push(await mkQ(w, tf({ groupId: g2, content: { ...tf().content, prompt: `G2 Q${i}` } })));
  for (let i = 0; i < 3; i += 1) qs.push(await mkQ(w, mc({ content: { ...mc().content, prompt: `Single ${i}` } })));
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Shuffle', type: 'mock_test', timeLimitMinutes: 30, maxAttempts: 8, randomizeQuestions: true, shuffleOptions: true }));
  const sid = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: qs }));
  const sid2 = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'reading', title: 'Reading 2' }))).sections[1].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid2}/questions`, A, { questionIds: [await mkQ(w, mc({ content: { ...mc().content, prompt: 'S2 only' } }))] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);

  const orders = []; const optionOrders = new Set();
  for (let n = 0; n < 6; n += 1) {
    const att = (await w.start(a.id)).body.data;
    const first = questionsOf(att).map((q) => q.content.prompt);
    // Tải lại nhiều lần: cùng một thứ tự (cả câu lẫn lựa chọn)
    for (let k = 0; k < 3; k += 1) {
      const again = (await w.getAttempt(att.id)).body.data;
      assert.deepEqual(questionsOf(again).map((q) => q.content.prompt), first, 'thứ tự câu ổn định');
      assert.deepEqual(questionsOf(again).map((q) => q.content.options?.map((o) => o.value).join('')), questionsOf(att).map((q) => q.content.options?.map((o) => o.value).join('')), 'thứ tự lựa chọn ổn định');
    }
    assert.deepEqual(questionsOf(att).map((q) => q.number), Array.from({ length: 11 }, (_, i) => i + 1));
    const s1 = att.sections[0].questions; const s2 = att.sections[1].questions;
    assert.equal(s1.length, 10); assert.equal(s2.length, 1, 'không trộn câu qua section khác');
    assert.equal(s2[0].content.prompt, 'S2 only');
    // Câu cùng nhóm đứng liền nhau
    for (const gid of [g1, g2]) {
      const idx = s1.map((q, i) => (q.groupId === gid ? i : -1)).filter((i) => i >= 0);
      assert.equal(idx.at(-1) - idx[0], idx.length - 1, `nhóm ${gid} phải liền nhau`);
    }
    assert.equal(s1.filter((q) => q.groupId === g1).length, 4); assert.equal(s1.filter((q) => q.groupId === g2).length, 3);
    // Tập câu không đổi, lựa chọn chỉ đổi thứ tự (không mất/thêm); T/F/NG giữ nguyên
    assert.deepEqual([...first].sort(), [...[0, 1, 2, 3].map((i) => `G1 Q${i}`), ...[0, 1, 2].map((i) => `G2 Q${i}`), 'Single 0', 'Single 1', 'Single 2', 'S2 only'].sort());
    for (const q of questionsOf(att)) {
      const vals = q.content.options.map((o) => o.value);
      if (q.type === 'true_false_not_given') assert.deepEqual(vals, ['TRUE', 'FALSE', 'NOT GIVEN'], 'T/F/NG không trộn');
      else { assert.deepEqual([...vals].sort(), ['A', 'B', 'C', 'D']); optionOrders.add(vals.join('')); }
    }
    assert.ok(att.sections[0].groups.length === 2 && att.sections[0].groups.every((g) => g.passageText?.startsWith('Passage')), 'đoạn đọc chỉ gửi một lần cho mỗi nhóm');
    assertNoLeak(att, 'trộn');
    orders.push(first.join('|'));
    await w.ok(w.submit(att.id), 200);
  }
  assert.ok(new Set(orders).size > 1, 'mỗi lượt có seed riêng nên thứ tự phải khác nhau giữa các lượt');
  assert.ok(optionOrders.size > 1, 'lựa chọn cũng được trộn');
});

test('Không trộn khi đề không bật randomize/shuffle: giữ đúng thứ tự trong đề và thứ tự lựa chọn gốc', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  assert.deepEqual(questionsOf(att).map((q) => q.id), t.aq);
  assert.deepEqual(questionsOf(att)[0].content.options.map((o) => o.value), ['A', 'B', 'C', 'D']);
});

// ============================================================================================
// E. SNAPSHOT VÀ AUDIO
// ============================================================================================
test('Snapshot: sửa/lưu trữ câu hỏi gốc không làm đổi bài đang làm', async () => {
  const w = await world();
  const t = await mkPublished(w);
  const att = (await w.start(t.id)).body.data;
  const before = JSON.stringify(questionsOf(att).map((q) => q.content));
  await w.ok(w.call('patch', `/questions/${t.srcIds[0]}`, w.tokens.teacherA, { content: { prompt: 'ĐÃ SỬA SAU KHI PUBLISH', responseType: 'single_choice', options: opts('A', 'B', 'C', 'D') } }), 200);
  await w.ok(w.call('patch', `/questions/${t.srcIds[1]}`, w.tokens.teacherA, { status: 'archived' }), 200);
  const got = (await w.getAttempt(att.id)).body.data;
  assert.equal(JSON.stringify(questionsOf(got).map((q) => q.content)), before);
  assert.ok(!JSON.stringify(got).includes('ĐÃ SỬA'));
});

test('Audio bài nghe: chỉ học viên đã có lượt làm của đề chứa audio mới phát được (kể cả khi tệp private)', async () => {
  const w = await world();
  const A = w.tokens.teacherA;
  const mp3 = (await request(w.app).post('/api/v1/files').set(bearer(A)).field('purpose', 'listening_audio')
    .attach('file', fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.mp3')), { filename: 'nghe.mp3' })).body.data;
  assert.equal(mp3.accessLevel, 'private');
  const g = await w.ok(w.call('post', '/question-groups', A, { skillCode: 'listening', title: 'Section 1', audioFileId: mp3.id, status: 'published' }));
  const q = await mkQ(w, fb({ skillCode: 'listening', groupId: g.id }));
  const a = await w.ok(w.call('post', '/assessments', A, { classId: w.classA.id, title: 'Listening', type: 'mock_test', timeLimitMinutes: 30 }));
  const sid = (await w.ok(w.call('post', `/assessments/${a.id}/sections`, A, { skillCode: 'listening', title: 'L' }))).sections[0].id;
  await w.ok(w.call('post', `/assessments/${a.id}/sections/${sid}/questions`, A, { questionIds: [q] }));
  await w.ok(w.call('post', `/assessments/${a.id}/publish`, A), 200);
  await w.ok(w.call('post', `/classes/${w.classA.id}/enrollments`, w.tokens.admin, { studentId: w.users.student2.userId }));

  const url = (who) => w.call('post', `/files/${mp3.id}/access-url`, w.tokens[who]);
  assert.equal((await url('student1')).status, 403, 'chưa bắt đầu: chưa được nghe');
  const att = (await w.start(a.id)).body.data;
  assert.equal(att.sections[0].groups[0].audioFileId, mp3.id, 'FE lấy audioFileId từ nhóm');
  assert.equal(att.sections[0].groups[0].hasAudio, true);
  assert.equal((await url('student1')).status, 200, 'đã có lượt làm: được nghe');
  assert.equal((await url('student2')).status, 403, 'học viên khác chưa làm bài: không nghe được');
  assert.equal((await url('teacherB')).status, 403);
  assertNoLeak(att, 'listening');
  // Audio KHÁC (không thuộc đề) vẫn bị chặn với học viên đang làm bài
  const other = (await request(w.app).post('/api/v1/files').set(bearer(A)).field('purpose', 'listening_audio')
    .attach('file', fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.mp3')), { filename: 'khac.mp3' })).body.data;
  assert.equal((await w.call('post', `/files/${other.id}/access-url`, w.tokens.student1)).status, 403);
});
