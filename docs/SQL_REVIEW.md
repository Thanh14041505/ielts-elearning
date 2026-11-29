# Ghi chú review SQL: bản của ChatGPT vs bản hiện tại

Bản `02_schema.sql` do ChatGPT soạn có nhiều ý tưởng tốt. Backend M2 đã chạy trên schema cũ và API contract đã giao cho teammate,
nên các cải tiến được **gộp có chọn lọc** thay vì thay hẳn. Cả 3 file SQL hiện tại đã chạy sạch trên MySQL 8.0.46 (27 bảng).

## Đã lấy từ bản ChatGPT
| Mục | Lý do |
|---|---|
| Collation `utf8mb4_unicode_ci` + khai báo charset ở **từng bảng** | Phổ biến, không phụ thuộc collation riêng của MySQL 8; bảng không phụ thuộc mặc định của database |
| `roles.description`, `skills.description/sort_order`, `topics.slug/description/status` | Slug ổn định để import Excel; sort_order để hiển thị |
| `users.email VARCHAR(254)` | Đúng giới hạn RFC (bản cũ 190) |
| `files`: `storage_driver`, `extension`, `sha256`, `status`, `access_level (private/class/public)` | Cần cho authorization khi tải file và chuyển object storage sau này |
| `courses.level_label/published_at`, `classes.description/created_by`, `lessons.description/estimated_minutes` | Thông tin hiển thị thực tế |
| `class_teachers.assigned_by`, `class_enrollments.enrolled_by/completed_at` | Truy vết ai phân công/ghi danh |
| `lesson_progress.started_at`, `last_position_seconds NOT NULL DEFAULT 0` | Đơn giản hóa logic, tránh NULL |
| `assessments.selection_criteria_json`, `randomize_questions`, `shuffle_options`, `description` | Hỗ trợ ASSESS-03 (tạo đề theo tiêu chí) |
| `assessment_attempts.objective_score/teacher_score/overall_feedback/graded_by/graded_at` | Tách điểm tự chấm và điểm giáo viên |
| `discussion_replies.status` | Kiểm duyệt |
| `system_settings.value_json` (JSON có kiểu) + `updated_by` | Giá trị số/boolean đúng kiểu thay vì chuỗi |
| Seed topics (9 chủ đề) | Dùng lại nguyên |

## Cố ý KHÔNG lấy (và lý do)
| Mục | Lý do |
|---|---|
| Mã vai trò **viết hoa** (`'STUDENT'`) | Backend, JWT và API contract dùng chữ thường; viết hoa làm `POST /auth/register` thất bại vì không tìm thấy role `student` |
| `assessment_questions` chỉ snapshot `question_snapshot_json` | Thiếu snapshot **nhóm câu hỏi** (đoạn đọc, audio). Sửa đoạn đọc sau khi publish sẽ làm đổi đề đã giao, vi phạm ASSESS-04. Bản hiện tại có `group_snapshot_json` + `question_type`/`points` |
| `assessment_questions.question_id NOT NULL` | Bản hiện tại cho phép NULL (`ON DELETE SET NULL`) vì snapshot đã đủ dữ liệu, không để câu hỏi gốc chặn việc dọn dữ liệu |
| Không có `grading_status` ở `attempt_answers` / `assessment_attempts` | Hàng đợi chấm Writing/Speaking cần lọc nhanh bằng index; bản hiện tại có cột và index riêng |
| `attempt_files` không phân biệt tệp nộp / tệp giáo viên nhận xét | GRADE-02 cần cả hai; bản hiện tại có cột `kind` |
| `refresh_tokens` không có `replaced_by` | Cần để phát hiện dùng lại refresh token cũ (xoay vòng token) |
| `users.status = 'inactive'` | Giữ `archived` (nghĩa rõ hơn: ẩn nhưng giữ lịch sử); đã có API/validator dùng giá trị này |
| `class_enrollments.status = 'pending'` và `completion_percent` | `pending` chưa có luồng nào dùng (không tự ghi danh) nên là trạng thái chết. `completion_percent` là dữ liệu dư thừa dễ lệch; phần trăm được tính trực tiếp từ `lesson_progress` |
| `TIMESTAMP` trộn với `DATETIME` | `TIMESTAMP` bị giới hạn năm 2038 và đổi theo múi giờ phiên; toàn bộ mốc thời gian dùng `DATETIME` lưu UTC |
| `INSERT IGNORE` trong seed | Nuốt lỗi thật im lặng; dùng `ON DUPLICATE KEY UPDATE` để lỗi vẫn báo ra |
| Chủ đề phân cấp `topics.parent_topic_id`, trả lời lồng `parent_reply_id` | Chưa có yêu cầu trong PRD; tránh làm phức tạp sớm |
| `CREATE TABLE IF NOT EXISTS` | Chạy lại trên schema cũ sẽ bỏ qua bảng và giữ cấu trúc lỗi thời mà không báo. Hướng dẫn: dùng database trống (`DROP DATABASE` rồi chạy lại 01→03) |

## File `04_seed_demo_question_bank.sql` của ChatGPT

**Không dùng được trên schema hiện tại và không có trong repo.** File này sinh ra theo schema của ChatGPT: ghi vào các cột
`questions.prompt`, `question_groups.stimulus_text`, `question_groups.media_file_id`... mà schema hiện tại không có, và nội dung SQL bị mã hóa hex nên khó đọc/kiểm tra.
Thay vào đó dùng **JSON làm nguồn** và `npm run seed:demo-questions` (kiểm tra dữ liệu theo schema từng dạng câu hỏi rồi mới ghi, chạy lại không trùng).
Cột mới để hỗ trợ import: `questions.external_id`, `questions.group_position`, `question_groups.external_id` (đều có UNIQUE/index tương ứng).

## Thay đổi ở M7 (làm bài)

`assessment_attempts` thêm `shuffle_seed` (hạt giống trộn thứ tự câu, sinh lúc bắt đầu) và cột sinh `open_flag` với `UNIQUE (assessment_id, student_id, open_flag)` (tối đa một lượt `in_progress` mỗi học viên mỗi đề; UNIQUE bỏ qua NULL nên các lượt đã chốt không bị ảnh hưởng). Đã chạy thử trên MySQL 8.0.46.

## Thay đổi ở M9c (Speaking)

`attempt_files` thêm cột sinh `submission_file_id` = `file_id` khi `kind = 'submission'`, NULL khi là tệp nhận xét, với `UNIQUE (submission_file_id)`: ở tầng DB, một tệp bài nộp chỉ thuộc một câu trả lời (UNIQUE bỏ qua NULL nên tệp nhận xét vẫn đính kèm được cho nhiều câu). Đã chạy thử trên MySQL 8.0.46. Nâng cấp từ M9b cần dựng lại DB.

## Còn để ngỏ (quyết định sau)
- `import_jobs`: bản ChatGPT có `status` chi tiết hơn (`queued/processing/completed_with_errors/failed`), `rows_failed`, `started_at/finished_at`. Sẽ đối chiếu lại khi làm import/export.
- `audit_logs`: bản ChatGPT có `before_json/after_json` và `ip_address`; bản hiện tại dùng `details_json`. Có thể bổ sung `ip_address` khi cần.
