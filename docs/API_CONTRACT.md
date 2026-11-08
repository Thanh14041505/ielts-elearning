# API Contract — Baseline for FE/BE Collaboration

Đây là contract khởi đầu để frontend và backend làm song song. Khi Claude triển khai, phải cập nhật tên route/field thực tế tại đây và sinh/duy trì Swagger/OpenAPI tương ứng.

## 0. Trạng thái triển khai (cập nhật sau file service)

| Nhóm | Trạng thái |
|---|---|
| `GET /health` | ✅ Đã triển khai |
| `/auth/*` (register, login, refresh, logout, me) | ✅ Đã triển khai |
| `/users/*` (list, create, get, patch, patch status) | ✅ Đã triển khai |
| `/courses`, `/classes` (CRUD, phân công giáo viên, ghi danh) — mục 3 | ✅ Đã triển khai (M3) |
| `/courses/:courseId/lessons`, `/lessons/*`, tiến độ, `/me/progress`, `/classes/:classId/progress` — mục 4 và 8 | ✅ Đã triển khai (M3), **trừ** tài nguyên là tệp tải lên (chỉ có link ngoài) |
| `/files/*` (upload, metadata, download, URL có chữ ký, xóa, danh sách) — mục 7 | ✅ Đã triển khai |
| Tài nguyên bài học là tệp (`fileId` trong `POST /lessons/:lessonId/resources`) | ✅ Đã triển khai |
| Mục 5 (câu hỏi, đề), 6 (attempt, chấm), thảo luận | ⏳ **Chưa triển khai** — chỉ là định hướng, FE chưa gọi được. Đã có schema DB, bộ validate 3 dạng câu hỏi và dữ liệu demo (xem `QUESTION_BANK_DESIGN.md`), **chưa có endpoint** |
| `GET /analytics/overview` | ⏳ Chưa triển khai |

Nguồn sự thật cho endpoint đã chạy: Swagger UI `/api/v1/docs` hoặc `/api/v1/openapi.json`.

### Quyết định đã chốt (khác/chi tiết hơn bản nháp ban đầu)

- **Validate sai → `422 VALIDATION_ERROR`**, `details` là mảng `{ in, field, message }`. JSON sai cú pháp → `400`.
- Thêm mã lỗi **`ACCOUNT_LOCKED`** (HTTP 403) khi tài khoản bị khóa đăng nhập đúng mật khẩu.
- **Đăng nhập/refresh** trả `{ data: { tokenType: "Bearer", accessToken, expiresIn, user } }`. Refresh token **không** nằm trong body mà trong cookie HttpOnly `refresh_token` (path `/api/v1/auth`).
  FE phải gọi với `credentials: "include"` (fetch) / `withCredentials: true` (axios). Gửi access token bằng header `Authorization: Bearer <token>`.
- **Khi access token hết hạn (401)**: gọi `POST /auth/refresh` một lần rồi thử lại request; nếu refresh cũng 401 thì chuyển về trang đăng nhập.
- `POST /auth/register` trả `201 { data: user }` (không tự đăng nhập). Gửi field lạ như `roleCode` bị `422`.
- `POST /auth/logout` trả `204` không body, luôn thành công.
- **User DTO:** `{ id, email, fullName, phone, role, status, lastLoginAt, createdAt }`; `role` ∈ `admin|manager|teacher|student`; `status` ∈ `active|locked|archived`.
- `/users/:id`: Admin hoặc chính chủ. Chính chủ chỉ sửa `fullName`, `phone`; sửa `email`/`roleCode` trả `403`.
### Quyết định M3 (khóa học, lớp, bài học, tiến độ)

- **Tên path param:** `:courseId`, `:classId`, `:lessonId`, `:resourceId`, `:teacherId`, `:enrollmentId` (đúng như Swagger).
- **Phạm vi nhìn thấy (server tự lọc, FE không cần và không thể chọn):**
  Admin/Manager thấy tất cả; Teacher chỉ thấy khóa học/lớp có lớp mình được phân công (lớp chưa `archived`);
  Student chỉ thấy lớp đang ghi danh (`active`/`completed`) và khóa học đã `published`. Ngoài phạm vi => **403** (không tồn tại => 404).
- **Ai được ghi:** tạo/sửa khóa học, lớp, phân công, ghi danh: chỉ **Admin**. Bài học và tài nguyên: **Admin hoặc giáo viên dạy một lớp của khóa học đó**.
  Manager chỉ xem. Tiến độ bài học: chỉ **Student**.
- **Học viên không nhận** `activeStudentCount` của lớp, không gọi được danh sách học viên (`/classes/:id/enrollments`) hay tiến độ cả lớp.
- **Bài học nháp/lưu trữ:** học viên không thấy trong danh sách và nhận 404 khi truy cập trực tiếp.
- **Danh sách bài học** `GET /courses/:courseId/lessons` trả mảng KHÔNG phân trang và KHÔNG kèm `content` (xem `GET /lessons/:lessonId` để lấy nội dung + tài nguyên).
- **`content` bài học là văn bản thuần.** Nếu FE render Markdown/HTML thì phải tự sanitize (chống XSS).
- **Mã khóa học/lớp (`code`)** được server chuẩn hóa IN HOA; trùng mã => 409. `courseId` và `code` của lớp không đổi được sau khi tạo.
- **Ngày** (`startDate`, `endDate`) là chuỗi `YYYY-MM-DD`. **Thời gian khác** là ISO 8601 UTC.
- **Mã lỗi 409 mới:** `ALREADY_ENROLLED`, `CLASS_FULL`, `CLASS_CAPACITY_TOO_LOW`.
- **Ghi danh:** học viên từng rút (`withdrawn`) được ghi danh lại bằng `POST` (kích hoạt lại cùng bản ghi). `PATCH` chỉ cho `withdrawn`/`completed`.
- **Tiến độ:** `PUT /lessons/:lessonId/progress` nhận `status` ∈ `in_progress|completed`; `completed` là trạng thái dính;
  nếu học viên ghi danh nhiều lớp của cùng khóa học thì **bắt buộc** gửi `classId` (thiếu => 422).
- **Tài nguyên bài học:** hiện chỉ nhận `externalUrl` http/https; tệp tải lên sẽ có cùng file service (`POST /files`).

### Quyết định File service

- **Upload:** `POST /files`, `multipart/form-data`, field `file` (đúng 1 tệp) + field text `purpose` ∈ `lesson_resource|listening_audio|feedback|import|submission`.
  Gửi kèm header `Authorization`; KHÔNG tự đặt `Content-Type` (để trình duyệt thêm boundary). Tên tiếng Việt được giữ nguyên.
- **Ai tải gì:** `lesson_resource`, `listening_audio`, `feedback`, `import`: chỉ Admin/Teacher. `submission`: chỉ Student. Manager không tải lên.
  `listening_audio` chỉ mp3/wav; `import` chỉ xlsx.
- **Kiểm tra nội dung thật:** đổi đuôi `.exe` thành `.pdf` bị chặn. Loại hỗ trợ: pdf, doc, docx, ppt, pptx, xls, xlsx, mp3, wav, mp4, webm.
- **Mã lỗi mới:** `413 FILE_TOO_LARGE`, `415 FILE_TYPE_NOT_ALLOWED`, `409 FILE_IN_USE` (xóa tệp đang được dùng).
- **Response không có đường dẫn lưu trữ.** Chỉ có `{ id, originalName, mimeType, extension, sizeBytes, purpose, accessLevel, uploadedBy, createdAt }`.
- **`accessLevel`:** `private` (mặc định: chủ tệp, Admin, Manager), `class` (thêm những ai xem được khóa học chứa bài học đang gắn tệp; tự đặt khi gắn tệp vào bài học), `public`.
- **Tải/phát tệp, hai cách:**
  1. `GET /files/:fileId/download` với header Bearer: dùng với fetch/axios rồi tạo blob.
  2. **Khuyến nghị cho `<audio>`, `<video>`, `<a href>`**: gọi `POST /files/:fileId/access-url` (có Bearer) để nhận `{ url, expiresInSeconds }`,
     ghép `url` vào origin của API rồi gán thẳng vào thẻ media. URL này sống ngắn (mặc định 5 phút), hỗ trợ tua (HTTP Range), và quyền được kiểm tra lại mỗi lần dùng.
     **Đừng lưu URL này lâu dài; hết hạn thì xin lại.**
- Audio/video phát `inline`, tài liệu luôn `attachment`. `?download=1` ép tải xuống.
- **Gắn tệp vào bài học:** `POST /lessons/:lessonId/resources` với `{ type, title, fileId }` (thay cho `externalUrl`). Chỉ gắn được tệp của chính mình
  (Admin: mọi tệp), tệp phải có `purpose = lesson_resource`, và loại tệp phải khớp `type`. Resource trả về có `fileId` và `file` (xem Swagger).
- **Chưa có:** quét virus, hạn mức dung lượng theo người dùng, đổi `accessLevel` qua API, tệp nộp bài gắn vào attempt (làm cùng module attempt).

- Rate limit `/auth/register|login|refresh`: mặc định 20 request / 15 phút / IP, vượt thì `429 RATE_LIMITED`.

## 1. Quy ước chung

- Base URL local đề xuất: `http://localhost:4000/api/v1`.
- Payload: JSON, trừ multipart file upload.
- Thời gian: ISO 8601; timezone nhất quán theo README (khuyến nghị lưu UTC).
- Danh sách lớn: phân trang bằng `page` và `pageSize`.
- Client không được tự quyết định role, deadline bài thi, điểm cuối cùng hoặc quyền xem đáp án.

### Success examples

```json
{
  "data": {
    "id": 123,
    "title": "IELTS Reading Practice 01"
  }
}
```

Danh sách:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "totalItems": 0,
    "totalPages": 0
  }
}
```

### Error example

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please check the submitted fields.",
    "details": []
  },
  "requestId": "request-id"
}
```

Các error code khuyến nghị: `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `ATTEMPT_EXPIRED`, `ATTEMPT_ALREADY_SUBMITTED`, `ACCOUNT_LOCKED`, `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`, `RATE_LIMITED`, `INTERNAL_ERROR`.

## 2. Auth

| Method | Path | Quyền | Mục đích |
|---|---|---|---|
| POST | `/auth/register` | Public | Tạo tài khoản Student; tuyệt đối không nhận role tùy ý |
| POST | `/auth/login` | Public | Đăng nhập; refresh token nên đặt ở HttpOnly cookie |
| POST | `/auth/refresh` | Refresh cookie/token hợp lệ | Làm mới access token |
| POST | `/auth/logout` | Đã đăng nhập | Thu hồi refresh token và xóa cookie |
| GET | `/auth/me` | Đã đăng nhập | Thông tin tài khoản và role hiện tại |

## 3. Users, courses, classes

| Method | Path | Quyền điển hình | Mục đích |
|---|---|---|---|
| GET/POST | `/users` | Admin | Danh sách/tạo người dùng |
| GET/PATCH | `/users/:id` | Admin hoặc chính user cho field được phép | Đọc/cập nhật |
| PATCH | `/users/:id/status` | Admin | Khóa/mở tài khoản |
| GET/POST | `/courses` | Admin; read theo phạm vi | Danh sách/tạo khóa học |
| GET/PATCH | `/courses/:id` | Admin; teacher chỉ trong phạm vi được giao | Chi tiết/cập nhật |
| GET/POST | `/classes` | Admin; manager read; teacher read assigned | Danh sách/tạo lớp |
| GET/PATCH | `/classes/:id` | Theo role và assignment | Chi tiết/cập nhật lớp |
| POST | `/classes/:id/teachers` | Admin | Phân công giáo viên |
| POST | `/classes/:id/enrollments` | Admin hoặc flow ghi danh được cho phép | Ghi danh học viên |

## 4. Lessons, resources, progress

| Method | Path | Mục đích |
|---|---|---|
| GET/POST | `/courses/:courseId/lessons` | Liệt kê/tạo bài học |
| PATCH | `/lessons/:lessonId` | Cập nhật bài học |
| POST | `/lessons/:lessonId/resources` | Gắn tài nguyên |
| GET | `/me/progress` | Tiến độ học viên hiện tại |
| PUT | `/lessons/:lessonId/progress` | Cập nhật trạng thái tiến độ |

## 5. Question bank and assessments

| Method | Path | Mục đích |
|---|---|---|
| GET/POST | `/questions` | Lọc/tạo câu hỏi |
| GET/PATCH | `/questions/:id` | Chi tiết/cập nhật câu hỏi theo quyền |
| POST | `/questions/import` | Import XLSX với validate và báo cáo lỗi |
| GET | `/questions/export` | Export dữ liệu mà user được phép xuất |
| GET/POST | `/assessments` | Liệt kê/tạo hoạt động đánh giá |
| GET/PATCH | `/assessments/:id` | Chi tiết/cập nhật hoạt động |
| POST | `/assessments/:id/publish` | Validate và snapshot đề trước khi công bố |

Student-facing assessment payload must include question content and safe display metadata only. It must not include `answer_key_json`, `answer_key_snapshot_json`, grading-only rubric, or correctness flags before release is allowed.

## 6. Attempts and grading

| Method | Path | Mục đích |
|---|---|---|
| POST | `/assessments/:id/attempts` | Tạo/bắt đầu attempt và trả deadline server-side |
| PUT | `/attempts/:attemptId/answers/:assessmentQuestionId` | Autosave một câu trả lời; retry-safe |
| POST | `/attempts/:attemptId/submit` | Submit idempotently; server kiểm tra deadline |
| GET | `/attempts/:attemptId/result` | Kết quả theo chính sách release |
| GET | `/me/attempts` | Lịch sử attempt của bản thân |
| GET | `/grading/queue` | Hàng đợi chấm của teacher trong lớp phụ trách |
| PATCH | `/answers/:answerId/grade` | Giáo viên chấm điểm/feedback |

## 7. Files and discussions

| Method | Path | Mục đích |
|---|---|---|
| POST | `/files` | Upload multipart; kiểm tra mime/type/size |
| GET | `/files/:fileId/download` | Download sau khi kiểm tra quyền |
| GET/POST | `/classes/:classId/discussions` | Liệt kê/tạo thảo luận trong lớp |
| POST | `/discussions/:threadId/replies` | Trả lời thảo luận |

## 8. Analytics

- `GET /analytics/overview` — Admin/Manager; tổng quan toàn hệ thống theo quyền.
- `GET /classes/:classId/progress` — Admin/Manager hoặc Teacher được phân công.
- `GET /me/progress` — Student; dữ liệu bản thân.

## 9. Contract must-haves

1. Backend xác minh quyền ở mọi request, không dựa vào route guard FE.
2. Pagination/error envelope nhất quán.
3. Mọi route có schema request và response được phản ánh trong Swagger/OpenAPI.
4. Các response liên quan attempt phân biệt status `in_progress`, `submitted`, `auto_submitted`, `graded` và các trạng thái lỗi.
5. Kết quả Writing/Speaking có trạng thái chờ chấm; không giả lập auto score.
6. Tất cả thay đổi API có ghi chú để hai thành viên cập nhật code tương ứng.
