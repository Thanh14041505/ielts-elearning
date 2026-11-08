# Thiết kế ngân hàng câu hỏi (phần nền, đã kiểm chứng bằng dữ liệu demo)

Trạng thái: schema DB, validate 3 dạng câu hỏi, serializer chống lộ đáp án và bộ import demo đã xong và có test.
**Chưa có endpoint CRUD** (sẽ làm ở bước sau). Tài liệu này để FE và BE thống nhất cấu trúc dữ liệu trước.

## Mô hình

- **Nhóm câu hỏi** (`question_groups`): đoạn đọc / audio / hướng dẫn dùng chung cho nhiều câu. Có `external_id` ổn định.
- **Câu hỏi** (`questions`): thuộc một nhóm (tùy chọn), có `group_position` (số thứ tự câu trong nhóm), `question_type`, `difficulty`,
  `content_json` (phần học viên được thấy), `answer_key_json` (đáp án, **không bao giờ** gửi cho học viên), `explanation`.
- Mỗi bộ trong file demo = 1 nhóm. `duration_seconds`, `test_type`, `assessment_type` thuộc về **đề thi** (assessment) và chưa được dùng.

## `content_json` (JSON bên trong dùng camelCase)

```jsonc
// multiple_choice (2-8 lựa chọn, giá trị không trùng)
{ "prompt": "What was the main reason ...?", "responseType": "single_choice",
  "options": [ { "value": "A", "text": "To create ..." }, { "value": "B", "text": "..." } ] }

// true_false_not_given: đúng 3 lựa chọn, TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN
{ "prompt": "The wetland site was previously used for housing.", "responseType": "single_choice",
  "options": [ { "value": "TRUE", "text": "TRUE" }, { "value": "FALSE", "text": "FALSE" }, { "value": "NOT GIVEN", "text": "NOT GIVEN" } ] }

// fill_blank: giới hạn số từ là HƯỚNG DẪN hiển thị cho học viên ("không quá N từ")
{ "prompt": "The pilot restoration project began in ______.", "responseType": "text", "maxWords": 1, "placeholder": "Enter a year" }
```

## `answer_key_json` (chỉ staff)

```jsonc
{ "answer": "FALSE", "acceptedAnswers": ["FALSE"], "gradingMethod": "normalized_exact" }
// fill_blank thêm "maxWords" (phải bằng content.maxWords)
```
Chấm `normalized_exact`: bỏ khoảng trắng thừa, không phân biệt hoa/thường. `acceptedAnswers` phải gồm `answer`, không trùng nhau,
và (với điền từ) mỗi đáp án không vượt `maxWords`.

## Quy tắc chống lộ đáp án

- Mọi schema `.strict()`: không thể lẫn field lạ (vd `correct: true`) vào `content_json`.
- API trả câu hỏi cho học viên chỉ được dùng `toStudentQuestion` / `toStudentGroup` (danh sách trắng field). Test kiểm tra cả 20 câu demo ở mọi cấp field.
- Học viên **không** nhận: `answerKey`, `acceptedAnswers`, `explanation`, `difficulty`, `status`, `externalId`, id file audio nội bộ.

## Kết quả kiểm chứng bằng dữ liệu demo

- 20/20 câu hợp lệ **sau khi sửa 2 chỗ** trong dữ liệu: `listen-q04` và `listen-q07` có đáp án chấp nhận vượt giới hạn số từ của chính câu (xem `demo-data/README.md`).
- Dữ liệu demo chỉ có 3 dạng câu hỏi: 4 TFNG, 4 trắc nghiệm, 12 điền từ.

## Cần quyết định trước khi làm 4 dạng còn lại

PRD yêu cầu thêm `matching`, `short_answer`, `essay`, `file_submission`; dữ liệu demo không có mẫu nên **chưa có schema** (bị từ chối rõ ràng, không lưu nhầm). Cần chốt:

1. **matching:** ghép mục với danh sách tiêu đề (heading) dùng chung cả nhóm, hay ghép cặp 1-1? Một đáp án đúng cho mỗi mục hay cho phép nhiều?
2. **short_answer:** khác `fill_blank` ở chỗ nào (không có ô trống trong câu)? Dùng chung `maxWords` và `acceptedAnswers`?
3. **essay (Writing):** rubric theo tiêu chí nào (IELTS có 4 tiêu chí); số từ tối thiểu; có tải kèm file không?
4. **file_submission (Speaking):** loại tệp cho phép, thời lượng tối đa của ghi âm/video, ai chấm.
5. **Trắc nghiệm nhiều đáp án** (chọn 2/3 đáp án): hiện `responseType` chỉ có `single_choice`.
6. **Điểm từng câu:** `points` mặc định 1; IELTS Reading/Listening thường 1 điểm/câu. Chuyển điểm thô sang band chỉ làm khi có bảng quy đổi đã xác minh.
