'use strict';
/**
 * NGUỒN SỰ THẬT DUY NHẤT về cách hệ thống đối xử với từng dạng câu hỏi (thêm ở M9a).
 *
 * VÌ SAO có file này: trước đây "dạng nào là trắc nghiệm", "dạng nào là điền chữ", "dạng nào tự chấm" bị viết rải rác ở
 * schema câu hỏi, kiểm tra câu trả lời, hàm chấm điểm và màn hình kết quả. Thêm một dạng mới (matching, short_answer...) mà
 * quên sửa một chỗ sẽ gây lỗi âm thầm (vd câu được lưu nhưng chấm sai). Gom về một chỗ để khi thêm dạng mới chỉ cần sửa ở đây
 * và test sẽ bắt những chỗ còn lại.
 *
 * Hai "họ" câu hỏi hiện có (cùng cách làm bài, cùng cách chấm):
 *  - CHOICE_TYPES: học viên CHỌN một giá trị trong danh sách lựa chọn `content.options`.
 *      multiple_choice, true_false_not_given, và matching (ghép tiêu đề: mỗi mục là một câu, chọn đúng tiêu đề).
 *  - TEXT_TYPES: học viên GÕ chữ ngắn, so khớp với danh sách đáp án chấp nhận (có giới hạn số từ).
 *      fill_blank (điền vào ô trống trong câu) và short_answer (trả lời ngắn cho một câu hỏi đứng riêng).
 * Họ thứ ba (M9d), CHỌN NHIỀU: học viên chọn đúng N giá trị trong danh sách (IELTS "Choose TWO letters"):
 *  - MULTI_SELECT_TYPES: multiple_select. Câu trả lời là MẢNG giá trị (không phải chuỗi), nên cần xử lý riêng ở kiểm tra câu trả lời, chấm điểm,
 *    kết quả và hiển thị số câu. Đây là dạng DUY NHẤT có điểm một phần: mỗi đáp án đúng được points/N, KHÔNG trừ điểm đáp án sai.
 * Họ thứ tư (M9b), dạng cần GIÁO VIÊN chấm theo rubric:
 *  - MANUAL_GRADED_TYPES: essay (Writing, học viên gõ bài) và file_submission (Speaking, học viên nộp tệp ghi âm/video, M9c).
 *    Khác hai họ trên: không có đáp án chuẩn (answerKey trống), điểm do giáo viên nhập theo các tiêu chí của rubric.
 *  - FILE_TYPES (con của họ chấm tay): dạng mà câu trả lời là TỆP đính kèm (bảng attempt_files) thay vì văn bản trong answer_json.
 */
const CHOICE_TYPES = Object.freeze(['multiple_choice', 'true_false_not_given', 'matching']);
const TEXT_TYPES = Object.freeze(['fill_blank', 'short_answer']);
const MULTI_SELECT_TYPES = Object.freeze(['multiple_select']);

// Dạng máy chấm được ngay khi chốt lượt (so khớp với đáp án chuẩn). Dạng khác phải chờ giáo viên.
const AUTO_GRADED_TYPES = Object.freeze([...CHOICE_TYPES, ...TEXT_TYPES, ...MULTI_SELECT_TYPES]);

// Dạng giáo viên chấm tay theo rubric (không có đáp án chuẩn).
const MANUAL_GRADED_TYPES = Object.freeze(['essay', 'file_submission']);

// Dạng mà câu trả lời là tệp đính kèm (không phải văn bản): học viên tải tệp lên rồi gắn vào câu (xem attemptService.attachFile).
const FILE_TYPES = Object.freeze(['file_submission']);

// Chỉ trộn thứ tự lựa chọn của trắc nghiệm thường (khi đề bật shuffleOptions).
//  - multiple_select: nhãn lựa chọn (A-E) thường được tham chiếu trong đề ("Choose TWO letters A-E"), giữ thứ tự cố định như matching.
//  - true_false_not_given: 3 lựa chọn cố định, trộn sẽ gây nhầm.
//  - matching: lựa chọn là các tiêu đề có nhãn cố định (i, ii, iii...). Trộn sẽ làm học viên tìm tiêu đề khó hơn so với đề thật.
const SHUFFLEABLE_OPTION_TYPES = Object.freeze(['multiple_choice']);

// Dạng mà kết quả đã công bố có kèm danh sách đáp án được chấp nhận (vì có thể có nhiều cách viết đúng).
// Dạng chọn đáp án chỉ cần hiện một đáp án đúng.
const SHOWS_ACCEPTED_ANSWERS_TYPES = TEXT_TYPES;

const isChoiceType = (t) => CHOICE_TYPES.includes(t);
const isTextType = (t) => TEXT_TYPES.includes(t);
const isMultiSelectType = (t) => MULTI_SELECT_TYPES.includes(t);
const isManualType = (t) => MANUAL_GRADED_TYPES.includes(t);
const isFileType = (t) => FILE_TYPES.includes(t);

/**
 * Kỹ năng được phép của từng dạng câu hỏi (nguồn duy nhất cho quy tắc "dạng nào dùng cho kỹ năng nào").
 *  - Dạng tự chấm: chỉ Listening/Reading (IELTS chấm tự động hai kỹ năng này).
 *  - essay: chỉ Writing.
 *  - file_submission: chỉ Speaking.
 */
const allowedSkillsFor = (type) => (type === 'file_submission' ? ['speaking'] : isManualType(type) ? ['writing'] : ['listening', 'reading']);

module.exports = { CHOICE_TYPES, TEXT_TYPES, MULTI_SELECT_TYPES, AUTO_GRADED_TYPES, MANUAL_GRADED_TYPES, FILE_TYPES, SHUFFLEABLE_OPTION_TYPES, SHOWS_ACCEPTED_ANSWERS_TYPES, isChoiceType, isTextType, isMultiSelectType, isManualType, isFileType, allowedSkillsFor };
