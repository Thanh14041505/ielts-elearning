'use strict';
/**
 * Định dạng Excel của IMPORT HỌC VIÊN (M12 phần 2): danh sách cột, bộ phân tích sheet và hàm QUYẾT ĐỊNH ghi gì.
 * Cả hai đều là hàm THUẦN (không đụng DB/tệp) để bản MySQL và bản giả lập trong test dùng chung đúng một bộ luật,
 * giống cách `questionExcel` + `importPlan` làm cho ngân hàng câu hỏi.
 *
 * QUY TẮC ĐÃ CHỐT (PRD 13.3):
 *  - Cột: email, fullName, phone, classCode (ghi danh luôn nếu có classCode).
 *  - Mật khẩu tạm do SERVER sinh, trả MỘT lần ở response; tệp import KHÔNG BAO GIỜ chứa mật khẩu.
 *  - Cả tệp được kiểm tra trước khi ghi: một dòng sai thì không có tài khoản/ghi danh nào được tạo.
 *  - Import lại cùng tệp không tạo trùng: email đã có (là học viên đang hoạt động) chỉ được GHI DANH thêm, KHÔNG bị đổi
 *    mật khẩu hay hồ sơ (import không phải đường để chiếm/ghi đè tài khoản có sẵn).
 *  - Giới hạn riêng cho học viên: tối đa MAX_STUDENT_ROWS dòng (ít hơn câu hỏi) vì mỗi tài khoản mới phải băm mật khẩu bằng bcrypt.
 */
const { email: emailSchema, fullName: fullNameSchema, phone: phoneSchema } = require('../../validators/commonValidators');
const { readTable, isBlankRow } = require('./questionExcel');

const SHEET_STUDENTS = 'Students';
const MAX_STUDENT_ROWS = 500;
const CLASS_CODE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/; // cùng quy tắc mã lớp khi tạo lớp (validators/learningValidators), mã lớp luôn viết HOA

const STUDENT_COLUMNS = Object.freeze([
  { key: 'email', required: true, desc: 'Email đăng nhập (duy nhất). Email đã có tài khoản học viên sẽ KHÔNG bị tạo lại hay đổi mật khẩu; chỉ được ghi danh thêm vào lớp.' },
  { key: 'fullName', required: true, desc: 'Họ và tên (tối đa 150 ký tự). Với email đã có tài khoản, cột này bị bỏ qua (không ghi đè hồ sơ).' },
  { key: 'phone', desc: 'Số điện thoại (có thể bỏ trống).' },
  { key: 'classCode', desc: 'Mã lớp để ghi danh luôn (không phân biệt hoa/thường). Bỏ trống = chỉ tạo tài khoản, chưa vào lớp.' },
]);

/** Phân tích sheet Students thành các dòng sạch + lỗi theo dòng/cột. `ref` giữ số dòng THẬT trong Excel để báo lỗi đúng chỗ. */
function parseStudentWorkbook(sheets) {
  const errors = [];
  const sheet = sheets.find((s) => s.sheet.trim().toLowerCase() === SHEET_STUDENTS.toLowerCase());
  if (!sheet) {
    errors.push({ sheet: null, row: null, field: null, message: `The workbook must contain a sheet named "${SHEET_STUDENTS}".` });
    return { rows: [], errors, totalRows: 0 };
  }
  const table = readTable(SHEET_STUDENTS, sheet.data, STUDENT_COLUMNS, MAX_STUDENT_ROWS, errors);
  if (table.nonBlank === 0 && !table.fatal) errors.push({ sheet: SHEET_STUDENTS, row: null, field: null, message: 'The sheet has no data rows.' });

  const rows = []; const seenEmail = new Map();
  const add = (row, field, message) => errors.push({ sheet: SHEET_STUDENTS, row, field, message });
  for (const { row, raw } of table.rows) {
    let ok = true;
    const em = emailSchema.safeParse(raw.email ?? '');
    if (!em.success) { add(row, 'email', 'A valid email address is required.'); ok = false; }
    const fn = fullNameSchema.safeParse(raw.fullName ?? '');
    if (!fn.success) { add(row, 'fullName', 'Full name is required (1-150 characters).'); ok = false; }
    let phone = null;
    if (raw.phone) { const p = phoneSchema.safeParse(raw.phone); if (p.success) phone = p.data; else { add(row, 'phone', 'Invalid phone number.'); ok = false; } }
    let classCode = null;
    if (raw.classCode) {
      classCode = raw.classCode.toUpperCase();
      if (!CLASS_CODE.test(classCode)) { add(row, 'classCode', 'Invalid class code (letters, digits, "-" and "_" only).'); ok = false; }
    }
    if (!ok) continue;
    if (seenEmail.has(em.data)) { add(row, 'email', `Duplicate email "${em.data}" (first used in row ${seenEmail.get(em.data)}).`); continue; }
    seenEmail.set(em.data, row);
    rows.push({ ref: { sheet: SHEET_STUDENTS, row }, email: em.data, fullName: fn.data, phone, classCode });
  }
  return { rows, errors, totalRows: rows.length };
}

/**
 * Quyết định ghi gì. Đầu vào là hiện trạng DB do repository đọc (và KHÓA trong transaction):
 *  existingUsers: Map(email -> { userId, roleCode, status })
 *  classes:       Map(classCode -> { classId, status, capacity|null, activeCount })
 *  enrollments:   Map(`${classId}:${studentId}` -> status)
 * Sĩ số: mỗi lớp chỉ nhận thêm tới `capacity` (đếm cả những người sẽ được thêm ở các dòng phía trên), đúng quy tắc của POST /classes/:id/enrollments.
 */
function decideStudentImport({ rows, existingUsers, classes, enrollments }) {
  const errors = []; const ops = [];
  const E = (ref, field, message) => errors.push({ sheet: ref.sheet, row: ref.row, field, message });
  const counts = { usersCreated: 0, usersExisting: 0, enrollmentsCreated: 0, enrollmentsSkipped: 0 };
  const planned = new Map(); // classId -> số ghi danh active sẽ thêm trong lần import này

  for (const r of rows) {
    let bad = false;
    const ex = existingUsers.get(r.email);
    if (ex) {
      if (ex.roleCode !== 'student') { E(r.ref, 'email', `"${r.email}" belongs to a ${ex.roleCode} account, not a student.`); bad = true; }
      else if (ex.status !== 'active') { E(r.ref, 'email', `The account "${r.email}" is ${ex.status}; unlock it before importing.`); bad = true; }
    }
    let cls = null;
    if (r.classCode) {
      cls = classes.get(r.classCode);
      if (!cls) { E(r.ref, 'classCode', `Class "${r.classCode}" does not exist.`); bad = true; }
      else if (cls.status === 'completed' || cls.status === 'archived') { E(r.ref, 'classCode', `Class "${r.classCode}" is ${cls.status}; students cannot be enrolled.`); bad = true; }
    }
    if (bad) continue;

    let enroll = null;
    if (cls) {
      const current = ex ? enrollments.get(`${cls.classId}:${ex.userId}`) : undefined;
      if (current && current !== 'withdrawn') enroll = 'already_enrolled'; // active hoặc completed: không làm gì
      else {
        const add = planned.get(cls.classId) ?? 0;
        if (cls.capacity !== null && cls.activeCount + add >= cls.capacity) { E(r.ref, 'classCode', `Class "${r.classCode}" has reached its capacity (${cls.capacity}).`); continue; }
        planned.set(cls.classId, add + 1);
        enroll = current === 'withdrawn' ? 'reactivated' : 'created';
      }
    }
    if (ex) counts.usersExisting += 1; else counts.usersCreated += 1;
    if (enroll === 'already_enrolled') counts.enrollmentsSkipped += 1; else if (enroll) counts.enrollmentsCreated += 1;
    ops.push({ ref: r.ref, email: r.email, fullName: r.fullName, phone: r.phone, classCode: r.classCode, classId: cls?.classId ?? null, userId: ex?.userId ?? null, create: !ex, enroll });
  }
  errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
  return { errors, ops, counts };
}

module.exports = { STUDENT_COLUMNS, SHEET_STUDENTS, MAX_STUDENT_ROWS, parseStudentWorkbook, decideStudentImport, isBlankRow };
