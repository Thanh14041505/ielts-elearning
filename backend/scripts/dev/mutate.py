#!/usr/bin/env python3
"""
Bộ chạy KIỂM TRA ĐỘT BIẾN (mutation testing thủ công) cho backend.

Ý đồ: cố ý PHÁ từng kiểm soát bảo mật/nghiệp vụ (đổi một đoạn mã) rồi chạy test; nếu test vẫn xanh thì test đó CHƯA bảo vệ kiểm soát này.
Đã dùng suốt M7-M9c và tìm ra nhiều chỗ test yếu (và một lỗi đồng thời thật ở chấm tay).

Cách dùng (từ thư mục backend/):
  python3 scripts/dev/mutate.py "M9c:"                 # chỉ các đột biến có tên chứa chuỗi này (có thể truyền nhiều chuỗi)
  MODE=mem python3 scripts/dev/mutate.py "M9b:"        # chỉ nhóm chạy bằng bản giả lập (nhanh)
  MODE=db  python3 scripts/dev/mutate.py "M9b:"        # chỉ nhóm cần MySQL thật (chậm: ~40-70 giây mỗi đột biến)
  DB=mariadb MODE=db python3 scripts/dev/mutate.py "R11:"   # như trên nhưng dùng MariaDB (máy đang cài MariaDB thay vì MySQL)
In ra: "BẮT ĐƯỢC" (tốt) hoặc "!!! KHÔNG BỊ BẮT !!!" (cần thêm/siết test, hoặc là đột biến TƯƠNG ĐƯƠNG vì có lớp bảo vệ dư thừa).
"KHÔNG ÁP DỤNG ĐƯỢC" = đoạn mã gốc đã đổi sau khi refactor (đột biến lỗi thời, bỏ qua được).

LƯU Ý QUAN TRỌNG:
 - Mỗi đột biến sửa file nguồn rồi KHÔI PHỤC ngay sau khi chạy. Nếu lệnh bị dừng giữa chừng (vd quá giới hạn thời gian của công cụ),
   một file có thể còn dính đột biến: chạy `python3 scripts/dev/mutate.py --check` để quét và tìm file còn dính, rồi sửa tay.
 - Chạy theo LÔ NHỎ (<= 3 đột biến MODE=db hoặc cả nhóm MODE=mem mỗi lệnh) để không vượt giới hạn thời gian một lệnh (~300 giây).
 - Muốn thêm đột biến: thêm một dòng (tên, file, đoạn gốc, đoạn thay, 'mem'|'db') vào danh sách MUT bên dưới.
"""
import os, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))   # thư mục backend/
# DB=mariadb để chạy nhóm 'db' trên MariaDB (mặc định MySQL). Máy chỉ cài được MỘT trong hai nên chọn theo cái đang cài.
WITH_MYSQL = os.path.join(ROOT, 'scripts', 'dev', 'with-mariadb.sh' if os.environ.get('DB') == 'mariadb' else 'with-mysql.sh')

MUT=[
 # (tên, file, cũ, mới, chế độ: mem|db)
 ('Autosave nhận cả khi quá ân hạn','src/services/attemptService.js',"locked.status !== 'in_progress' ? 'closed' : pastGrace(locked, at) ? 'expired' : null","locked.status !== 'in_progress' ? 'closed' : null",'mem'),
 ('Tự chốt dùng giờ request thay vì deadline','src/services/attemptService.js',"const autoDecision = (attempt) => ({ status: 'auto_submitted', submittedAt: new Date(attempt.deadlineAt) });","const autoDecision = (attempt) => ({ status: 'auto_submitted', submittedAt: now() });",'mem'),
 ('Bỏ kiểm tra chủ sở hữu lượt','src/services/attemptService.js',"if (!attempt || attempt.studentId !== actor.userId) throw","if (!attempt) throw",'mem'),
 ('Bỏ kiểm tra cửa sổ mở/đóng','src/services/attemptService.js',"if (window === 'closed') throw","if (false) throw",'mem'),
 ('Bỏ kiểm tra ghi danh lớp','src/services/attemptService.js',"|| !(await enrollmentRepo.hasViewingEnrollment(a.classId, actor.userId))) throw errors.forbidden();\n      }\n      const at","|| false) throw errors.forbidden();\n      }\n      const at",'mem'),
 ('Deadline không bị closesAt cắt','src/modules/attempt/ordering.js',"if (assessment.closesAt) candidates.push(new Date(assessment.closesAt).getTime());","",'mem'),
 ('Nhóm câu bị tách rời khi trộn','src/modules/attempt/ordering.js',"list = shuffled(blocks, rngFor(seed, `section:${section.sectionId}`))\n        .flatMap((b) => (b.key.startsWith('g') ? shuffled(b.items, rngFor(seed, `group:${b.key}:${section.sectionId}`)) : b.items));","list = shuffled(list, rngFor(seed, `section:${section.sectionId}`));",'mem'),
 ('Thứ tự trộn không dùng seed của lượt (đổi mỗi lần tải)','src/modules/attempt/ordering.js',"function rngFor(seed, key) {\n  let h = 0x811c9dc5;","function rngFor(seed, key) {\n  seed = Math.random();\n  let h = 0x811c9dc5;",'mem'),
 ('Lộ đáp án trong mặt nhìn học viên','src/modules/attempt/attemptView.js',"return { ...q, number,","return { ...q, answerKey: it.snapshot.answerKey, number,",'mem'),
 ('Lộ giải thích trong mặt nhìn học viên','src/modules/attempt/attemptView.js',"return { ...q, number,","return { ...q, hint: it.snapshot.explanation, number,",'mem'),
 ('Đọc câu hỏi "sống" thay vì snapshot','src/repositories/assessmentRepository.js',"const [rows] = await pool.execute('SELECT aq.* FROM assessment_questions aq WHERE aq.assessment_id = ? ORDER BY aq.section_id, aq.position', [assessmentId]);\n      return rows.map(mapItem);","return this.listItems(assessmentId).then((r) => r.map((i) => ({ ...i, snapshot: { ...i.live } })));",'db'),
 ('Bỏ quyền nghe audio theo lượt làm','src/services/fileService.js',"if (actor.role === 'student' && file.purpose === 'listening_audio' && await attemptRepo.studentHasAttemptWithAudio(actor.userId, file.fileId)) return true;","",'mem'),
 ('Cấp quyền audio cho mọi học viên','src/services/fileService.js',"await attemptRepo.studentHasAttemptWithAudio(actor.userId, file.fileId)) return true;","true) return true;",'mem'),
 ('Nộp lần hai đổi submitted_at (không idempotent)','src/repositories/attemptRepository.js',"if (attempt.status !== 'in_progress') return { attempt, changed: false };","",'db'),
 ('Autosave không khóa dòng (bỏ FOR UPDATE)','src/repositories/attemptRepository.js',"const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);\n        if (!rows[0]) return { ok: false, reason: 'not_found' };","const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);\n        if (!rows[0]) return { ok: false, reason: 'not_found' };",'db'),
 ('Bắt đầu không tuần tự hóa theo học viên','src/repositories/attemptRepository.js',"await conn.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [studentId]);","",'db'),
 ('Bỏ kiểm tra số lượt tối đa','src/repositories/attemptRepository.js',"if (Number(agg.n) >= maxAttempts) return { limitReached: true };","",'db'),
 ('Finalize không khóa dòng (bỏ FOR UPDATE)','src/repositories/attemptRepository.js',"const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);\n        if (!rows[0]) return null;","const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);\n        if (!rows[0]) return null;",'db'),
 ('Autosave bỏ qua lượt đã nộp','src/services/attemptService.js',"locked.status !== 'in_progress' ? 'closed' : pastGrace","false ? 'closed' : pastGrace",'mem'),
('M8: manual tự công bố','src/modules/attempt/release.js',"      return { released: false, reason: 'waiting_for_teacher', releasesAt: null };","      return { released: true, reason: 'waiting_for_teacher', releasesAt: null };",'mem'),
 ('M8: after_close mở sớm 1ms (>= thành >)','src/modules/attempt/release.js',"return at.getTime() >= closes.getTime()","return at.getTime() > closes.getTime() - 1000",'mem'),
 ('M8: after_close không closesAt vẫn mở','src/modules/attempt/release.js',"if (!assessment.closesAt) return { released: false, reason: 'no_close_time', releasesAt: null };","if (!assessment.closesAt) return { released: true, reason: 'no_close_time', releasesAt: null };",'mem'),
 ('M8: công bố cả lượt đang làm','src/modules/attempt/release.js',"if (!FINISHED.has(attempt.status)) return { released: false, reason: 'not_submitted', releasesAt: null };","",'mem'),
 ('M8: bỏ resultsReleased override','src/modules/attempt/release.js',"if (assessment.resultsReleased) return { released: true, reason: 'released_by_teacher', releasesAt: null };","",'mem'),
 ('M8: after_grading mở khi còn pending','src/modules/attempt/release.js',"return ['not_required', 'completed'].includes(attempt.gradingStatus)","return true",'mem'),
 ('M8: chuẩn hóa không phân biệt hoa/thường bị bỏ','src/modules/grading/autoGrade.js',".replace(/\\s+/g, ' ').toLowerCase();",".replace(/\\s+/g, ' ');",'mem'),
 ('M8: không gộp khoảng trắng','src/modules/grading/autoGrade.js',".trim().replace(/\\s+/g, ' ')",".trim()",'mem'),
 ('M8: sai cũng được điểm','src/modules/grading/autoGrade.js',"score: isCorrect ? round2(Number(item.points)) : 0","score: round2(Number(item.points))",'mem'),
 ('M8: tỉ lệ đúng không làm tròn','src/modules/attempt/resultView.js',"const round1 = (n) => Math.round(n * 10) / 10;","const round1 = (n) => n;",'mem'),
 ('M8: payload chưa công bố lộ điểm','src/modules/attempt/resultView.js',"released: state.released, releasePolicy: assessment.releasePolicy, releaseReason: state.reason, releasesAt: iso(state.releasesAt),\n  };","released: state.released, releasePolicy: assessment.releasePolicy, releaseReason: state.reason, releasesAt: iso(state.releasesAt), score: attempt.totalScore,\n  };",'mem'),
 ('M8: lịch sử luôn lộ điểm','src/modules/attempt/resultView.js',"score: state.released ? { rawScore","score: true ? { rawScore",'mem'),
 ('M8: kết quả không có đáp án đúng nhưng lộ ở chưa công bố (service bỏ kiểm tra)','src/services/attemptService.js',"if (!state.released) return toResultStatus(attempt, assessment, state);","",'mem'),
 ('M8: submit không chấm','src/services/attemptService.js',"        return { status: 'submitted', submittedAt: deadline && at > deadline ? deadline : floorToSecond(at) };\n      }, gradeAttempt);","        return { status: 'submitted', submittedAt: deadline && at > deadline ? deadline : floorToSecond(at) };\n      });",'mem'),
 ('M8: tự chốt khi hết giờ không chấm','src/services/attemptService.js',"(pastGrace(locked, at) ? autoDecision(locked) : null), gradeAttempt);\n    if (r?.changed) await audit(null, 'attempt.auto_submit', r.attempt, { studentId: r.attempt.studentId, via: 'request' });","(pastGrace(locked, at) ? autoDecision(locked) : null));\n    if (r?.changed) await audit(null, 'attempt.auto_submit', r.attempt, { studentId: r.attempt.studentId, via: 'request' });",'mem'),
 ('M8: quét định kỳ không chấm','src/services/attemptService.js',"(pastGrace(locked, at) ? autoDecision(locked) : null), gradeAttempt);\n        if (r?.changed) { finalized","(pastGrace(locked, at) ? autoDecision(locked) : null));\n        if (r?.changed) { finalized",'mem'),
 ('M8: chấm theo câu gốc thay vì snapshot','src/repositories/attemptRepository.js',"SELECT assessment_question_id, question_type, points, answer_key_snapshot_json FROM assessment_questions WHERE assessment_id = ?","SELECT aq.assessment_question_id, aq.question_type, aq.points, q.answer_key_json AS answer_key_snapshot_json FROM assessment_questions aq JOIN questions q ON q.question_id = aq.question_id WHERE aq.assessment_id = ?",'db'),
 ('M8: chấm làm đổi saved_at','src/repositories/attemptRepository.js',", grading_status = ?, saved_at = saved_at WHERE attempt_id",", grading_status = ? WHERE attempt_id",'db'),
 ('M8: chấm ngoài khóa/transaction (lỗi chấm vẫn chốt)','src/repositories/attemptRepository.js',"const result = grade({ items, answers });","let result; try { result = grade({ items, answers }); } catch (e) { result = { perQuestion: [], objectiveScore: 0, totalScore: 0, maxScore: 0, gradingStatus: 'not_required' }; }",'db'),
 ('M8: điểm tối đa tính sai (bỏ câu bỏ trống)','src/modules/grading/autoGrade.js',"    max += points;\n","    if (answers.has(item.assessmentQuestionId)) max += points;\n",'mem'),
('M9a: matching bị trộn lựa chọn','src/modules/questionBank/questionTypes.js',"const SHUFFLEABLE_OPTION_TYPES = Object.freeze(['multiple_choice']);","const SHUFFLEABLE_OPTION_TYPES = Object.freeze(['multiple_choice', 'matching']);",'mem'),
 ('M9a: autosave không còn coi matching là dạng chọn','src/modules/questionBank/questionTypes.js',"const CHOICE_TYPES = Object.freeze(['multiple_choice', 'true_false_not_given', 'matching']);","const CHOICE_TYPES = Object.freeze(['multiple_choice', 'true_false_not_given']);",'mem'),
 ('M9a: short_answer không còn là dạng gõ chữ','src/modules/questionBank/questionTypes.js',"const TEXT_TYPES = Object.freeze(['fill_blank', 'short_answer']);","const TEXT_TYPES = Object.freeze(['fill_blank']);",'mem'),
 ('M9a: matching hiện acceptedAnswers','src/modules/questionBank/questionTypes.js',"const SHOWS_ACCEPTED_ANSWERS_TYPES = TEXT_TYPES;","const SHOWS_ACCEPTED_ANSWERS_TYPES = [...TEXT_TYPES, 'matching'];",'mem'),
 ('M9a: matching tối đa chỉ 8 lựa chọn','src/modules/questionBank/questionSchemas.js',"options: z.array(option).min(2).max(20) }).strict(),\n  short_answer","options: z.array(option).min(2).max(8) }).strict(),\n  short_answer",'mem'),
 ('M9a: matching cho phép tiêu đề trùng giá trị','src/modules/questionBank/questionSchemas.js',"if (new Set(values.map(normalize)).size !== values.length) add('content.options', 'Option values must be unique.');","",'mem'),
 ('M9a: short_answer không kiểm tra giới hạn số từ','src/modules/questionBank/questionSchemas.js',"if (countWords(v) > ct.maxWords) add(","if (false) add(",'mem'),
 ('M9a: matching không được chấm tự động','src/modules/questionBank/questionTypes.js',"const AUTO_GRADED_TYPES = Object.freeze([...CHOICE_TYPES, ...TEXT_TYPES]);","const AUTO_GRADED_TYPES = Object.freeze(['multiple_choice', 'true_false_not_given', ...TEXT_TYPES]);",'mem'),
('M9b: tổng điểm lượt đọc thường (không FOR UPDATE)','src/repositories/gradingRepository.js',"            WHERE aa.attempt_id = ? AND aq.question_type IN ${MANUAL_IN_SQL} FOR UPDATE`","            WHERE aa.attempt_id = ? AND aq.question_type IN ${MANUAL_IN_SQL}`",'db'),
 ('M9b: đọc câu trả lời khi chấm không khóa','src/repositories/gradingRepository.js',"WHERE aa.answer_id = ? FOR UPDATE`, [answerId]);","WHERE aa.answer_id = ?`, [answerId]);",'db'),
 ('M9b: không khóa dòng lượt khi chấm','src/repositories/gradingRepository.js',"'SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);\n        const [ansRows]","'SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);\n        const [ansRows]",'db'),
 ('M9b: lượt hoàn tất khi mới chấm được một câu','src/repositories/gradingRepository.js',"const gradingStatus = pending === 0 ? 'completed'","const gradingStatus = graded.length > 0 ? 'completed'",'db'),
 ('M9b: lượt xong nhưng không chuyển graded','src/repositories/gradingRepository.js',"SET teacher_score = ?, total_score = ?, grading_status = 'completed', status = 'graded', graded_by = ?, graded_at = ? WHERE attempt_id = ?","SET teacher_score = ?, total_score = ?, grading_status = 'completed', graded_by = ?, graded_at = ? WHERE attempt_id = ?",'db'),
 ('M9b: hàng đợi không giới hạn theo lớp giáo viên','src/repositories/gradingRepository.js',"if (scope.role === 'teacher') { where.push(","if (false) { where.push(",'db'),
 ('M9b: essay bỏ trống cũng chờ chấm','src/repositories/attemptRepository.js',"q.auto ? 'not_required' : 'pending', attemptId, q.assessmentQuestionId]);","'pending', attemptId, q.assessmentQuestionId]);",'db'),
 ('M9b: manager được chấm','src/routes/v1/answerRoutes.js',"authorize('admin', 'teacher'), validate(v.grade)","authorize('admin', 'manager', 'teacher'), validate(v.grade)",'mem'),
 ('M9b: giáo viên lớp khác xem/chấm được','src/services/gradingService.js',"return actor.role === 'teacher' && ctx.assessment.classId != null && classRepo.isTeacherOfClass(actor.userId, ctx.assessment.classId);","return actor.role === 'teacher';",'mem'),
 ('M9b: bỏ kiểm tra bước 0,5','src/modules/grading/rubrics.js',"if (!isMultipleOf(v, step)) {","if (false) {",'mem'),
 ('M9b: bỏ kiểm tra thiếu tiêu chí','src/modules/grading/rubrics.js',"if (v === undefined) { issues.push({ field: `rubricScores.${k}`, message: 'Score is required for every criterion.' }); continue; }","if (v === undefined) { scores[k] = 0; continue; }",'mem'),
 ('M9b: điểm câu bỏ qua points','src/modules/grading/rubrics.js',"return round2((average / rubric.scale.max) * Number(points));","return round2(average);",'mem'),
 ('M9b: audit ghi cả nhận xét','src/services/gradingService.js',"regrade: saved.previous.gradingStatus === 'graded' },","regrade: saved.previous.gradingStatus === 'graded', feedback },",'mem'),
 ('M9b: essay chưa chấm hiện 0 điểm','src/modules/attempt/resultView.js',"const score = pending ? null : (saved?.finalScore ?? 0);","const score = saved?.finalScore ?? 0;",'mem'),
 ('M9b: có tỉ lệ khi còn câu chờ chấm','src/modules/attempt/resultView.js',"percentage: complete ? percentage(attempt.totalScore, attempt.maxScore) : null, complete,","percentage: percentage(attempt.totalScore, attempt.maxScore), complete,",'mem'),
 ('M9b: essay bỏ trống tính là cần giáo viên','src/modules/grading/autoGrade.js',"hasAnswer ? { auto: false, needsTeacher: true, isCorrect: null, score: null } : { auto: true, needsTeacher: false, isCorrect: null, score: 0 };","{ auto: false, needsTeacher: true, isCorrect: null, score: null };",'mem'),
 ('M9b: lộ rubric cho học viên khi làm bài','src/modules/attempt/attemptView.js',"return { ...q, number,","return { ...q, rubric: it.snapshot.rubric, number,",'mem'),
 ('M9b: essay cho phép kỹ năng reading','src/modules/questionBank/questionTypes.js',"const allowedSkillsFor = (type) => (isManualType(type) ? ['writing'] : ['listening', 'reading']);","const allowedSkillsFor = (type) => (isManualType(type) ? ['writing', 'reading'] : ['listening', 'reading']);",'mem'),
 ('M9b: essay cho phép có answerKey','src/modules/questionBank/questionSchemas.js',"const a = isManualType(type) && answerKey === undefined ? { success: true, data: null } : answerKeySchemas[type].safeParse(answerKey);","const a = isManualType(type) ? { success: true, data: null } : answerKeySchemas[type].safeParse(answerKey);",'mem'),
 ('M9b: autosave essay cắt khoảng trắng/xuống dòng','src/services/attemptService.js',"      if (answer.length > 20000) throw invalid('answer', 'The answer is too long (max 20000 characters).');\n      return answer;","      if (answer.length > 20000) throw invalid('answer', 'The answer is too long (max 20000 characters).');\n      return answer.replace(/\\s+/g, ' ').trim();",'mem'),
 ('M9b: bỏ trần 20.000 ký tự','src/services/attemptService.js',"if (answer.length > 20000) throw","if (false) throw",'mem'),
('M9c: giáo viên xem được mọi bài nộp (bỏ phạm vi lớp)','src/services/fileService.js',"await gradingRepo.teacherCanViewAttemptFile(actor.userId, file.fileId)) return true;","true) return true;",'mem'),
 ('M9c: học viên tải tệp nhận xét khi chưa công bố','src/services/fileService.js',"resultReleaseState({ assessment: ctx.assessment, attempt: ctx.attempt, at }).released) return true;","true) return true;",'mem'),
 ('M9c: gắn tệp của người khác','src/services/attemptService.js',"if (!file || file.status !== 'ready' || file.uploadedBy !== actor.userId) throw errors.notFound('File not found.');","if (!file || file.status !== 'ready') throw errors.notFound('File not found.');",'mem'),
 ('M9c: bỏ kiểm tra loại tệp của câu','src/services/attemptService.js',"if (!allowed.includes(file.extension)) throw","if (false) throw",'mem'),
 ('M9c: bỏ giới hạn số tệp (maxFiles)','src/services/attemptService.js',"maxFiles: item.snapshot.content?.maxFiles ?? 1, savedAt","maxFiles: 99, savedAt",'mem'),
 ('M9c: autosave văn bản cho câu file_submission','src/services/attemptService.js',"    if (isFileType(item.type)) throw invalid('answer', 'This question takes a recording file:","    if (false) throw invalid('answer', 'This question takes a recording file:",'mem'),
 ('M9c: gỡ tệp sau khi đã nộp','src/services/attemptService.js',"const done = await attemptRepo.detachFile({ attemptId: attempt.attemptId, assessmentQuestionId, fileId, savedAt: floorToSecond(at), guard: openGuard(at) });","const done = await attemptRepo.detachFile({ attemptId: attempt.attemptId, assessmentQuestionId, fileId, savedAt: floorToSecond(at), guard: () => null });",'mem'),
 ('M9c: payload làm bài lẫn tệp nhận xét','src/modules/attempt/attemptView.js',"for (const f of files.filter((x) => x.kind === 'submission')) filesByQuestion","for (const f of files) filesByQuestion",'mem'),
 ('M9c: tệp nhận xét không cần đúng mục đích','src/services/gradingService.js',"if (file.purpose !== 'feedback') throw","if (false) throw",'mem'),
 ('M9c: không giới hạn 3 tệp nhận xét','src/services/gradingService.js',"answerId, fileId, maxFiles: 3,","answerId, fileId, maxFiles: 999,",'mem'),
 ('M9c: file_submission cho kỹ năng writing','src/modules/questionBank/questionTypes.js',"const allowedSkillsFor = (type) => (type === 'file_submission' ? ['speaking']","const allowedSkillsFor = (type) => (type === 'file_submission' ? ['writing']",'mem'),
 ('M9c: tệp đang dùng vẫn xóa được','tests/helpers/memoryRepos.js',"+ state.attemptFiles.filter((f) => f.fileId === id).length; },","; },",'mem'),
 ('M9c: kết quả không có tệp bài nộp','src/modules/attempt/resultView.js',"...(isFileType(it.type) ? { files: attached.submission } : {","...(isFileType(it.type) ? { files: [] } : {",'mem'),
 ('M9c: chốt lượt không đếm tệp (chấm như bỏ trống)','src/repositories/attemptRepository.js',"          for (const fc of fileCounts) answers.set(Number(fc.assessment_question_id), `${fc.n} file(s)`);","",'db'),
 ('M9c: gắn tệp không khóa dòng lượt','src/repositories/attemptRepository.js',"        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ? FOR UPDATE', [attemptId]);\n        if (!rows[0]) return { ok: false, reason: 'not_found' };\n        const attempt = mapAttempt(rows[0]);\n        const reason = guard(attempt);\n        if (reason) return { ok: false, reason, attempt };\n        await conn.execute('INSERT INTO attempt_answers (attempt_id, assessment_question_id, saved_at) VALUES (?, ?, ?) AS new","        const [rows] = await conn.execute('SELECT * FROM assessment_attempts WHERE attempt_id = ?', [attemptId]);\n        if (!rows[0]) return { ok: false, reason: 'not_found' };\n        const attempt = mapAttempt(rows[0]);\n        const reason = guard(attempt);\n        if (reason) return { ok: false, reason, attempt };\n        await conn.execute('INSERT INTO attempt_answers (attempt_id, assessment_question_id, saved_at) VALUES (?, ?, ?) AS new",'db'),
 ('M9c: bỏ kiểm tra tệp đã dùng ở câu khác','src/repositories/attemptRepository.js',"if (used[0] && Number(used[0].answer_id) !== answerId) return { ok: false, reason: 'file_in_use', attempt };","",'db'),
 ('M9c: bỏ kiểm tra giới hạn số tệp (SQL)','src/repositories/attemptRepository.js',"if (Number(cnt.n) >= maxFiles) return { ok: false, reason: 'limit', attempt };","",'db'),
 ('M9c: quyền xem tệp không theo lớp (SQL)','src/repositories/gradingRepository.js',"WHERE af.file_id = ? AND a.class_id IN (SELECT ct.class_id FROM class_teachers ct WHERE ct.user_id = ?) LIMIT 1`, [fileId, teacherId]);","WHERE af.file_id = ? AND ? > 0 LIMIT 1`, [fileId, teacherId]);",'db'),
 ('M9c: tệp nhận xét không giới hạn (SQL)','src/repositories/gradingRepository.js',"if (Number(cnt.n) >= maxFiles) { await conn.rollback(); return { ok: false, reason: 'limit' }; }","",'db'),
 ('M9c: tệp nhận xét cho học viên khác (SQL)','src/repositories/attemptRepository.js',"WHERE af.file_id = ? AND af.kind = 'feedback' AND att.student_id = ?`, [fileId, studentId]);","WHERE af.file_id = ? AND af.kind = 'feedback' AND att.student_id > 0 AND ? > 0`, [fileId, studentId]);",'db'),

 # ---- AUTH-06 (đổi / đặt lại mật khẩu) ----
 ('AUTH06: đổi mật khẩu không kiểm tra mật khẩu hiện tại','src/services/authService.js',"if (!ok) {\n        throw errors.validation([{ in: 'body', field: 'currentPassword'","if (false) {\n        throw errors.validation([{ in: 'body', field: 'currentPassword'",'mem'),
 ('AUTH06: sai mật khẩu hiện tại trả 401 (FE sẽ tự đăng xuất)','src/services/authService.js',"throw errors.validation([{ in: 'body', field: 'currentPassword', message: 'Mật khẩu hiện tại không đúng' }]);","throw errors.unauthenticated('Mật khẩu hiện tại không đúng');",'mem'),
 ('AUTH06: cho đổi sang đúng mật khẩu cũ','src/services/authService.js',"if (await bcrypt.compare(newPassword, user.passwordHash)) {","if (false) {",'mem'),
 ('AUTH06: đổi mật khẩu không thu hồi phiên cũ','src/services/authService.js',"await refreshTokenRepo.revokeAllForUser(userId, now());\n      const session = await startSession(user, meta);","const session = await startSession(user, meta);",'mem'),
 ('AUTH06: tài khoản bị khóa vẫn đổi được mật khẩu','src/services/authService.js',"if (!user || user.status !== 'active') throw errors.unauthenticated('Session is no longer valid.');\n\n      const ok","if (!user) throw errors.unauthenticated('Session is no longer valid.');\n\n      const ok",'mem'),
 ('AUTH06: Admin tự đặt lại mật khẩu của chính mình','src/services/userService.js',"if (actor.userId === userId) throw errors.forbidden('Use change-password to change your own password.');","",'mem'),
 ('AUTH06: đặt lại mật khẩu không thu hồi phiên','src/services/userService.js',"await refreshTokenRepo.revokeAllForUser(userId, now());\n      await auditRepo.record({\n        actorId: actor.userId, action: 'user.reset_password'","await auditRepo.record({\n        actorId: actor.userId, action: 'user.reset_password'",'mem'),
 ('AUTH06: mọi người dùng được đặt lại mật khẩu','src/routes/v1/userRoutes.js',"router.post('/:id/reset-password', authorize('admin'), ","router.post('/:id/reset-password', ",'mem'),
 ('AUTH06: response mật khẩu tạm không cấm cache','src/controllers/userController.js',"res.set('Cache-Control', 'no-store');","",'mem'),
 ('AUTH06: mật khẩu tạm quá ngắn','src/utils/passwords.js',"function generateTemporaryPassword(length = 14) {","function generateTemporaryPassword(length = 6) {",'mem'),
 ('AUTH06: audit ghi mật khẩu mới','src/services/userService.js',"action: 'user.reset_password', entityType: 'user', entityId: userId, requestId,","action: 'user.reset_password', entityType: 'user', entityId: userId, requestId, details: { temporaryPassword },",'mem'),
 # ---- M12 phần 2: import học viên ----
 # ---- M9d (chọn nhiều đáp án) ----
 ('M9d: trừ điểm/không tính điểm một phần (chỉ tính khi đúng cả bộ)','src/modules/grading/autoGrade.js',"score: full ? round2(Number(item.points)) : round2((Number(item.points) * hits) / correct.size) };","score: full ? round2(Number(item.points)) : 0 };",'mem'),
 ('M9d: điểm một phần chia sai (hits thay vì points*hits/N)','src/modules/grading/autoGrade.js',"round2((Number(item.points) * hits) / correct.size)","round2(Number(item.points) * hits)",'mem'),
 ('M9d: bước chấm không chặn chọn quá N (chọn hết là đủ điểm)','src/modules/grading/autoGrade.js',"|| picked.length > correct.size) return","|| false) return",'mem'),
 ('M9d: chọn lặp một giá trị được tính nhiều lần','src/modules/grading/autoGrade.js',"const picked = Array.isArray(value) ? [...new Set(value.map(normalize))] : [];","const picked = Array.isArray(value) ? value.map(normalize) : [];",'mem'),
 ('M9d: cho chọn quá N đáp án','src/services/attemptService.js',"if (answer.length > content.selectCount) throw","if (false) throw",'mem'),
 ('M9d: cho lưu giá trị ngoài danh sách lựa chọn','src/services/attemptService.js',"if (unknown !== undefined) throw invalid('answer', 'Every selected value","if (false) throw invalid('answer', 'Every selected value",'mem'),
 ('M9d: cho trùng giá trị khi autosave','src/services/attemptService.js',"if (new Set(answer).size !== answer.length) throw invalid('answer', 'The answer contains duplicate values.');","",'mem'),
 ('M9d: không chuẩn hóa thứ tự lưu theo lựa chọn của câu','src/services/attemptService.js',"return answer.length === 0 ? null : order.filter((v) => answer.includes(v));","return answer.length === 0 ? null : answer;",'mem'),
 ('M9d: mảng gửi vào dạng khác lọt xuống (lỗi 500)','src/services/attemptService.js',"if (typeof answer !== 'string') throw invalid('answer', 'This question takes a text answer, not a list.');","",'mem'),
 ('M9d: lộ answerKey của câu cho học viên khi đang làm bài','src/modules/attempt/attemptView.js',"...q, number: first, ...(span > 1 ? { numberEnd: number } : {}), groupId: g?.groupId ?? null,","...q, answerKey: it.snapshot.answerKey, number: first, ...(span > 1 ? { numberEnd: number } : {}), groupId: g?.groupId ?? null,",'mem'),
 ('M9d: câu chọn nhiều không chiếm N số hiển thị','src/modules/attempt/attemptView.js',"const span = isMultiSelectType(it.type) ? it.snapshot.content.selectCount : 1;","const span = 1;",'mem'),
 ('M9d: schema không kiểm tra số đáp án = selectCount','src/modules/questionBank/questionSchemas.js',"if (ak.answers.length !== ct.selectCount) add(","if (false) add(",'mem'),
 ('M9d: schema cho đáp án ngoài danh sách lựa chọn','src/modules/questionBank/questionSchemas.js',"for (const v of ak.answers) if (!values.includes(v)) add(","for (const v of ak.answers) if (false) add(",'mem'),
 ('M9d: điểm mặc định không theo N','src/services/questionBankService.js',"isMultiSelectType(input.type) ? payload.content.selectCount : 1)","isMultiSelectType(input.type) ? 1 : 1)",'mem'),
 ('M9d: Excel không giữ điểm mặc định = N','src/modules/importExport/questionExcel.js',"if (raw.points === '') points = answers.length;","",'mem'),
 ('M12b: giáo viên cũng import được học viên','src/routes/v1/importExportRoutes.js',"const admin = [authenticate, authorize('admin')];","const admin = [authenticate, authorize('admin', 'teacher')];",'mem'),
 ('M12b: import "chiếm" email của giáo viên','src/modules/importExport/studentExcel.js',"if (ex.roleCode !== 'student') {","if (false) {",'mem'),
 ('M12b: tài khoản bị khóa vẫn được ghi danh','src/modules/importExport/studentExcel.js',"else if (ex.status !== 'active') {","else if (false) {",'mem'),
 ('M12b: bỏ kiểm tra sĩ số lớp','src/modules/importExport/studentExcel.js',"if (cls.capacity !== null && cls.activeCount + add >= cls.capacity) {","if (false) {",'mem'),
 ('M12b: ghi danh vào lớp đã hoàn thành/lưu trữ','src/modules/importExport/studentExcel.js',"else if (cls.status === 'completed' || cls.status === 'archived') {","else if (false) {",'mem'),
 ('M12b: không phát hiện email trùng trong tệp','src/modules/importExport/studentExcel.js',"if (seenEmail.has(em.data)) {","if (false) {",'mem'),
 ('M12b: ghi danh lặp khi import lại','src/modules/importExport/studentExcel.js',"if (current && current !== 'withdrawn') enroll = 'already_enrolled'; // active hoặc completed: không làm gì\n      else {","if (false) enroll = 'already_enrolled';\n      else {",'mem'),
 ('M12b: học viên đã rút không được kích hoạt lại','src/modules/importExport/studentExcel.js',"enroll = current === 'withdrawn' ? 'reactivated' : 'created';","enroll = 'created';",'mem'),
 ('M12b: chạy thử vẫn ghi dữ liệu','tests/helpers/memoryRepos.js',"if (plan.errors.length || dryRun) return { errors: plan.errors, counts: plan.counts, ops: plan.ops };\n      for (const op of plan.ops) {\n        if (op.create) {\n          const passwordHash","if (plan.errors.length) return { errors: plan.errors, counts: plan.counts, ops: plan.ops };\n      for (const op of plan.ops) {\n        if (op.create) {\n          const passwordHash",'mem'),
 ('M12b: response import không cấm cache','src/controllers/importExportController.js',"res.set('Cache-Control', 'private, no-store');\n      if (req.body.dryRun)","if (req.body.dryRun)",'mem'),
 ('M12b: audit ghi mật khẩu tạm','src/services/importExportService.js',"details: { status: 'completed', ...c }, requestId });","details: { status: 'completed', ...c, passwords: [...passwords.values()] }, requestId });",'mem'),
 ('M12b: đếm sĩ số bằng đọc ảnh chụp cũ, không khóa (MySQL) [lỗi thật đã gặp]','src/repositories/studentImportRepository.js',"AND status = 'active' FOR UPDATE\", [ids]);","AND status = 'active'\", [ids]);",'db'),
 ('M12b: không khóa dòng lớp khi import (MySQL)','src/repositories/studentImportRepository.js',"WHERE code IN (?) ORDER BY class_id FOR UPDATE'","WHERE code IN (?) ORDER BY class_id'",'db'),
 ('R11: attemptScores lấy nhầm điểm giáo viên','src/services/gradingService.js','teacherScore: ctx.attempt.teacherScore ?? null,','teacherScore: ctx.attempt.objectiveScore ?? null,','mem'),
 ('R11: ?mine=true bị bỏ qua','src/services/discussionService.js','authorId: query.mine ? actor.userId : undefined','authorId: undefined','mem'),
 ('R11: ?q= bị bỏ qua','src/services/discussionService.js','keyword: query.q,','','mem'),
 ('R11: LIKE không thoát % _ (MySQL/MariaDB)','src/repositories/discussionRepository.js',"keyword.replace(/[\\\\%_]/g, '\\\\$&')",'keyword','db'),
 ('R11: ?q= chỉ tìm tiêu đề (MySQL/MariaDB)','src/repositories/discussionRepository.js','(t.title LIKE ? OR t.body LIKE ?)','(t.title LIKE ? OR t.title LIKE ?)','db'),
 ('R11: sắp xếp nhận danh sách có id trùng (MySQL/MariaDB)','src/repositories/assessmentRepository.js','current.length === wanted.length && new Set(wanted).size === wanted.length && current.every(','current.length === wanted.length && current.every(','db'),
 ('R11: sắp xếp câu không dời vị trí tạm (MySQL/MariaDB)','src/repositories/assessmentRepository.js','[REORDER_OFFSET, sectionId, assessmentId]','[0, sectionId, assessmentId]','db'),
 ('R11: nhóm cho đổi type của câu cũ','src/services/questionBankService.js','if (ex && ex.type !== q.type) throw invalid(','if (false) throw invalid(','mem'),
 ('R11: câu cũ bị đặt lại điểm khi không gửi points','src/services/questionBankService.js','q.points ?? ex?.points ??','q.points ??','mem'),
 ('R11: vị trí câu không theo thứ tự mảng','src/services/questionBankService.js','groupPosition: i + 1, type: q.type, difficulty: q.difficulty,\n            content: payload.content','groupPosition: 1, type: q.type, difficulty: q.difficulty,\n            content: payload.content','mem'),
 ('R11: sửa nhóm không kiểm quyền chủ nhóm','src/services/questionBankService.js',"      assertCanEdit(actor, group);\n      if (group.status === 'archived') throw errors.conflict('Cannot change the questions","      if (group.status === 'archived') throw errors.conflict('Cannot change the questions",'mem'),
 ('R11: bỏ chặn đề đã xuất bản (giả lập)','tests/helpers/memoryRepos.js',"const nonDraft = uses.filter((u) => u.status !== 'draft');",'const nonDraft = [];','mem'),
 ('R11: bỏ chặn câu bị bỏ còn trong đề nháp (giả lập)','tests/helpers/memoryRepos.js','const draftHit = uses.filter((u) => removedIds.includes(u.qid));','const draftHit = [];','mem'),
 ('R11: câu bị bỏ không được lưu trữ (giả lập)','tests/helpers/memoryRepos.js','for (const id of removedIds) state.questions2.find','for (const id of []) state.questions2.find','mem'),
 ('R11: bỏ chặn đề đã xuất bản (MySQL/MariaDB)','src/repositories/questionBankRepository.js',"const nonDraft = uses.filter((u) => u.status !== 'draft');",'const nonDraft = [];','db'),
 ('R11: bỏ chặn câu bị bỏ còn trong đề nháp (MySQL/MariaDB)','src/repositories/questionBankRepository.js','const draftHit = uses.filter((u) => removedIds.includes(Number(u.question_id)));','const draftHit = [];','db'),
 ('R11: câu bị bỏ không được lưu trữ (MySQL/MariaDB)','src/repositories/questionBankRepository.js','for (const id of removedIds) await conn.execute(','for (const id of []) await conn.execute(','db'),
 ('R11: bỏ so khớp tập câu hiện có (stale)','src/repositories/questionBankRepository.js',"if (curIds.length !== expectedIds.length || !curIds.every((id) => expectedIds.includes(id))) { await conn.rollback(); return { blocked: 'stale' }; }",'','db'),
]

def check():
    """Quét: đột biến nào có đoạn gốc bị MẤT khỏi file (có thể file còn dính đột biến do lần chạy bị ngắt)."""
    bad = []
    for name, f, old, new, mode in MUT:
        s = open(os.path.join(ROOT, f), encoding='utf-8').read()
        if old not in s and new and new in s:
            bad.append((name, f))   # old mất và new đang có => rất có thể file đang bị đột biến
    print('File nghi còn dính đột biến:' if bad else 'Không file nào còn dính đột biến.')
    for b in bad: print(' ', b)

if '--check' in sys.argv:
    check(); sys.exit(0)

only = [a for a in sys.argv[1:] if not a.startswith('--')]
TESTS_MEM = ['tests/attempts.test.js', 'tests/results.test.js', 'tests/grading.test.js', 'tests/questionTypesM9a.test.js', 'tests/questionBank.test.js',
             'tests/essayGrading.test.js', 'tests/rubrics.test.js', 'tests/speakingGrading.test.js']
TESTS_BY_PREFIX = {'AUTH06': ['tests/passwordManagement.test.js'], 'M12b': ['tests/studentImport.test.js'], 'M9d': ['tests/multipleSelect.test.js'],
                    'R11': ['tests/assessmentStructure.test.js', 'tests/discussions.test.js', 'tests/questionGroupBundle.test.js', 'tests/essayGrading.test.js']}
res = []
for name, f, old, new, mode in MUT:
    if only and not any(o in name for o in only): continue
    if os.environ.get('MODE') and mode != os.environ['MODE']: continue
    p = os.path.join(ROOT, f); src = open(p, encoding='utf-8').read()
    if old not in src: res.append((name, 'KHÔNG ÁP DỤNG ĐƯỢC (đoạn gốc đã đổi)')); continue
    open(p, 'w', encoding='utf-8').write(src.replace(old, new, 1))
    try:
        # Nhóm AUTH06/M12b chỉ cần chạy đúng file test của chúng (nhanh, và không bị nhiễu bởi test nhóm khác).
        tests = TESTS_BY_PREFIX.get(name.split(':')[0], TESTS_MEM)
        extra = [] if name.split(':')[0] in TESTS_BY_PREFIX else ['tests/integration/attempts.integration.js']
        if mode == 'mem':
            r = subprocess.run(['node', '--test'] + tests, cwd=ROOT, capture_output=True, text=True, timeout=110)
        else:
            r = subprocess.run(['bash', WITH_MYSQL, 'node', '--test'] + tests + extra, cwd=ROOT, capture_output=True, text=True, timeout=200)
        res.append((name, 'BẮT ĐƯỢC' if r.returncode != 0 else '!!! KHÔNG BỊ BẮT !!!'))
    finally:
        open(p, 'w', encoding='utf-8').write(src)
for n, s in res: print(f'{s:28} {n}')
