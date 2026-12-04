'use strict';
/**
 * Các hàm THUẦN (không đụng DB, không đọc đồng hồ) cho lượt làm bài: tính deadline và tính thứ tự trộn.
 * Tách riêng để test kỹ bằng dữ liệu giả mà không cần dựng cả API.
 */
const { seededRandom, shuffled } = require('../../services/assessmentService');
const { SHUFFLEABLE_OPTION_TYPES } = require('../questionBank/questionTypes');

/** Cắt phần mili-giây: cột DATETIME chỉ lưu đến giây (MySQL sẽ LÀM TRÒN nếu nhận mili-giây), nên mọi mốc thời gian
 *  của lượt làm bài đều được cắt về giây TRƯỚC khi lưu để bản giả lập và MySQL thật cho cùng kết quả. */
const floorToSecond = (d) => new Date(Math.floor(d.getTime() / 1000) * 1000);

/**
 * Deadline của một lượt (quyết định đã chốt):
 *   deadline = min(thời điểm bắt đầu + thời lượng, closesAt)
 * Thời lượng = timeLimitMinutes của đề; nếu đề không có thì = tổng thời lượng các section NẾU section nào cũng có;
 * nếu vẫn không có thì chỉ theo closesAt; nếu closesAt cũng trống thì KHÔNG có deadline (trả null).
 * Lưu ý: học viên bắt đầu sát giờ đóng đề sẽ có ít thời gian hơn thời lượng chuẩn (bị closesAt cắt) - đúng ý "min".
 */
function computeDeadline(assessment, sections, startedAt) {
  let minutes = assessment.timeLimitMinutes ?? null;
  if (minutes == null && sections.length > 0 && sections.every((s) => s.timeLimitMinutes != null)) {
    minutes = sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0);
  }
  const candidates = [];
  if (minutes != null) candidates.push(startedAt.getTime() + minutes * 60_000);
  if (assessment.closesAt) candidates.push(new Date(assessment.closesAt).getTime());
  if (candidates.length === 0) return null;
  return floorToSecond(new Date(Math.min(...candidates)));
}

// FNV-1a 32 bit: biến (seed, khóa) thành hạt giống riêng, để mỗi section/nhóm/câu có dòng số ngẫu nhiên ĐỘC LẬP.
// Nhờ vậy thứ tự một phần không phụ thuộc vào việc phần khác được duyệt trước hay sau.
function rngFor(seed, key) {
  let h = 0x811c9dc5;
  for (const ch of `${seed}:${key}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return seededRandom(h);
}

/**
 * Thứ tự hiển thị của một lượt, dẫn xuất TỪ shuffle_seed đã lưu (không lưu thứ tự riêng):
 * snapshot của đề đã publish là bất biến và randomizeQuestions/shuffleOptions bị khóa sau publish,
 * nên cùng seed luôn cho cùng thứ tự => học viên tải lại trang vẫn thấy y như cũ.
 *
 * Quy tắc (đã chốt):
 *  - Chỉ trộn câu TRONG TỪNG SECTION; thứ tự section luôn theo `position`.
 *  - Câu cùng một nhóm (cùng đoạn đọc/bài nghe) đứng LIỀN NHAU: trộn thứ tự các "khối" (nhóm hoặc câu lẻ) và trộn câu trong nhóm.
 *  - shuffleOptions chỉ áp dụng cho multiple_choice; true_false_not_given và matching giữ nguyên thứ tự lựa chọn cố định.
 * Trả mảng section, mỗi section có items đã sắp thứ tự (kèm content đã trộn lựa chọn nếu cần).
 */
function orderForAttempt(sections, items, { seed, randomizeQuestions, shuffleOptions }) {
  return sections.map((section) => {
    let list = items.filter((i) => i.sectionId === section.sectionId).sort((a, b) => a.position - b.position);
    if (randomizeQuestions) {
      const blocks = []; const byKey = new Map();
      for (const it of list) {
        const gid = it.snapshot?.group?.groupId ?? null;
        const key = gid == null ? `q${it.assessmentQuestionId}` : `g${gid}`;
        if (!byKey.has(key)) { const b = { key, items: [] }; byKey.set(key, b); blocks.push(b); }
        byKey.get(key).items.push(it);
      }
      list = shuffled(blocks, rngFor(seed, `section:${section.sectionId}`))
        .flatMap((b) => (b.key.startsWith('g') ? shuffled(b.items, rngFor(seed, `group:${b.key}:${section.sectionId}`)) : b.items));
    }
    const ordered = list.map((it) => {
      const content = it.snapshot?.content;
      // Chỉ trộn lựa chọn của các dạng được phép (questionTypes.js): matching và true_false_not_given giữ thứ tự cố định.
      if (shuffleOptions && SHUFFLEABLE_OPTION_TYPES.includes(it.type) && Array.isArray(content?.options)) {
        return { ...it, snapshot: { ...it.snapshot, content: { ...content, options: shuffled(content.options, rngFor(seed, `options:${it.assessmentQuestionId}`)) } } };
      }
      return it;
    });
    return { section, items: ordered };
  });
}

module.exports = { computeDeadline, orderForAttempt, floorToSecond, rngFor };
