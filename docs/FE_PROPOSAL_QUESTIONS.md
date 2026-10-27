# Đề xuất API ngân hàng câu hỏi (FE → BE)

> Người viết: FE (Đức). Trạng thái: **đề xuất**, chờ Thanh xác nhận hoặc sửa.
> FE đang chạy bằng dữ liệu giả có đúng hình dạng dưới đây (`frontend/src/api/mock/questionsMock.js`).
> Khi API thật xong: đặt `VITE_USE_MOCK_QUESTIONS=false` trong `frontend/.env`. Nếu Thanh đổi tên field hay route, ghi vào đây để FE sửa `src/api/services.js`.

Mọi field đều bám theo bảng `questions` trong `sql/02_schema.sql`, viết theo camelCase giống các DTO hiện có:
`content_json` → `content`, `answer_key_json` → `answerKey`, `rubric_json` → `rubric`, `skill_id` → `skill` (mã chữ).

## Endpoint

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | `/questions` | Admin, Teacher | Query: `page, pageSize, q, skill, topicId, difficulty, questionType, status`. Bỏ trống `status` thì trả nháp + đã công bố (ẩn `archived`). |
| GET | `/questions/:questionId` | Admin, Teacher | Có `answerKey`, `rubric` (màn quản trị). |
| POST | `/questions` | Admin, Teacher | Body như DTO, trừ `id`, `createdBy`, các mốc thời gian. Trả `201 { data }`. |
| PATCH | `/questions/:questionId` | Admin, Teacher (chủ câu hỏi?) | Gửi từng phần. **Không đổi được `questionType`.** Lưu trữ = `{ "status": "archived" }`. |
| GET | `/topics` | Đã đăng nhập | `[{ id, slug, name }]`, chỉ topic `active`. |

Lỗi validate dùng format hiện tại: `422 VALIDATION_ERROR` với `details[].field` dạng đường dẫn, ví dụ `content.prompt`, `content.options`, `answerKey`, `answerKey.blanks.1`, `rubric`. FE đang hiển thị lỗi dưới đúng ô theo các tên này.

## Question DTO

```json
{
  "id": 1,
  "skill": "listening",
  "topicId": 1,
  "topicName": "Education",
  "questionType": "multiple_choice",
  "difficulty": "easy",
  "points": 1,
  "status": "published",
  "content": { "...": "theo dạng, xem bên dưới" },
  "answerKey": { "...": "theo dạng; null với essay/file_submission" },
  "rubric": null,
  "explanation": "…",
  "createdBy": { "id": 1, "fullName": "System Admin" },
  "createdAt": "2026-10-26T16:00:00.000Z",
  "updatedAt": "2026-10-26T16:00:00.000Z"
}
```

## `content` / `answerKey` theo từng dạng

| questionType | content | answerKey |
|---|---|---|
| `multiple_choice` | `{ prompt, options: [{ id: "A", text }], allowMultiple }` | `{ acceptedOptionIds: ["A"] }` |
| `fill_blank` | `{ prompt: "The bus leaves at [1] from [2].", blanks: [{ id: "1" }, { id: "2" }] }` | `{ blanks: { "1": ["7.30", "7:30"], "2": ["north"] }, caseSensitive: false }` |
| `true_false_not_given` | `{ statement, variant: "TFNG" \| "YNNG" }` | `{ answer: "TRUE" \| "FALSE" \| "NOT_GIVEN" }` (YNNG cũng dùng 3 giá trị này) |
| `matching` | `{ prompt, items: [{ id: "1", text }], options: [{ id: "A", text }] }` | `{ pairs: { "1": "B", "2": "A" } }` |
| `short_answer` | `{ prompt, maxWords }` | `{ accepted: ["a radio", "radio"], caseSensitive: false }` |
| `essay` | `{ prompt, minWords }` | `null`; `rubric: { criteria: [{ name, maxScore }] }` |
| `file_submission` | `{ prompt, allowedTypes: ["mp3","wav","webm"], maxFiles }` | `null`; `rubric` như essay |

Quy tắc chấm tự động FE đang giả định (để thống nhất với code chấm của BE):
- So khớp đáp án text: bỏ khoảng trắng hai đầu, gộp nhiều khoảng trắng thành một, không phân biệt hoa/thường trừ khi `caseSensitive: true`.
- `multiple_choice` có `allowMultiple`: đúng khi chọn **đủ và chỉ** các đáp án đúng.

## Câu hỏi cần Thanh chốt

1. Giáo viên được sửa câu hỏi của người khác không, hay chỉ câu mình tạo? (FE chưa chặn.)
2. Có cần nhóm câu hỏi (`question_groups`: đoạn đọc/audio dùng chung) ngay ở API đầu tiên không? FE sẽ làm màn này sau khi có upload file.
3. Đồng ý dùng `skill` dạng mã chữ (`listening`…) thay vì `skillId` số?
