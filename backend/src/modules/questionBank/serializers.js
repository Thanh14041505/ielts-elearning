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
      ...(c.placeholder !== undefined ? { placeholder: c.placeholder } : {}),
    },
  };
}

function toStaffQuestion(q) {
  return {
    ...toStudentQuestion(q),
    externalId: q.externalId ?? null,
    difficulty: q.difficulty,
    status: q.status,
    answerKey: q.answerKey,
    explanation: q.explanation ?? null,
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

module.exports = { toStudentQuestion, toStaffQuestion, toStudentGroup };
