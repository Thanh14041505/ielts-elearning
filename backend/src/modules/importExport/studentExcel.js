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
const { contactEmail, fullName: fullNameSchema, phone: phoneSchema } = require('../../validators/commonValidators');
const { profileFields } = require('../../validators/studentProfileValidators');
const { studentEmail } = require('../../utils/studentIdentity');
const { readTable, cellText, isBlankRow } = require('./questionExcel');

const SHEET_STUDENTS = 'Students';
const SHEET_INPUT = 'INPUT';
const MAX_STUDENT_ROWS = 500;
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/i;

const STUDENT_COLUMNS = Object.freeze([
  { key: 'email', required: true, desc: 'Email đăng nhập (duy nhất). Email đã có tài khoản học viên sẽ KHÔNG bị tạo lại hay đổi mật khẩu; chỉ được ghi danh thêm vào lớp.' },
  { key: 'fullName', required: true, desc: 'Họ và tên (tối đa 150 ký tự). Với email đã có tài khoản, cột này bị bỏ qua (không ghi đè hồ sơ).' },
  { key: 'phone', desc: 'Số điện thoại (có thể bỏ trống).' },
  { key: 'classCode', desc: 'Mã lớp để ghi danh luôn (không phân biệt hoa/thường). Bỏ trống = chỉ tạo tài khoản, chưa vào lớp.' },
]);

const INPUT_COLUMNS = Object.freeze([
  { key: 'sourceOrdinal', header: 'STT' },
  { key: 'familyMiddleName', header: 'Họ và tên đệm' },
  { key: 'givenName', header: 'Tên', required: true },
  { key: 'dateOfBirth', header: 'Ngày, tháng, năm sinh', aliases: ['Ngày/tháng/năm sinh', 'Ngày sinh'] },
  { key: 'placeOfBirth', header: 'Nơi sinh (theo giấy khai sinh)', aliases: ['Nơi sinh'] },
  { key: 'studentCode', header: 'Mã học viên' },
  { key: 'email', header: 'Email' },
  { key: 'phone', header: 'Số điện thoại' },
  { key: 'classCode', header: 'Mã lớp' },
]);

function inputCell(value, key) {
  if (key === 'dateOfBirth' && value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return cellText(value);
}

function inputDate(value) {
  if (!value) return null;
  const parts = /^(\d{2})([-/])(\d{2})\2(\d{4})$/.exec(value);
  return parts ? `${parts[4]}-${parts[3]}-${parts[1]}` : value;
}

/** Phân tích một sheet duy nhất, giữ số dòng Excel thật trong lỗi. */
function parseStudentWorkbook(sheets) {
  const errors = [];
  const sources = sheets.filter(({ sheet }) => ['students', 'input'].includes(sheet.trim().toLowerCase()));
  if (sources.length !== 1) {
    const message = sources.length ? 'Use only one source sheet: Students or INPUT.'
      : 'The workbook must contain a sheet named "Students" or "INPUT".';
    errors.push({ sheet: null, row: null, field: null, message });
    return { rows: [], errors, totalRows: 0 };
  }
  const source = sources[0];
  const input = source.sheet.trim().toLowerCase() === 'input';
  const sheet = input ? SHEET_INPUT : SHEET_STUDENTS;
  const table = readTable(sheet, source.data, input ? INPUT_COLUMNS : STUDENT_COLUMNS, MAX_STUDENT_ROWS, errors,
    input ? { strictColumns: true, readCell: inputCell } : undefined);
  if (table.nonBlank === 0 && !table.fatal) errors.push({ sheet, row: null, field: null, message: 'The sheet has no data rows.' });

  const rows = [];
  const seenEmail = new Map();
  for (const { row, raw } of table.rows) {
    let ok = true;
    const add = (field, message) => { errors.push({ sheet, row, field, message }); ok = false; };
    let email;
    const hasCode = input && Boolean(raw.studentCode);
    const identityField = hasCode ? 'studentCode' : 'email';
    if (hasCode && raw.email) {
      add('studentCode', 'Enter either Email or Mã học viên.');
    } else if (hasCode) {
      if (!CODE.test(raw.studentCode)) add('studentCode', 'Use 2–40 ASCII letters, digits, hyphens or underscores; start with a letter or digit.');
      else email = studentEmail(raw.studentCode);
    } else {
      const em = contactEmail.safeParse(raw.email ?? '');
      if (em.success) email = em.data;
      else add('email', input && !raw.email ? 'Enter Email or Mã học viên.' : 'A valid contact email address is required.');
    }
    const name = input ? [raw.familyMiddleName, raw.givenName].filter(Boolean).join(' ') : raw.fullName;
    const fn = fullNameSchema.safeParse(name ?? '');
    if (!fn.success || (input && !raw.givenName)) add(input ? 'givenName' : 'fullName', 'A name is required (1–150 characters combined).');

    const phone = phoneSchema.safeParse(raw.phone ?? '');
    if (!phone.success) add('phone', 'Invalid phone number.');
    const classCode = raw.classCode?.toUpperCase() || null;
    if (classCode && !CODE.test(classCode)) add('classCode', 'Invalid class code (letters, digits, "-" and "_" only).');
    const dateOfBirth = profileFields.dateOfBirth.safeParse(inputDate(raw.dateOfBirth));
    if (!dateOfBirth.success) add('dateOfBirth', 'Use a valid date (DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD) through today.');
    const placeOfBirth = profileFields.placeOfBirth.safeParse(raw.placeOfBirth ?? null);
    if (!placeOfBirth.success) add('placeOfBirth', 'Place of birth must be at most 200 characters.');
    if (!ok) continue;
    if (seenEmail.has(email)) {
      add(identityField, `Duplicate account identifier (first used in row ${seenEmail.get(email)}).`);
      continue;
    }
    seenEmail.set(email, row);
    const sourceFields = input ? {
      sourceOrdinal: raw.sourceOrdinal || null, familyMiddleName: raw.familyMiddleName || null,
      givenName: raw.givenName, studentCode: raw.studentCode?.toUpperCase() || null,
    } : null;
    rows.push({ ref: { sheet, row }, identityField, email, fullName: fn.data, phone: phone.data || null, classCode,
      dateOfBirth: dateOfBirth.data, placeOfBirth: placeOfBirth.data, source: sourceFields });
  }
  return { rows, errors, totalRows: rows.length, format: input ? 'input' : 'legacy' };
}

/**
 * Quyết định ghi gì. Đầu vào là hiện trạng DB do repository đọc (và KHÓA trong transaction):
 *  existingUsers: Map(email -> { userId, roleCode, status, fullName, dateOfBirth, placeOfBirth })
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
      if (ex.roleCode !== 'student') { E(r.ref, r.identityField ?? 'email', `This identifier belongs to a ${ex.roleCode} account, not a student.`); bad = true; }
      else if (ex.status !== 'active') { E(r.ref, r.identityField ?? 'email', `The account is ${ex.status}; unlock it before importing.`); bad = true; }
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
    const profile = ex ?? r;
    ops.push({
      ref: r.ref, email: r.email, fullName: r.source ? profile.fullName ?? r.fullName : r.fullName, phone: r.phone, classCode: r.classCode,
      dateOfBirth: profile.dateOfBirth ?? null, placeOfBirth: profile.placeOfBirth ?? null, source: r.source,
      classId: cls?.classId ?? null, userId: ex?.userId ?? null, create: !ex, enroll,
    });
  }
  errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
  return { errors, ops, counts };
}

module.exports = { STUDENT_COLUMNS, INPUT_COLUMNS, SHEET_STUDENTS, SHEET_INPUT, MAX_STUDENT_ROWS, parseStudentWorkbook, decideStudentImport, isBlankRow };
