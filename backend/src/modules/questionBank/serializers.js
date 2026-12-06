'use strict';
/**
 * Hai "mặt nhìn" của câu hỏi. Đây là hàng rào chống lộ đáp án:
 *  - toStudentQuestion: dùng cho mọi API trả đề cho HỌC VIÊN. Dùng danh sách trắng field, KHÔNG BAO GIỜ có
 *    answerKey / acceptedAnswers / explanation / rubric / correct flag.
 *  - toStaffQuestion: dùng cho Admin/Giáo viên (soạn đề, chấm bài).
 * Quy tắc: API dành cho học viên phải đi qua toStudentQuestion; không trả thẳng dòng DB hay content/answerKey thô.
 */
function toStudentQuestion(q) {
  const c = q.content;
  return {
    id: q.questionId,
    type: q.type,
    position: q.groupPosition ?? null,
    points: q.points,
    content: {
      prompt: c.prompt,
      responseType: c.responseType,
      ...(c.options ? { options: c.options.map((o) => ({ value: o.value, text: o.text })) } : {}),
      // maxWords là hướng dẫn cho người làm bài ("không quá N từ"), không phải đáp án.
      ...(c.maxWords !== undefined ? { maxWords: c.maxWords } : {}),
      // selectCount (multiple_select) là hướng dẫn "chọn N đáp án" cho học viên, không phải đáp án.
      ...(c.selectCount !== undefined ? { selectCount: c.selectCount } : {}),
      // minWords (essay) là hướng dẫn "viết ít nhất N từ" cho học viên, không phải đáp án.
      ...(c.minWords !== undefined ? { minWords: c.minWords } : {}),
      // file_submission (Speaking): học viên cần biết nộp được mấy tệp, loại nào và thời lượng gợi ý (đều là hướng dẫn, không phải đáp án).
      ...(c.maxFiles !== undefined ? { maxFiles: c.maxFiles } : {}),
      ...(c.allowedExtensions !== undefined ? { allowedExtensions: c.allowedExtensions } : {}),
      ...(c.maxDurationSeconds !== undefined ? { maxDurationSeconds: c.maxDurationSeconds } : {}),
      ...(c.placeholder !== undefined ? { placeholder: c.placeholder } : {}),
    },
  };
}

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

// Mặt nhìn của STAFF: có đáp án và giải thích. KHÔNG dùng cho API của học viên.
function toStaffQuestion(q) {
  return {
    ...toStudentQuestion(q),
    externalId: q.externalId ?? null,
    skill: q.skillCode ?? null,
    topicId: q.topicId ?? null,
    groupId: q.groupId ?? null,
    groupPosition: q.groupPosition ?? null, // trùng giá trị với `position`; có để đối xứng với tên field khi tạo/sửa
    difficulty: q.difficulty,
    status: q.status,
    answerKey: q.answerKey,
    // Rubric chỉ dành cho staff (các tiêu chí chấm). Học viên không nhận qua serializer này.
    rubric: q.rubric ?? null,
    explanation: q.explanation ?? null,
    createdBy: q.createdBy ?? null,
    createdAt: iso(q.createdAt),
    updatedAt: iso(q.updatedAt),
  };
}

// Nhóm câu hỏi cho STAFF (chi tiết đầy đủ). questions (tùy chọn) là danh sách câu đã ở dạng staff.
function toStaffGroup(g, questions) {
  return {
    id: g.groupId, externalId: g.externalId ?? null, skill: g.skillCode, topicId: g.topicId ?? null,
    title: g.title, instructions: g.instructions ?? null, passageText: g.passageText ?? null,
    audioFileId: g.audioFileId ?? null, status: g.status,
    ...(g.questionCount !== undefined ? { questionCount: g.questionCount } : {}),
    ...(questions ? { questions: questions.map(toStaffQuestion) } : {}),
    createdBy: g.createdBy ?? null, createdAt: iso(g.createdAt), updatedAt: iso(g.updatedAt),
  };
}

// Nhóm câu hỏi (đoạn đọc/audio) dành cho học viên: chỉ nội dung hiển thị, không có audio_file_id nội bộ.
function toStudentGroup(g, questions) {
  return {
    id: g.groupId, title: g.title, instructions: g.instructions ?? null, passageText: g.passageText ?? null,
    hasAudio: g.audioFileId != null,
    questions: questions.map(toStudentQuestion),
  };
}

module.exports = { toStudentQuestion, toStaffQuestion, toStaffGroup, toStudentGroup };
