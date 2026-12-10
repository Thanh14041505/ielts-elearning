'use strict';
/**
 * Hai "mặt nhìn" của đề thi:
 *  - toStaffAssessment: Admin/Manager/giáo viên của lớp. Có nội dung câu hỏi VÀ đáp án.
 *    Đề NHÁP đọc từ câu hỏi "sống"; đề ĐÃ PUBLISH đọc từ SNAPSHOT (sửa câu hỏi gốc không làm đổi đề).
 *  - toStudentAssessment: học viên. CHỈ thông tin đề (tên, thời gian, số lượt, các section và số câu).
 *    Không có câu hỏi, đoạn đọc, đáp án; nội dung chỉ được trả khi học viên bắt đầu làm bài (bước sau), qua serializer riêng.
 */
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

// 'not_open_yet' | 'open' | 'closed' do SERVER tính theo giờ server, FE không tự tính.
function availability(a, now) {
  if (a.opensAt && now < new Date(a.opensAt)) return 'not_open_yet';
  if (a.closesAt && now >= new Date(a.closesAt)) return 'closed';
  return 'open';
}

const toGroupView = (g) => (g ? {
  id: g.groupId, title: g.title ?? null, instructions: g.instructions ?? null, passageText: g.passageText ?? null,
  audioFileId: g.audioFileId ?? null, groupPosition: g.groupPosition ?? null,
} : null);

// Điểm hiển thị: đề đã publish dùng điểm đã đóng băng; đề nháp dùng điểm hiện tại của câu hỏi (đúng như sẽ được snapshot khi publish).
const displayPoints = (item, published) => (published ? item.points : item.live?.points ?? item.points);

function toStaffItem(item, published) {
  // Đề đã publish: LUÔN dùng snapshot. Đề nháp: dùng bản sống để giáo viên xem trước.
  const src = published ? item.snapshot : item.live;
  return {
    id: item.assessmentQuestionId, questionId: item.questionId, position: item.position, type: item.type, points: displayPoints(item, published),
    content: src?.content ?? null, answerKey: src?.answerKey ?? null, explanation: src?.explanation ?? null, group: toGroupView(src?.group),
    ...(published ? {} : { questionStatus: item.live?.status ?? null }),
  };
}

function baseFields(a) {
  return {
    id: a.assessmentId, classId: a.classId, className: a.className, isPublicPractice: a.isPublicPractice, title: a.title, description: a.description ?? null,
    type: a.type, instructions: a.instructions ?? null, timeLimitMinutes: a.timeLimitMinutes ?? null, opensAt: iso(a.opensAt), closesAt: iso(a.closesAt),
    maxAttempts: a.maxAttempts, releasePolicy: a.releasePolicy, resultsReleased: a.resultsReleased,
    randomizeQuestions: a.randomizeQuestions, shuffleOptions: a.shuffleOptions, status: a.status, publishedAt: iso(a.publishedAt),
  };
}

function toStaffAssessment(a, { sections, items, summary } = {}) {
  const published = a.status !== 'draft' && a.publishedAt != null;
  const out = {
    ...baseFields(a), selectionCriteria: a.selectionCriteria ?? null,
    createdBy: a.createdBy, createdAt: iso(a.createdAt), updatedAt: iso(a.updatedAt),
  };
  if (sections) {
    out.sections = sections.map((s) => ({
      id: s.sectionId, skill: s.skillCode, title: s.title, instructions: s.instructions ?? null, position: s.position, timeLimitMinutes: s.timeLimitMinutes ?? null,
      questions: items.filter((i) => i.sectionId === s.sectionId).map((i) => toStaffItem(i, published)),
    }));
    out.questionCount = items.length;
    out.totalPoints = items.reduce((n, i) => n + displayPoints(i, published), 0);
  } else if (summary) {
    // Danh sách đề: không kèm cây phần/câu nhưng có số liệu tổng hợp để màn hình hiển thị "n câu · m điểm" mà không phải gọi thêm.
    Object.assign(out, summary);
  }
  return out;
}

function toStudentAssessment(a, now, { sections, items, summary } = {}) {
  const out = { ...baseFields(a), availability: availability(a, now) };
  if (sections) {
    out.sections = sections.map((s) => ({
      id: s.sectionId, skill: s.skillCode, title: s.title, instructions: s.instructions ?? null, position: s.position,
      timeLimitMinutes: s.timeLimitMinutes ?? null, questionCount: items.filter((i) => i.sectionId === s.sectionId).length,
    }));
    out.questionCount = items.length;
    out.totalPoints = items.reduce((n, i) => n + i.points, 0);
  } else if (summary) {
    Object.assign(out, summary);
  }
  return out;
}

module.exports = { toStaffAssessment, toStudentAssessment, availability };
