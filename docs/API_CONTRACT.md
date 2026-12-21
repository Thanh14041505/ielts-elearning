# API Contract — Baseline for FE/BE Collaboration

Đây là contract khởi đầu để frontend và backend làm song song. Khi Claude triển khai, phải cập nhật tên route/field thực tế tại đây và sinh/duy trì Swagger/OpenAPI tương ứng.

## 0. Trạng thái triển khai (cập nhật sau file service)

| Nhóm | Trạng thái |
|---|---|
| `GET /health` | ✅ Đã triển khai |
| `/auth/*` (register, login, refresh, logout, me, **change-password**) | ✅ Đã triển khai. Đổi mật khẩu (AUTH-06): xem khối "Quyết định Mật khẩu" |
| `/users/*` (list, create, get, patch, patch status, **reset-password**, **login-events**, **import**) | ✅ Đã triển khai |
| `/courses`, `/classes` (CRUD, phân công giáo viên, ghi danh) — mục 3 | ✅ Đã triển khai (M3) |
| `/courses/:courseId/lessons`, `/lessons/*`, tiến độ, `/me/progress`, `/classes/:classId/progress` — mục 4 và 8 | ✅ Đã triển khai (M3), **trừ** tài nguyên là tệp tải lên (chỉ có link ngoài) |
| `/files/*` (upload, metadata, download, URL có chữ ký, xóa, danh sách) — mục 7 | ✅ Đã triển khai |
| Tài nguyên bài học là tệp (`fileId` trong `POST /lessons/:lessonId/resources`) | ✅ Đã triển khai |
| `/skills`, `/topics`, `/question-groups`, `/questions` (tạo, xem, lọc, sửa, lưu trữ) — mục 5 | ✅ Đã triển khai, **5 dạng câu hỏi** (multiple_choice, true_false_not_given, fill_blank, matching, short_answer) |
| `/assessments` (tạo, xem, sửa, sections, chọn câu thủ công, tạo đề tự động, publish + snapshot, nhân bản, lưu trữ) — mục 5 | ✅ Đã triển khai. Học viên chỉ nhận **thông tin đề**, không có câu hỏi/đáp án |
| Làm bài (M7): `POST /assessments/:id/attempts`, `GET /attempts/:id`, `PUT /attempts/:id/answers/:aqId`, `POST /attempts/:id/submit` — mục 6 | ✅ Đã triển khai (M7). **Việc cho FE: xem `docs/FE_HANDOFF_ATTEMPT.md`** |
| Tự chấm và kết quả (M8): `GET /attempts/:id/result`, `GET /me/attempts` — mục 6 | ✅ Đã triển khai (M8). **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 8** |
| Chấm tay Writing (M9b): câu `essay`, `GET /grading/queue`, `GET /answers/:id`, `PATCH /answers/:id/grade` — mục 6 | ✅ Đã triển khai (M9b). **Việc cho FE (cả giao diện học viên lẫn giáo viên): `docs/FE_HANDOFF_ATTEMPT.md` mục 10-11** |
| Speaking (M9c): câu `file_submission`, nộp tệp ghi âm/video, quyền tải tệp theo lớp, tệp nhận xét: `PUT/DELETE /attempts/:id/answers/:aqId/files/:fileId`, `PUT/DELETE /answers/:id/feedback-files/:fileId` — mục 6 | ✅ Đã triển khai (M9c). **Việc cho FE (học viên nộp tệp, giáo viên nghe/chấm/đính kèm nhận xét): `docs/FE_HANDOFF_ATTEMPT.md` mục 12** |
| Thảo luận lớp (M11): `GET/POST /classes/:classId/discussions`, `GET/PATCH/DELETE /discussions/:threadId`, `POST /discussions/:threadId/replies`, `PATCH/DELETE /discussions/:threadId/replies/:replyId` — mục 7 | ✅ Đã triển khai (M11). **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 14** |
| Import/Export Excel (M12 phần 1): `POST /questions/import`, `GET /questions/import/template`, `GET /questions/export`, `GET /imports`, `GET /imports/:jobId`, `GET /classes/:classId/results/export` — mục 7b | ✅ Đã triển khai. **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 15** |
| Import học viên từ Excel (M12 phần 2): `POST /users/import`, `GET /users/import/template` | ✅ Đã triển khai (Admin). **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 16** |
| Trắc nghiệm nhiều đáp án (M9d): dạng câu `multiple_select` | ✅ Đã triển khai. **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 18. Đổi schema: ENUM `question_type` (xem `sql/04_migration_m9d_multiple_select.sql`)** |
| Thống kê (M10): `GET /analytics/overview` (có `dailySubmissions`: lượt nộp 14 ngày UTC, toàn hệ thống), `GET /classes/:classId/analytics` (có `submittedAttempts`, `scoreDistribution`, và `submittedAttempts` theo đề), `GET /me/dashboard` — mục 8 | ✅ Đã triển khai (M10). **Việc cho FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 13** |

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

### Quyết định Ngân hàng câu hỏi

- **Chỉ staff:** `/skills`, `/topics`, `/question-groups`, `/questions` dành cho Admin, Manager (chỉ đọc), Teacher. **Học viên nhận 403** vì dữ liệu chứa đáp án.
  Đề thi cho học viên sẽ đi qua API khác (làm sau) và KHÔNG bao giờ gồm `answerKey`, `explanation`.
- **Quyền sở hữu:** Teacher thấy câu/nhóm **đã publish** của mọi người và mọi mục của chính mình (nháp, lưu trữ); chỉ sửa được mục **do mình tạo**; Admin sửa tất cả.
  Truy cập mục không thấy được: 403.
- **Lưu trữ thay vì xóa:** không có `DELETE`. `PATCH { "status": "archived" }`; danh sách mặc định ẩn mục đã lưu trữ, lọc `?status=archived` để xem; xem trực tiếp theo id vẫn được. Câu lưu trữ nhả vị trí trong nhóm.
- **`POST /questions`:** body `{ skillCode, type, difficulty?, topicId?, groupId?, groupPosition?, content, answerKey, explanation?, points?, status? }`.
  `type` nhận 7 dạng (`multiple_choice`, `true_false_not_given`, `fill_blank`, `matching`, `short_answer`, `essay`, `file_submission`). Dạng chấm tự động chỉ dùng cho `listening`/`reading`; **`essay` chỉ dùng cho `writing`**.
  **`file_submission`** (Speaking, giáo viên chấm; chỉ cho `speaking`): `content = { prompt, responseType: "file", maxFiles (1-3, mặc định 1), allowedExtensions (mp3/wav/mp4/webm, mặc định cả 4), maxDurationSeconds? (10-3600, **chỉ để hiển thị**) }`; **không có `answerKey`**; `points` mặc định **9**; rubric 4 tiêu chí IELTS Speaking do server gắn. Mặc định được điền sẵn nên nội dung trả về luôn đầy đủ.
  **`essay`** (Writing, giáo viên chấm): `content = { prompt, responseType: "long_text", minWords (1-2000), maxWords?, placeholder? }`; **không có `answerKey`** (gửi `answerKey` thì 422); `points` mặc định **9** (khớp thang 0-9 của rubric); **rubric 4 tiêu chí IELTS do server gắn** (người dùng không tự đặt) và trả về trong `rubric` cho staff. `minWords` chỉ là hướng dẫn, không chặn nộp.
  **`matching`** (ghép tiêu đề): mỗi mục là một câu riêng, `content.options` là danh sách tiêu đề (2-20, `value` duy nhất, vd `i`, `ii`...), `answerKey.answer` là `value` của tiêu đề đúng; một tiêu đề được dùng cho nhiều mục. **`short_answer`**: cấu trúc `content`/`answerKey` y hệt `fill_blank` (`responseType: "text"`, `maxWords`, `acceptedAnswers`), chỉ khác là câu hỏi không có ô trống. **[FE]** cách hiển thị xem `docs/FE_HANDOFF_ATTEMPT.md` mục 9.
  Cấu trúc `content`/`answerKey` theo `docs/QUESTION_BANK_DESIGN.md` (JSON bên trong dùng **camelCase**); field lạ bị từ chối.
- **Response (mặt nhìn staff):** `{ id, skill, topicId, groupId, groupPosition, position, type, difficulty, status, points, content, answerKey, explanation, externalId, createdBy, createdAt, updatedAt }`.
  `position` và `groupPosition` cùng giá trị. `skill` là mã (`"reading"`), khác `skillCode` khi gửi lên.
- **Nhóm:** `POST /question-groups { skillCode, title, passageText?, instructions?, topicId?, audioFileId?, status?, questions? }`. **`questions` (≤ 60, tùy chọn) tạo luôn các câu con trong MỘT transaction** (không có `skillCode`/`groupId`/`groupPosition`, vị trí theo thứ tự mảng; một câu sai => 422 `questions[i].…` và không tạo gì). `GET /question-groups/:groupId` trả nhóm **kèm các câu theo thứ tự**.
  Thêm câu vào nhóm: cùng kỹ năng, nhóm chưa lưu trữ, bạn phải là chủ nhóm (hoặc Admin). Không gửi `groupPosition` thì tự đánh số; trùng vị trí: 409 `POSITION_TAKEN`.
- **Audio:** `audioFileId` chỉ cho nhóm `listening`; tệp phải do chính mình tải lên (Admin: bất kỳ) với `purpose = listening_audio`; gắn xong tệp chuyển `accessLevel` sang `class`.
- **`PATCH /questions/:id`:** không đổi `skillCode`/`type`. Gửi `content` và/hoặc `answerKey`: bản gộp với dữ liệu cũ được kiểm tra lại. `groupId: null` để rời nhóm.
- **Tìm kiếm:** `?q=` tìm trong đề bài (không phân biệt hoa/thường); `%` và `_` là ký tự thường. Lọc: `skillCode, type, difficulty, topicId, groupId, status, mine=true`. `pageSize` tối đa 100.

### Quyết định Đề thi (assessments)

- **Ai làm gì:** Admin toàn quyền (kể cả đề luyện tập công khai). **Giáo viên chỉ tạo/sửa/publish đề cho lớp mình được phân công dạy** (giáo viên cùng lớp cùng quản lý đề của lớp). Manager chỉ đọc.
  Đề luyện tập công khai (`isPublicPractice: true`, không thuộc lớp, loại `practice`) chỉ Admin tạo; giáo viên xem được khi đã publish nhưng không sửa.
- **Hai mặt nhìn của `GET /assessments` và `GET /assessments/:id`:**
  Staff nhận đề đầy đủ (sections, câu hỏi, **đáp án**). **Học viên chỉ nhận thông tin đề:** `title, description, type, instructions, timeLimitMinutes, opensAt, closesAt, maxAttempts, releasePolicy, resultsReleased, availability, sections[{id, skill, title, instructions, timeLimitMinutes, questionCount}], questionCount, totalPoints`.
  **Không có** `questions`, `answerKey`, `explanation`, `passageText`. Nội dung câu hỏi chỉ được trả khi học viên bắt đầu làm bài (`POST /assessments/:id/attempts`, xem mục "Quyết định Làm bài").
- **Học viên thấy đề khi:** đề `published` VÀ (đề công khai HOẶC học viên đang ghi danh lớp đó, lớp chưa lưu trữ). Đề nháp/lưu trữ: 404. Chưa ghi danh: 403.
- **`availability` do SERVER tính** theo giờ server: `not_open_yet` (trước `opensAt`) → `open` → `closed` (từ đúng thời điểm `closesAt`). FE không tự tính.
- **Thời điểm:** gửi ISO 8601 **có múi giờ** (`2026-12-01T09:00:00+07:00` hoặc `...Z`); server lưu và trả UTC. Thiếu múi giờ: 422.
- **Vòng đời:** `draft` → `POST /assessments/:id/publish` → `published` → `PATCH {status:"archived"}` → `archived`. `PATCH` chỉ nhận `status: "archived"`.
- **SNAPSHOT:** khi publish, nội dung, đáp án, rubric, điểm và đoạn đọc/audio của nhóm được **sao chép đóng băng** vào đề (một transaction). Từ đó **sửa/lưu trữ câu hỏi gốc hoặc nhóm gốc không làm đổi đề**. Đề nháp thì phản ánh câu hỏi hiện tại (kể cả điểm).
- **Điều kiện publish:** ≥ 1 section, mỗi section có câu, mọi câu đang `published` và cùng kỹ năng với section, `closesAt` (nếu có) chưa qua. 422 liệt kê từng vấn đề.
- **Sau publish:** cấu trúc (section, câu hỏi, tạo tự động) bị khóa: **409 `ASSESSMENT_NOT_DRAFT`**. Chỉ sửa được tiêu đề, mô tả, hướng dẫn, `opensAt`/`closesAt`, `releasePolicy`, `resultsReleased`, `maxAttempts` (chỉ tăng). Đổi `type`, `timeLimitMinutes`, `randomizeQuestions`, `shuffleOptions`: **409 `ASSESSMENT_PUBLISHED`**. Đề lưu trữ: **409 `ASSESSMENT_ARCHIVED`**.
  Muốn chỉnh cấu trúc: `POST /assessments/:id/duplicate` → đề nháp mới (giữ nguyên lịch sử đề cũ).
- **Chọn câu:** thủ công `POST /assessments/:id/sections/:sectionId/questions { questionIds }` (cùng kỹ năng với section; trùng: 409 `QUESTION_ALREADY_ADDED`; câu nháp của người khác không dùng được và trả cùng thông báo với câu không tồn tại), hoặc tự động `POST /assessments/:id/generate`
  `{ sectionId, by?: "question"|"group", count, topicId?, difficulty?, type?, groupId?, seed? }`: chọn ngẫu nhiên trong câu **đã publish**, bỏ câu đã có; **tái lập bằng `seed`**; tiêu chí và seed ghi vào `selectionCriteria`; không đủ ứng viên: 422 nêu số còn lại. `by:"group"` chọn trọn nhóm (đoạn đọc/bài nghe).
- **`id` của câu trong đề** (`sections[].questions[].id`) là `assessmentQuestionId`, khác `questionId` (câu gốc); dùng để xóa câu khỏi đề nháp: `DELETE /assessments/:id/questions/:assessmentQuestionId`.
- **Chưa làm:** sắp xếp lại thứ tự câu/section, chấm điểm theo trọng số tùy chỉnh trong đề. `randomizeQuestions`/`shuffleOptions`/`maxAttempts`/`timeLimitMinutes`/`opensAt`/`closesAt` **đã có hiệu lực** từ M7 (làm bài); `releasePolicy`/`resultsReleased` có hiệu lực khi làm M8 (kết quả).

### Quyết định Làm bài (M7)

Các mục đánh dấu **[FE]** là việc phía giao diện phải làm theo. Chi tiết từng bước, JSON mẫu, bảng mã lỗi: **`docs/FE_HANDOFF_ATTEMPT.md`**.

- **Ai gọi được:** chỉ **học viên** (Admin/Manager/Teacher nhận 403 trên 4 endpoint này; staff xem/chấm bài của học viên qua API chấm tay ở M9b: `/grading/queue`, `/answers/:id`). Học viên cần đúng lớp (đang ghi danh, lớp chưa lưu trữ) hoặc đề luyện tập công khai; đề nháp/lưu trữ: 404.
  Lượt làm bài **chỉ thuộc chủ nhân**: người khác gọi `GET/PUT/submit` nhận **404** (không tiết lộ lượt có tồn tại, khác với quy ước 403 của lớp/khóa học). Quyền ghi danh chỉ kiểm tra lúc **bắt đầu**; đang làm dở mà bị rút khỏi lớp vẫn làm nốt lượt đó.
- **Bắt đầu idempotent:** `POST /assessments/:id/attempts` trả **201** khi tạo lượt mới, **200** khi trả lại lượt đang làm dở. **[FE]** xử lý cả hai như nhau; nút "Làm bài"/"Tiếp tục" đều gọi endpoint này, tải lại trang cũng gọi lại được.
  Mỗi học viên tối đa **một** lượt `in_progress` mỗi đề (có ràng buộc UNIQUE ở DB). Chỉ lượt đã chốt mới tính vào `maxAttempts`. Hết lượt: **409 `ATTEMPT_LIMIT_REACHED`**.
- **Cửa sổ mở/đóng:** trước `opensAt`: **409 `ASSESSMENT_NOT_OPEN`**; từ `closesAt`: **409 `ASSESSMENT_CLOSED`** (khớp `availability` của đề).
- **Deadline do server tính:** `deadlineAt = min(startedAt + thời lượng, closesAt)`. Thời lượng = `timeLimitMinutes` của đề; nếu đề không có thì **tổng** thời lượng các section (chỉ khi section nào cũng có); nếu không có thì chỉ theo `closesAt`; trống cả hai thì `deadlineAt = null` (không giới hạn). Thời lượng riêng từng section **không bị ép** (chỉ để hiển thị).
  Học viên bắt đầu sát giờ đóng đề sẽ có ít thời gian hơn thời lượng chuẩn (bị `closesAt` cắt). **[FE]** hiển thị đếm ngược từ `remainingSeconds` (server tính) và đồng bộ lại mỗi lần nhận response; **không** dùng đồng hồ máy để quyết định hết giờ.
- **Thời gian ân hạn:** autosave/nộp được nhận tới `deadlineAt` + `ATTEMPT_AUTOSAVE_GRACE_SECONDS` (mặc định **5 giây**, độ trễ mạng). Quá mức đó: lượt bị chốt `auto_submitted` và mọi thay đổi bị từ chối với **409 `ATTEMPT_CLOSED`**.
- **Tự chốt khi hết giờ:** server chốt lượt khi **có request nào chạm tới** (GET/PUT/submit/bắt đầu) và bằng lệnh quét định kỳ `npm run attempts:finalize`. Trạng thái `auto_submitted`, **`submittedAt = deadlineAt`** (không phải lúc request chạm tới), `timeSpentSeconds` tính theo đó.
  **[FE]** khi `remainingSeconds` về 0: gửi nốt autosave đang chờ rồi gọi `POST /attempts/:id/submit`; nếu nhận `409 ATTEMPT_CLOSED` thì gọi `GET /attempts/:id` và chuyển sang màn hình đã nộp.
- **Nộp bài idempotent:** nộp lần hai trả đúng kết quả lần đầu. Nộp trong hạn (hoặc trễ trong ân hạn) → `submitted` với `submittedAt` không vượt `deadlineAt`; quá hạn + ân hạn → `auto_submitted`. Response **chưa có điểm** (M8).
- **Autosave:** `PUT /attempts/:id/answers/:assessmentQuestionId` với `{ "answer": "B" }`. `assessmentQuestionId` là `id` của câu trong `sections[].questions[]` của attempt (không phải id câu gốc). `answer` là giá trị lựa chọn (`multiple_choice`, `true_false_not_given`: phải đúng một `options[].value`, phân biệt hoa/thường), hoặc (`matching`: đúng một `value` tiêu đề trong `options`, phân biệt hoa/thường), hoặc nội dung gõ (`fill_blank`, `short_answer`, ≤ 300 ký tự, server cắt khoảng trắng hai đầu; chuỗi rỗng = xóa), hoặc `null` để bỏ chọn. Giá trị sai: 422. Retry cùng nội dung là an toàn (upsert).
  **[FE]** gửi autosave **tuần tự theo từng câu** (đợi response lần trước), vì hai request song song cho cùng một câu có thể đến không đúng thứ tự và câu đến sau cùng sẽ thắng.
- **Trộn câu/lựa chọn:** server trộn theo seed của lượt (sinh lúc bắt đầu, không đổi) nên tải lại vẫn thấy cùng thứ tự. Chỉ trộn câu **trong từng section**; câu cùng nhóm (cùng đoạn đọc/bài nghe) đứng liền nhau; `shuffleOptions` chỉ trộn `multiple_choice` (T/F/NG giữ nguyên). **[FE]** hiển thị theo thứ tự mảng nhận được và dùng `number` do server đánh số; **nhãn chữ cái A/B/C/D nên tạo theo vị trí hiển thị**, còn gửi lên server là `options[].value`.
- **Cấu trúc payload:** `sections[].questions[]` (đã sắp thứ tự) và `sections[].groups[]` (đoạn đọc/bài nghe gửi **một lần** cho mỗi nhóm; câu trỏ tới nhóm qua `groupId`). **[FE]** ghép câu với nhóm theo `groupId`.
- **Audio bài nghe:** `groups[].audioFileId`. **[FE]** gọi `POST /files/:audioFileId/access-url` (có Bearer) để lấy URL gán vào thẻ `<audio>`; học viên được phép sau khi **đã có lượt làm** của đề đó (trước đó 403). URL sống ngắn, hết hạn thì xin lại.
- **Không lộ đáp án:** payload làm bài đi qua danh sách trắng field, đọc từ SNAPSHOT, không có `answerKey`, `acceptedAnswers`, `explanation`, `rubric`, đúng/sai, điểm. Kết quả/đáp án chỉ trả theo `releasePolicy` ở M8.
- **Mã lỗi 409 mới:** `ASSESSMENT_NOT_OPEN`, `ASSESSMENT_CLOSED`, `ATTEMPT_LIMIT_REACHED`, `ATTEMPT_CLOSED`.
### Quyết định Tự chấm và Kết quả (M8)

- **Chấm khi chốt:** mọi lượt `submitted`/`auto_submitted` được chấm **trong cùng transaction** với việc chốt (nộp tay, tự chốt khi chạm tới, hoặc lệnh quét), từ **snapshot** của đề. Không có lượt đã nộp mà chưa có điểm. Chấm đúng một lần dù nộp/quét chạy song song.
- **Quy tắc chấm** (`normalized_exact`, 5 dạng tự chấm: matching chấm như trắc nghiệm, short_answer như fill_blank): so khớp sau khi chuẩn hóa (Unicode NFC, bỏ khoảng trắng thừa, không phân biệt hoa/thường; **không** bỏ dấu câu/dấu tiếng Việt) với `answer` hoặc bất kỳ phần tử nào của `acceptedAnswers`. Đúng = trọn điểm của câu, sai hoặc bỏ trống = 0 (không có điểm một phần). Giới hạn `maxWords` của `fill_blank`/`short_answer` là hướng dẫn hiển thị.
- **Điểm hiển thị:** điểm thô (`rawScore`/`maxScore`) và tỉ lệ đúng (`percentage`, làm tròn 1 chữ số). **Không quy đổi band.** `status` giữ `submitted`/`auto_submitted`; khi lượt có câu chấm tay và giáo viên đã chấm xong hết thì `status` chuyển `graded` (M9b).
- **Công bố (`releasePolicy`):** `after_submit` = ngay khi lượt được chốt; `after_grading` = khi chấm xong (lượt chỉ có câu tự chấm, hoặc chỉ có essay bỏ trống, thì xong ngay khi chốt; lượt có essay có bài thì chờ giáo viên chấm xong hết, xem "Quyết định Chấm tay (M9b)"); `after_close` = từ đúng `closesAt` (**đề không có `closesAt` thì không bao giờ tự công bố**: dùng `manual`); `manual` = khi `resultsReleased = true`. `resultsReleased = true` công bố sớm cho **mọi** chính sách; đặt lại `false` thì ẩn lại. Lượt đang làm không bao giờ được công bố.
- **Chưa công bố:** `GET /attempts/:id/result` vẫn trả **200** nhưng CHỈ có trạng thái (`released: false`, `releaseReason`, `releasesAt`), không có điểm, đáp án, giải thích. `GET /attempts/:id` và response nộp bài **không bao giờ** có điểm/đáp án. `GET /me/attempts` chỉ có `score` ở lượt đã công bố.
  `releaseReason` khi chưa công bố: `not_submitted`, `not_graded`, `waiting_for_grading`, `waiting_for_close`, `no_close_time`, `waiting_for_teacher`, `unknown_policy`. Khi đã công bố: `after_submit`, `after_grading`, `after_close`, `released_by_teacher`.
  **[FE]** dựa vào `released` (không tự suy ra từ `status`); khi `releasesAt` có giá trị thì hiển thị "kết quả mở lúc ...".
- **Đã công bố:** `score { rawScore, maxScore, percentage, correctCount, answeredCount, totalQuestions }`, `sections[].score`, và từng câu có `answer` (của học viên, `null` = bỏ trống), `isCorrect`, `score`, `maxScore`, `correctAnswer`, `acceptedAnswers` (chỉ dạng gõ chữ: fill_blank, short_answer), `explanation`. Thứ tự, `number`, thứ tự lựa chọn giống hệt lúc làm bài.
- **Bất biến:** sửa/lưu trữ câu hỏi gốc sau khi nộp không đổi điểm, đáp án, giải thích (đọc từ snapshot).
- **Ai gọi được:** chỉ chủ lượt (học viên): người khác 404, staff 403. Staff xem/chấm bài của học viên qua API chấm tay (M9b).
- **`GET /me/attempts`:** `?page&pageSize&assessmentId`, mới nhất trước; chỉ lượt của chính mình. Lượt quá hạn chưa ai chạm tới có thể còn hiện `in_progress` cho tới khi được mở lại hoặc lệnh quét chạy.

### Quyết định Chấm tay Writing (M9b)

Các mục đánh dấu **[FE]** là việc phía giao diện phải làm theo (chi tiết, JSON mẫu: `docs/FE_HANDOFF_ATTEMPT.md` mục 10-11).

- **Câu `essay`:** học viên gõ bài ngay trong hệ thống (không đính kèm tệp). `minWords` đặt theo từng câu (gợi ý Task 1 = 150, Task 2 = 250) và **chỉ là hướng dẫn: không chặn nộp** (IELTS trừ điểm chứ không cấm bài ngắn). **[FE]** hiển thị bộ đếm từ và nhắc khi chưa đủ `minWords`; số từ chuẩn là `wordCount` server trả về trong response autosave.
  Autosave essay (`PUT /attempts/:id/answers/:aqId` với `{ "answer": "văn bản" }`): giữ **nguyên văn** (xuống dòng, khoảng trắng), tối đa **20.000 ký tự**; chuỗi toàn khoảng trắng nghĩa là bỏ trống (`null`).
- **Rubric:** 4 tiêu chí IELTS Writing (`task_response`, `coherence_cohesion`, `lexical_resource`, `grammatical_range_accuracy`), mỗi tiêu chí **0-9, bước 0,5**. Rubric nằm ở câu hỏi và được **sao vào snapshot** lúc publish, nên chấm/chấm lại luôn theo rubric lúc ra đề.
- **Điểm câu** = trung bình 4 tiêu chí / 9 × `points` của câu (2 chữ số thập phân). Ví dụ (7 + 6,5 + 6,5 + 7) / 4 = 6,75: với `points = 9` ra 6,75; với `points = 18` ra 13,5. **Không** làm tròn kiểu band; hệ thống gọi đó là "điểm giáo viên chấm", không gọi là band.
- **Ai chấm:** **Admin** và **giáo viên được phân công lớp của đề**. **Manager chỉ xem** (hàng đợi, bài), chấm thì 403. Giáo viên lớp khác: 403 (xem cũng 403). Đề luyện tập công khai (không thuộc lớp) chỉ Admin chấm (giáo viên không thấy trong hàng đợi).
- **Hàng đợi** `GET /grading/queue`: mặc định bài **chờ chấm** (`status=pending`), **cũ nhất trước** theo thời điểm nộp; lọc `classId`, `assessmentId`, phân trang; `status=graded` để xem lại bài đã chấm. Chỉ lượt **đã chốt** mới có bài; **essay bỏ trống không vào hàng đợi** (0 điểm ngay lúc chốt, nên không chặn việc công bố). Hàng đợi không chứa toàn văn bài viết (chỉ `wordCount`); xem toàn văn ở `GET /answers/:answerId`.
- **Chấm** `PATCH /answers/:answerId/grade` với `{ "rubricScores": { <đủ 4 tiêu chí> }, "feedback"?: "..." }`. Thiếu/thừa tiêu chí, ngoài 0-9, sai bước 0,5, không phải số: **422** chỉ rõ tiêu chí sai. Học viên bỏ trống câu đó hoặc lượt chưa nộp: **409** (`NOT_GRADABLE` / `ATTEMPT_NOT_SUBMITTED`).
- **Chấm lại** được bất kỳ lúc nào: ghi người chấm + thời điểm; audit ghi điểm trước/sau và cờ `regrade` (**không** ghi nội dung bài viết hay nhận xét). Nếu kết quả đã công bố thì điểm học viên thấy đổi theo; tổng điểm lượt luôn tính lại từ các câu (không cộng dồn).
- **Điểm lượt và trạng thái:** tổng = điểm tự chấm + điểm giáo viên. `grading_status` của lượt: `pending` (chưa chấm câu nào) → `partial` (đã chấm một số) → `completed` (hết câu chờ). Khi `completed`, `status` của lượt chuyển **`graded`**. Mọi phép tính lại chạy trong transaction có khóa dòng lượt, nên hai giáo viên chấm hai câu của cùng một lượt song song vẫn ra tổng đúng.
- **Công bố kết quả:** `after_grading` chỉ mở khi lượt `completed` (`releaseReason` trước đó: `waiting_for_grading`). Các chính sách khác (`after_submit`, `after_close`, `manual`) vẫn theo giờ/cờ của chúng: nếu mở trong khi còn câu chờ chấm thì học viên thấy **điểm tạm thời** (chỉ phần đã chấm), `score.complete = false`, `score.pendingCount > 0`, `percentage = null`, và câu essay có `gradingStatus: "pending"`, `score: null` (không hiện 0). **[FE]** hiển thị "đang chấm" cho các câu này và chỉ hiện tỉ lệ khi `complete = true`.
- **Nhận xét và điểm tiêu chí của giáo viên** (`rubricScores`, `feedback`) chỉ xuất hiện trong kết quả **đã công bố**; thu hồi công bố (`resultsReleased = false`) thì ẩn lại. Payload làm bài (start/get/autosave/nộp) không bao giờ có rubric, điểm hay nhận xét.
- **Học viên:** payload làm bài của câu essay có `content.responseType = "long_text"` và `content.minWords`; kết quả đã công bố có thêm `gradingStatus`, `wordCount`, `rubricScores` (kèm nhãn), `feedback`, `gradedAt`; **không có** `correctAnswer` (không có đáp án chuẩn), `isCorrect = null`.
- **Mã lỗi 409 mới:** `ATTEMPT_NOT_SUBMITTED`, `NOT_GRADABLE`, `RUBRIC_MISSING`.

### Quyết định Speaking: nộp tệp và chấm (M9c)

Các mục đánh dấu **[FE]** là việc phía giao diện phải làm theo (chi tiết, JSON mẫu: `docs/FE_HANDOFF_ATTEMPT.md` mục 12).

- **Câu `file_submission`:** câu trả lời là **tệp ghi âm/video** (mp3, wav, mp4, webm), không phải văn bản. Mặc định **1 tệp/câu** (câu hỏi có thể khai báo `maxFiles` ≤ 3 và `allowedExtensions`). `maxDurationSeconds` **chỉ là hướng dẫn hiển thị**: server không đo được độ dài ghi âm (không có `ffprobe`), nên chỉ chặn bằng **dung lượng** (`MAX_UPLOAD_SIZE_MB`, mặc định 50 MB). **[FE]** nên kiểm tra thời lượng phía client.
- **Luồng nộp tệp [FE]:** (1) `POST /files` (multipart, `purpose=submission`) → nhận `id` của tệp; (2) `PUT /attempts/:attemptId/answers/:assessmentQuestionId/files/:fileId` để gắn tệp vào câu → trả danh sách tệp của câu; (3) gỡ bằng `DELETE` cùng đường dẫn. PUT/DELETE idempotent. Tải lên và gắn là hai bước riêng để tải tệp lớn không chiếm giữ khóa của lượt. Câu `file_submission` **không nhận văn bản** qua autosave (422, kể cả `null`).
- **Điều kiện gắn tệp:** tệp phải **của chính học viên** (người khác/không tồn tại: 404, không lộ tồn tại), đã tải xong, đúng `purpose=submission`, đúng loại cho phép của câu (422), số tệp tối đa `maxFiles` (409 `FILE_LIMIT_REACHED`), **mỗi tệp chỉ gắn vào một câu** (409 `FILE_ALREADY_USED`; ràng buộc cả ở DB), lượt còn mở (cùng ân hạn như autosave; sau khi nộp/hết giờ: 409 `ATTEMPT_CLOSED`, và hết giờ thì lượt được chốt). Quy tắc loại tệp/`maxFiles` lấy từ **snapshot**, nên sửa câu gốc không đổi luật của bài đang làm.
- **Payload học viên:** câu có `files: [{ fileId, name, extension, mimeType, sizeBytes }]` (`[]` nếu chưa nộp) và `answer = null`. Payload làm bài **không bao giờ** có rubric, điểm hay tệp nhận xét. Phát lại bản ghi: `POST /files/:fileId/access-url` rồi gán `url` vào `<audio>`/`<video>`.
- **Chấm Speaking:** giống essay (`PATCH /answers/:id/grade`) nhưng rubric là **4 tiêu chí IELTS Speaking**: `fluency_coherence`, `lexical_resource`, `grammatical_range_accuracy`, `pronunciation`, mỗi tiêu chí 0-9 bước 0,5; điểm câu = trung bình / 9 × `points`. Gửi tiêu chí của Writing cho câu Speaking: 422. Hàng đợi hiển thị `fileCount` (thay `wordCount`); chi tiết bài có `answer.files`.
- **Không nộp tệp nào = bỏ trống:** 0 điểm ngay lúc chốt, không vào hàng đợi, không chặn công bố `after_grading` (giống essay trống). Gắn rồi gỡ hết tệp cũng là bỏ trống.
- **Quyền truy cập tệp (quan trọng):** đây là lần đầu người **khác người tải lên** được đọc tệp của học viên. Bài nộp Speaking (`submission`) tải được bởi: chính học viên đã tải, **giáo viên được phân công lớp của đề** (gỡ khỏi lớp thì hết quyền ngay), Admin, Manager. **Học viên khác và giáo viên lớp khác nhận 403.** Giáo viên **không** xem được tệp chưa gắn vào bài nộp nào. Đề luyện tập công khai (không có lớp): chỉ Admin/Manager và chính học viên.
- **Tệp nhận xét của giáo viên:** tải bằng `POST /files` (`purpose=feedback`, Admin/Teacher), rồi `PUT /answers/:answerId/feedback-files/:fileId` để đính kèm vào một câu trả lời (essay hoặc Speaking); `DELETE` để gỡ. Chỉ **Admin và giáo viên của lớp** (Manager 403). Giáo viên chỉ dùng tệp của chính mình (Admin dùng được tệp của giáo viên); tối đa **3 tệp/câu** (409 `FEEDBACK_FILE_LIMIT`); chỉ gắn được vào câu của lượt **đã nộp** (409 `ATTEMPT_NOT_SUBMITTED`). Học viên chỉ tải được tệp nhận xét khi **kết quả đã công bố** (cùng chính sách `releasePolicy`); thu hồi công bố thì mất quyền ngay. **[FE]**
- **Kết quả đã công bố của câu Speaking:** có `files` (bài đã nộp), `feedbackFiles`, `gradingStatus`, `rubricScores` (kèm nhãn), `feedback`; không có `wordCount`, `correctAnswer`; `isCorrect = null`.
- **Xóa tệp:** tệp đã gắn vào bài nộp **không xóa được** bằng `DELETE /files/:id` (409 `FILE_IN_USE`) cho tới khi gỡ; giữ bằng chứng chấm điểm. Chính sách lưu trữ: **giữ như các tệp hiện tại (không tự xóa)**, việc dọn dẹp để giai đoạn sau.
- **Mã lỗi 409 mới:** `FILE_LIMIT_REACHED`, `FILE_ALREADY_USED`, `FEEDBACK_FILE_LIMIT`.
- **Schema:** `attempt_files` có thêm cột sinh `submission_file_id` + `UNIQUE` để DB chặn dùng lại một tệp bài nộp cho nhiều câu (cần dựng lại DB khi nâng cấp từ M9b).

- **Cấu hình mới:** `ATTEMPT_AUTOSAVE_GRACE_SECONDS` (mặc định 5; trong `.env`, **không** đọc từ bảng `system_settings`).

- Rate limit `/auth/register|login|refresh`: mặc định 20 request / 15 phút / IP, vượt thì `429 RATE_LIMITED`.

### Quyết định Thống kê (M10)

Chỉ ĐỌC; chỉ dùng dữ liệu thật; chỉ **điểm thô và %** (không quy đổi band). Quy tắc tính nằm ở `src/modules/analytics/aggregate.js` (hàm thuần, có test riêng).

1. **Lượt nào được tính:** đã chốt (`submitted`/`auto_submitted`/`graded`) **và** `gradingStatus` ∈ `not_required|completed` **và** có điểm tối đa > 0. Lượt còn câu chờ giáo viên chấm (`pending`/`partial`) **không vào trung bình**; chỉ đếm riêng ở `pendingGradingCount`.
2. **Nhiều lượt ở một đề:** mỗi (học viên, đề) lấy **lượt tốt nhất theo %**; hòa % thì lấy lượt mới hơn. Dashboard học viên hiển thị thêm lượt mới nhất và số lượt.
3. **Học viên chỉ thấy lượt đã CÔNG BỐ** (dùng đúng `resultReleaseState` của M8) và đã chấm xong; lượt chưa tính chỉ được báo bằng `awaitingResultCount` (số lượng, không kèm điểm). Staff thấy mọi lượt đã chấm xong, không phụ thuộc công bố.
4. **% theo kỹ năng** = tổng điểm / tổng điểm tối đa của kỹ năng (trọng số theo điểm, KHÔNG phải trung bình cộng các %); câu bỏ trống tính 0 điểm nhưng vẫn nằm trong điểm tối đa. Thống kê **lớp** và **dashboard** gộp trên các **lượt tốt nhất**; tổng quan **hệ thống** gộp trên **mọi lượt đã chấm xong** (nên hai con số có thể khác nhau: cố ý, vì tổng quan là báo cáo toàn hệ thống không chọn lượt).
5. **Thống kê lớp:** chỉ học viên còn ghi danh (`active`/`completed`) và chỉ đề đang `published` (đề lưu trữ/nháp không vào báo cáo). `assignments` = tình trạng nộp các đề loại `assignment`, hạn = `closesAt`: `submitted` (có lượt đã chốt, kể cả tự chốt lúc hết giờ) · `in_progress` · `not_started` · `overdue` (chưa nộp và đã quá `closesAt`).
6. **Quyền:** `/analytics/overview` Admin/Manager; `/classes/:id/analytics` Admin/Manager + giáo viên **của lớp đó** (giáo viên lớp khác 403, học viên 403, lớp không có 404); `/me/dashboard` chỉ học viên, id lấy từ token (không nhận từ client).
7. Tổng quan: người dùng `active` theo vai trò, lớp `active`, số lượt nộp trong **30 ngày** gần nhất (theo đồng hồ server), số lượt chờ chấm, % theo kỹ năng.
8. **[FE]** Các field `percentage`/`averageBestPercentage` có thể là `null` (chưa có dữ liệu): hiển thị "Chưa có", đừng hiển thị 0%.

### Quyết định Thảo luận lớp (M11)

Dùng 2 bảng có sẵn (`discussion_threads`, `discussion_replies`), **không đổi schema**. Nội dung là **văn bản thuần**, **không đính kèm tệp** ở MVP.

1. **Đọc:** ai xem được lớp (Admin, Manager, giáo viên **của lớp**, học viên đang ghi danh). **Viết** (đăng bài, trả lời): Admin, giáo viên của lớp, học viên ghi danh; **Manager chỉ đọc** (403 khi viết).
2. **Sửa nội dung bài** (`title`/`body`): **chỉ tác giả** (kể cả khi tác giả là giáo viên), và chỉ khi bài còn `open` (409 `THREAD_NOT_OPEN`). Admin/giáo viên **không** sửa lời người khác: họ kiểm duyệt bằng cách ẩn/đóng. Trả lời **không có chức năng sửa** (chỉ xóa mềm), vì bảng không có cột thời điểm sửa.
3. **Kiểm duyệt** (`status` của bài: `open`/`closed`/`hidden`; `status` của trả lời: `visible`/`hidden`): **Admin + giáo viên của lớp** ("moderator"). Học viên gửi `status` → 403. Một `PATCH` lẫn field sai quyền bị từ chối **nguyên khối** (không ghi gì).
4. **Xóa mềm** (`DELETE`): tác giả hoặc moderator, chỉ chuyển sang `hidden`, **không xóa dòng**. Tác giả **không tự khôi phục** được (chỉ moderator đổi `status` về `open`/`visible`). Vì không đổi schema nên không phân biệt được "tác giả xóa" với "moderator ẩn" trong DB; việc đó chỉ truy được qua audit (`details.by`).
5. **Không lộ sự tồn tại:** người không xem được lớp gọi API **bài** nhận **404**; học viên với bài/trả lời đã ẩn nhận **404** (kể cả chính tác giả). Riêng `GET /classes/:id/discussions` của người không xem được lớp là **403** (giống mọi API theo lớp).
6. **Trạng thái:** bài `closed`/`hidden` không nhận trả lời (409 `THREAD_NOT_OPEN`). Đóng bài **không chặn đọc**. Lớp `archived`: chỉ Admin/Manager còn thấy; ghi mới/sửa bị 409 `CLASS_ARCHIVED`, kiểm duyệt của Admin vẫn được.
7. **Nguyên tử:** kiểm tra "bài còn `open`" và việc ghi trả lời là **một câu SQL** (không có khoảng hở với việc moderator đóng bài); sửa nội dung cũng vậy.
8. **Danh sách:** bài có hoạt động mới nhất (bài hoặc trả lời **hiển thị** mới nhất) lên đầu; `replyCount` chỉ đếm trả lời hiển thị; `preview` = 200 ký tự đầu (cắt theo ký tự, không chẻ đôi emoji). Chi tiết bài phân trang **theo trả lời** (cũ nhất trước).
9. Giới hạn: tiêu đề 1-200, nội dung bài 1-5000, trả lời 1-3000 ký tự (sau khi cắt khoảng trắng hai đầu); field lạ → 422.
10. **[FE]** Nội dung **không bị lọc HTML**: FE **bắt buộc escape** khi hiển thị (React mặc định đã escape; **không** dùng `dangerouslySetInnerHTML`). `permissions`/`canDelete` trong payload chỉ để ẩn/hiện nút; server vẫn kiểm quyền ở mọi request.
11. Audit: tạo bài/trả lời, đổi trạng thái, xóa mềm (chỉ ghi id, trạng thái trước/sau, ai thực hiện; **không ghi nội dung**).

### Quyết định Import/Export Excel (M12, phần 1)

Phạm vi đã làm: **import câu hỏi**, **tệp mẫu**, **xuất ngân hàng câu hỏi**, **xuất kết quả lớp**. (Import học viên làm sau, cần đổi mật khẩu AUTH-06.) Dùng bảng `import_jobs` có sẵn, **không đổi schema**.

1. **Luồng import 2 bước:** (1) `POST /files` với `purpose = import` (chỉ `.xlsx`, kiểm tra nội dung thật; chỉ Admin/giáo viên); (2) `POST /questions/import` `{ fileId, status?, dryRun? }`. Tệp phải do **chính mình** tải lên (Admin: bất kỳ); tệp của người khác/không có: **404**. Tối đa **5 MB** (413 `FILE_TOO_LARGE`), **2000 dòng dữ liệu** sheet `Questions`, 500 dòng sheet `Groups`.
2. **Tất cả hoặc không gì cả:** cả tệp được kiểm tra **trước** khi ghi và ghi trong **một transaction**. Có lỗi thì **không lưu gì** (kể cả các dòng đúng): **422 `IMPORT_FAILED`**, `error.details[]` = `{ in:"file", sheet, row, field, message }` (**`row` là số dòng thật trong Excel**: dòng 1 = tiêu đề, dữ liệu từ dòng 2; `field` là tên cột), tối đa **200 lỗi** trả về (tổng số lỗi đếm đủ trong job). Job `failed` được ghi để xem lại (`GET /imports/:id`).
3. **dryRun:** `dryRun: true` kiểm tra đầy đủ (kể cả đụng độ quyền sở hữu/nhóm với dữ liệu hiện có) nhưng **không ghi, không tạo job**; luôn trả **200** `{ dryRun, valid, totalRows, errorCount, errors[], summary }`. Thành công thật: **201** job `completed` kèm `summary { groupsCreated, groupsUpdated, questionsCreated, questionsUpdated }`.
4. **Định dạng:** sheet `Questions` (bắt buộc) cột `externalId, skillCode, type, difficulty, topic, groupExternalId, prompt, options, answer, acceptedAnswers, maxWords, explanation, points`; sheet `Groups` (tùy chọn) cột `externalId, skillCode, title, topic, instructions, passageText`. Cột `id`, `status` (có trong tệp xuất) được nhận ra và bỏ qua. **Cột lạ bị báo lỗi** (tránh gõ nhầm). Tiêu đề không phân biệt hoa/thường. Tải tệp mẫu để xem đầy đủ cách điền (có sheet "Hướng dẫn").
5. **5 dạng tự chấm** (`multiple_choice`, `true_false_not_given`, `matching`, `fill_blank`, `short_answer`); `essay`/`file_submission` **không import được** (báo lỗi rõ), nhập trong hệ thống. Nội dung được kiểm bằng **đúng bộ luật** của API tạo câu thủ công (cùng `validateQuestionPayload`), nên import không lưu được thứ mà API từ chối.
6. **`options`:** các lựa chọn ngăn cách bằng `|`, dạng `A: nội dung | B: nội dung` (hoặc không ghi nhãn: tự gán A, B, C...; không được trộn). Nhãn = 1-10 ký tự chữ/số ngay trước dấu `:`. `true_false_not_given` để trống (TRUE/FALSE/NOT GIVEN; nếu đáp án là YES/NO thì YES/NO/NOT GIVEN). Đáp án khớp nhãn **không phân biệt hoa/thường** khi duy nhất. `acceptedAnswers` (chỉ fill_blank/short_answer) ngăn cách bằng `;`, đáp án chính **tự được thêm**. `maxWords` bắt buộc với dạng gõ chữ. `points` mặc định 1 (chấp nhận `0,5`).
7. **Idempotent theo `externalId`:** mã đã có thì **cập nhật** (không tạo trùng). Chỉ **chủ sở hữu hoặc Admin**; **`skillCode` và `type` không đổi**; nhóm tham chiếu phải của mình (hoặc Admin), cùng kỹ năng, chưa lưu trữ. **Cập nhật không đổi `status`** (không tự xuất bản lại câu đã lưu trữ). Câu/nhóm **mới** nhận `status` của lần import: mặc định **`published`** (vì chưa có API xuất bản hàng loạt), hoặc `draft`.
8. **Thứ tự trong nhóm = thứ tự dòng.** Nhóm mới: 1, 2, 3...; nhóm đã có: nối tiếp sau vị trí lớn nhất; câu đã có và vẫn ở nhóm cũ giữ nguyên vị trí. `groupExternalId` tham chiếu nhóm trong sheet `Groups` của tệp **hoặc** nhóm đã có (tìm theo `externalId`; nhóm tạo thủ công không có `externalId` thì không tham chiếu được).
9. **Công thức Excel không bao giờ được thực thi:** chỉ đọc giá trị đã lưu (ô công thức chưa có giá trị đọc ra trống). Văn bản bắt đầu bằng `=` được lưu nguyên văn như văn bản.
10. **An toàn tệp (zip bomb):** một `.xlsx` là tệp ZIP; tệp 300 KB có thể giải nén ra hàng trăm MB/GB và (đã thử) làm sập tiến trình Node. Hệ thống tự đọc mục lục ZIP, giải nén từng phần với **trần đầu ra thật** (một phần ≤ 16 MB, tổng ≤ 20 MB, không tin kích thước khai báo), đối chiếu kích thước/CRC, từ chối ZIP64/mã hóa/tên phần nguy hiểm, rồi đóng gói lại thành ZIP sạch trước khi đưa cho thư viện đọc Excel. Vi phạm: **422** (field `fileId`).
11. **Đồng thời:** các câu/nhóm có mã liên quan bị khóa theo thứ tự mã đã sắp xếp; quyết định (quyền, bất biến, vị trí) chạy trên dữ liệu **đã khóa**. Hai lần import chồng chéo cùng lúc: một bên có thể nhận **409 `IMPORT_CONFLICT`** (thử lại).
12. **Phân quyền:** import, tệp mẫu, lịch sử import: **Admin + giáo viên** (Manager, học viên 403). Job: Admin xem tất cả, người khác chỉ xem của mình (job người khác: **404**). **Xuất câu hỏi: Admin, Manager, giáo viên** (học viên 403) và chỉ trong **phạm vi nhìn thấy như danh sách** (giáo viên: mục đã publish của mọi người + của mình).
13. **Xuất câu hỏi** (CÓ đáp án): sheet `Questions` + `Groups` **import lại được** (xuất rồi import lại không đổi gì); câu essay/file_submission ở sheet `Manual` (chỉ để xem). Bộ lọc `skillCode, type, difficulty, topicId, groupId, status, mine`; mặc định không gồm `archived`; tối đa **5000** câu (422 `EXPORT_TOO_LARGE`: thêm bộ lọc). Câu tạo thủ công không có `externalId` thì cột `externalId` để trống (import lại cần mã).
14. **Xuất kết quả lớp** `GET /classes/:id/results/export`: Admin/Manager/giáo viên của lớp (cùng quyền và quy tắc tính với thống kê lớp). Sheet `Tổng hợp` + `Chi tiết` (mỗi học viên × đề: lượt tốt nhất, điểm thô, tối đa, %, số lượt đã nộp, trạng thái `Đã có điểm/Chờ chấm/Đang làm/Chưa làm`). **Điểm thô và %, không band.**
15. **Chống chèn công thức khi xuất:** ô văn bản bắt đầu bằng `=`, `+`, `-`, `@` (hoặc tab/CR) được thêm dấu `'`; số ghi dạng số. Import gỡ dấu `'` đó khi đứng trước `= + - @`.
16. **Tải xuống:** `Content-Type` xlsx, `Content-Disposition: attachment` (tên tệp do hệ thống đặt), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` (tệp chứa đáp án/điểm).
17. **[FE]** Import có hai bước gọi API và có thể trả 422 với bảng lỗi theo dòng: hiển thị bảng lỗi (sheet, dòng, cột, thông báo). Khuyến nghị gọi `dryRun` trước.
18. Audit: `import.questions` (số liệu + trạng thái), `export.questions`, `export.class_results`; **không** ghi nội dung câu hỏi/đáp án.

### Quyết định Mật khẩu và nhật ký đăng nhập (AUTH-06, AUTH-05)

1. **Tự đổi mật khẩu:** `POST /auth/change-password` `{ currentPassword, newPassword }` (cần đăng nhập, có rate limit như đăng nhập). Mật khẩu mới theo đúng quy tắc đăng ký (>= 8 ký tự, <= 72 byte) và **phải khác** mật khẩu hiện tại. Thành công trả **giống đăng nhập** (`tokenType, accessToken, expiresIn, user`) và **đặt lại cookie `refresh_token`**.
2. **Thu hồi phiên:** đổi mật khẩu thu hồi **mọi** refresh token cũ rồi cấp phiên mới cho thiết bị đang đổi: thiết bị khác không gia hạn được phiên; thiết bị này không bị văng. Access token cũ của thiết bị khác vẫn dùng được tối đa `ACCESS_TOKEN_TTL_SECONDS` (15 phút) vì là stateless. **[FE]** thay access token đang giữ bằng token trong response.
3. **Sai mật khẩu hiện tại trả 422** (`details[0].field = currentPassword`), **không phải 401**: FE tự refresh/đăng xuất khi gặp 401 trong khi người dùng vẫn đang đăng nhập hợp lệ. Mật khẩu mới trùng cũ: 422 (`newPassword`). Tài khoản vừa bị khóa (token còn hạn): 401.
4. **Admin đặt lại mật khẩu:** `POST /users/:id/reset-password` (không có body; body có field là 422). Server sinh mật khẩu tạm 14 ký tự (chữ hoa/thường/số, bỏ ký tự dễ nhầm) và trả **một lần duy nhất** ở `data.temporaryPassword` (DB chỉ giữ hash). Thu hồi mọi phiên của người đó. Response `Cache-Control: no-store`. **Admin không dùng cho chính mình** (403, dùng change-password). Tài khoản đang khóa vẫn đặt lại được nhưng vẫn không đăng nhập được cho tới khi mở khóa. Client **không** được tự chọn mật khẩu cho người khác.
5. **Chưa có cờ "bắt đổi mật khẩu khi đăng nhập lần đầu"** (cần đổi schema). **[FE]** nên nhắc/dẫn người dùng tới màn đổi mật khẩu sau khi họ đăng nhập bằng mật khẩu tạm (từ reset hoặc từ import học viên).
6. **Nhật ký đăng nhập:** `GET /users/:id/login-events?page&pageSize&success=true|false` (**chỉ Admin**). Mới nhất trước; gồm cả lần thất bại gắn với tài khoản (`failureReason`: `bad_password`, `account_not_active`). Lần dùng email không tồn tại không gắn với tài khoản nào nên không xuất hiện. Không có mật khẩu/token (chưa bao giờ được ghi). **[FE]** tùy chọn: tab "Nhật ký đăng nhập" ở trang chi tiết người dùng của Admin.
7. Audit: `user.change_password`, `user.reset_password` (chỉ sự kiện, **không** mật khẩu).

### Quyết định Import học viên (M12, phần 2)

Phạm vi: tạo **tài khoản học viên hàng loạt** từ Excel và ghi danh luôn vào lớp. Dùng `import_jobs` (`job_type = students`), **không đổi schema**.

1. **Chỉ Admin** (giống `POST /users`): `POST /users/import`, `GET /users/import/template`. Giáo viên/Manager/học viên: 403. Lịch sử vẫn xem ở `GET /imports?type=students` (Admin thấy tất cả).
2. **Luồng giống import câu hỏi:** `POST /files` với `purpose = import` (`.xlsx`) rồi `POST /users/import` `{ fileId, dryRun?, responseFormat? }` (body **strict**). `dryRun: true` luôn trả 200 `{ dryRun, valid, totalRows, errorCount, errors[], summary }`, **không ghi, không tạo job, không sinh mật khẩu**.
3. **Định dạng:** sheet `Students` (bắt buộc), dòng 1 là tiêu đề: `email` (bắt buộc), `fullName` (bắt buộc), `phone`, `classCode`. **Không có cột mật khẩu** (cột lạ như `password` bị từ chối). Tối đa **500 dòng** (mỗi tài khoản mới phải băm mật khẩu) và 5 MB. Mã lớp không phân biệt hoa/thường; email được chuẩn hóa chữ thường.
4. **Tất cả hoặc không gì cả**, kiểm tra 2 giai đoạn: (a) lỗi trong tệp (email sai, trùng trong tệp, thiếu họ tên, số điện thoại/mã lớp sai); (b) chỉ khi (a) sạch mới đối chiếu DB: email thuộc **tài khoản không phải học viên**, tài khoản đang **khóa/lưu trữ**, lớp **không tồn tại**, lớp **đã hoàn thành/lưu trữ**, lớp **hết chỗ** (sĩ số tính cả những người được thêm ở các dòng phía trên). Có lỗi: **422 `IMPORT_FAILED`** (`details[]` = `{ in:"file", sheet, row, field, message }`), ghi job `failed`, **không tạo gì**.
5. **Mật khẩu tạm:** server sinh cho mỗi tài khoản **mới**, trả **một lần** ở response (không lưu ở DB thô/job/audit/log). **Cache-Control: private, no-store.** Hai dạng trả về: mặc định JSON `201 { data: { ...job, accounts: [{ row, email, fullName, classCode, userId, created, enrollment, temporaryPassword }] } }`; hoặc `responseFormat: "xlsx"` trả luôn **tệp kết quả** (sheet `Kết quả`: Dòng, Email, Họ tên, Mã lớp, Tài khoản, Ghi danh, Mật khẩu tạm) kèm header `X-Import-Job-Id`. **[FE]** phải cho người dùng **tải/sao chép ngay**: không có cách xem lại.
6. **Idempotent theo email:** email đã có tài khoản **học viên đang hoạt động** thì **không** tạo lại, **không** đổi mật khẩu/họ tên (import không phải đường để chiếm/ghi đè tài khoản có sẵn); chỉ được **ghi danh thêm** (`enrollment`: `created` | `reactivated` (học viên từng rút) | `already_enrolled` | `null` nếu không có `classCode`). Import lại cùng tệp: `usersCreated: 0`, `temporaryPassword: null`, không ghi danh lặp.
7. **`summary`:** `{ usersCreated, usersExisting, enrollmentsCreated, enrollmentsSkipped }` (`enrollmentsCreated` gồm cả ghi danh lại).
8. **Đồng thời:** khóa dòng user (theo email) rồi dòng lớp (theo id) trong một transaction, cùng quy tắc sĩ số như `POST /classes/:id/enrollments` nên import và ghi danh thủ công đồng thời không làm lớp vượt chỗ. Số ghi danh đang hoạt động được đọc bằng **đọc có khóa** (không dùng ảnh chụp REPEATABLE READ cũ). Bên thua trong một vụ tranh chấp nhận **422** (lớp đã đầy) hoặc **409 `IMPORT_CONFLICT`** (deadlock/khóa): thử lại.
9. **Mật khẩu tạm dùng bcrypt cost tối đa 8** (vì ~80 bit ngẫu nhiên, không brute-force được) để import hàng trăm học viên không giữ máy chủ hàng chục giây; khi người dùng đổi mật khẩu thì hash mới theo cost cấu hình.
10. **Tệp mẫu** `GET /users/import/template`: dòng ví dụ dùng đuôi `@example.invalid` (không thể là email thật). Xóa dòng ví dụ trước khi import, nếu không các tài khoản ví dụ sẽ được tạo thật.
11. Audit: `import.students` chỉ ghi **số liệu** (không email, không mật khẩu).
12. **[FE]** Quy trình gợi ý: tải tệp mẫu → chọn tệp → `POST /files` → **chạy thử** (`dryRun`) hiển thị bảng lỗi → xác nhận → import thật với `responseFormat: "xlsx"` (tự tải tệp kết quả) hoặc JSON (FE tự dựng bảng mật khẩu để sao chép).

### Quyết định Trắc nghiệm chọn nhiều đáp án (M9d, dạng `multiple_select`)

IELTS "Choose TWO/THREE letters". Chỉ cho kỹ năng **listening/reading** (như các dạng tự chấm khác).

1. **Cấu trúc câu hỏi:** `content = { prompt, responseType: "multi_choice", options: [{ value, text }] (3-10, nhãn không trùng, KHÔNG bị trộn kể cả khi đề bật shuffleOptions), selectCount: N (2-5, phải nhỏ hơn số lựa chọn) }`; `answerKey = { answers: [đúng N giá trị khác nhau, đều là value của một lựa chọn], gradingMethod: "normalized_exact" }`. **Không có** `answer`/`acceptedAnswers` (thứ tự không quan trọng, không có "cách viết khác"). Schema `.strict()`: field của dạng khác bị từ chối.
2. **Điểm:** `points` mặc định = **N** (mỗi đáp án đúng 1 điểm như IELTS); có thể đặt khác, khi đó mỗi đáp án đúng được `points/N` (làm tròn 2 chữ số). **Đổi cấu trúc dữ liệu đã chốt:** đây là dạng DUY NHẤT có **điểm một phần**; đáp án sai KHÔNG bị trừ điểm.
3. **Làm bài (autosave):** `PUT /attempts/:id/answers/:assessmentQuestionId` với `{ "answer": ["A", "C"] }` (**mảng** giá trị lựa chọn). Server: chuẩn hóa về **thứ tự lựa chọn của câu** (gửi `["C","A"]` được lưu/trả lại `["A","C"]`); chọn **ít hơn N** được phép (điểm một phần); chọn **quá N**, **trùng giá trị**, **giá trị lạ**, hoặc gửi **chuỗi** => **422** field `answer`; `[]` hoặc `null` = xóa câu trả lời. Ngược lại, gửi **mảng** cho dạng khác (một đáp án, điền từ, essay) => **422** (không phải 500).
4. **Số câu hiển thị:** câu chọn nhiều **chiếm N số**: `number` là số đầu, `numberEnd` là số cuối (chỉ có ở dạng này), câu kế tiếp đánh số từ `numberEnd + 1`. **[FE]** hiển thị "Questions 5-6". `totalQuestions` trong kết quả vẫn đếm theo **câu trong đề**.
5. **Chấm (khi chốt lượt):** mỗi giá trị đúng được `points/N`; thứ tự và giá trị lặp không ảnh hưởng; chọn quá N (chỉ có thể xảy ra nếu dữ liệu bị sửa tay) = 0 điểm; bỏ trống = 0. **`isCorrect = true` chỉ khi đạt TRỌN điểm**; điểm một phần có `score > 0` nhưng `isCorrect = false`. Lượt chỉ có câu tự chấm nên không cần giáo viên.
6. **Kết quả đã công bố:** mỗi câu có `answer` (mảng), `isCorrect`, `score`, `maxScore`, **`correctAnswers`** (mảng, thay cho `correctAnswer` đơn lẻ: dạng này **không có** `correctAnswer`), **`selectedCorrectCount`**. `score.correctCount` chỉ đếm câu đạt trọn điểm.
7. **Không lộ đáp án:** payload làm bài chỉ có `selectCount` (hướng dẫn "chọn N"), không có `answers`/`correctAnswers`/`answerKey`; kết quả chưa công bố chỉ có trạng thái. Snapshot lúc publish bất biến: sửa câu gốc sau đó không đổi `selectCount`, giới hạn chọn hay cách chấm của đề đã giao.
8. **Excel (M12):** import/export hỗ trợ dạng này. Cột `type = multiple_select`; cột `options` như trắc nghiệm; cột `answer` là các nhãn đúng ngăn cách bằng `|` (vd `B|D`, nhãn viết thường được chuẩn hóa nếu duy nhất); **N = số nhãn** (không có cột riêng để khỏi lệch); `points` bỏ trống = N. Xuất ghi `answer` đúng định dạng này nên **import lại ổn định**.
9. **Đổi schema:** ENUM `question_type` ở `questions` và `assessment_questions` có thêm `multiple_select`. Dựng DB mới từ `sql/02_schema.sql` là đủ; DB đã có dữ liệu chạy `sql/04_migration_m9d_multiple_select.sql` (chỉ mở rộng ENUM, chạy lặp được).

### Quyết định R11 phía BE (v2.8: hỗ trợ FE hoàn thiện)

Tất cả đều là THÊM, không đổi hợp đồng đang chạy. Việc **[FE]** cần làm đi kèm nằm ở `docs/FE_BE_INTEGRATION.md` mục 4.

1. **Điểm cả lượt ở trang chấm:** `GET /answers/:id` và phản hồi của lệnh chấm có thêm `attemptScores { objectiveScore, teacherScore, totalScore, maxScore }` (null nếu chưa có). `totalScore` là điểm cộng dồn (tự chấm + phần giáo viên đã chấm tới lúc này), chỉ là điểm cuối khi lượt đã `graded`. Chỉ để HIỂN THỊ: vẫn không có điểm tổng giáo viên tự nhập và không có nút "Hoàn tất chấm" (PRD 13.6 mục 1).
2. **Lọc hỏi đáp ở BE:** `?q=` (tối đa 100 ký tự; `%`, `_`, `\` được thoát nên là chữ thường; toàn khoảng trắng = không lọc) và `?mine=true`. Kết hợp được với `status`. Giá trị lạ => 422.
3. **Sắp xếp lại đề nháp:** hai API `PUT .../sections/order` và `PUT .../sections/:sectionId/questions/order`. Chỉ đề `draft`. Danh sách id phải là hoán vị đúng và đủ: thiếu/thừa/trùng/id lạ => 422 `VALIDATION_ERROR` và thứ tự cũ giữ nguyên (thường do FE cầm danh sách cũ: tải lại đề). Trả cả đề đã sắp xếp.
4. **Sửa cả bộ nhóm câu (bộ ghép nối):** `PUT /question-groups/:groupId/structure`, body `{questions:[{questionId?, type, difficulty, content, answerKey, explanation?, points?, status?}]}` (1-60 câu; thứ tự mảng = vị trí 1..n).
   - Có `questionId` = giữ id và cập nhật (không đổi `type`; không gửi `points` thì giữ điểm cũ). Không có = thêm câu mới (trạng thái mặc định theo nhóm). Câu đang có mà không được liệt kê = **lưu trữ** (không xóa cứng).
   - Chủ nhóm hoặc Admin. Lỗi nội dung báo theo `questions[i].…` và không đổi gì.
   - **409 `QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT`:** có đề không còn là nháp (đã xuất bản/lưu trữ) đang dùng các câu của nhóm. **409 `QUESTION_GROUP_IN_DRAFT_ASSESSMENT`:** một câu bị bỏ vẫn nằm trong đề nháp (gỡ khỏi đề nháp trước; giữ câu và sửa nội dung thì vẫn được, đề nháp thấy nội dung mới). **409 `QUESTION_GROUP_CHANGED`:** bộ câu vừa bị người khác đổi.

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
| POST | `/auth/change-password` | Đã đăng nhập | Đổi mật khẩu của chính mình (thu hồi phiên cũ, cấp phiên mới) |

## 3. Users, courses, classes

| Method | Path | Quyền điển hình | Mục đích |
|---|---|---|---|
| GET/POST | `/users` | Admin | Danh sách/tạo người dùng |
| GET/PATCH | `/users/:id` | Admin hoặc chính user cho field được phép | Đọc/cập nhật |
| PATCH | `/users/:id/status` | Admin | Khóa/mở tài khoản |
| POST | `/users/:id/reset-password` | Admin (không cho chính mình) | Đặt lại mật khẩu, trả mật khẩu tạm một lần |
| GET | `/users/:id/login-events` | Admin | Nhật ký đăng nhập của một tài khoản |
| POST | `/users/import` | Admin | Import học viên từ Excel (tạo tài khoản + ghi danh) |
| GET | `/users/import/template` | Admin | Tệp mẫu import học viên |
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
| POST | `/questions/import` | ✅ M12. Import XLSX (validate toàn bộ trước khi ghi, báo lỗi theo dòng, một transaction) |
| GET | `/questions/import/template` | ✅ M12. Tệp mẫu |
| GET | `/questions/export` | ✅ M12. Xuất ngân hàng câu hỏi |
| GET | `/imports`, `/imports/:jobId` | ✅ M12. Lịch sử import và báo cáo lỗi |
| GET | `/classes/:classId/results/export` | ✅ M12. Xuất kết quả lớp |
| GET | `/questions/export` | Export dữ liệu mà user được phép xuất |
| GET/POST | `/assessments` | Liệt kê/tạo hoạt động đánh giá. **Danh sách có sẵn `sectionCount`/`questionCount`/`totalPoints`** (không kèm `sections`). **POST nhận thêm `sections: [{ skillCode, title, instructions?, timeLimitMinutes?, questionIds[] }]` để tạo đề kèm cấu trúc trong MỘT transaction** (lỗi 422 thì không tạo đề nào) |
| PUT | `/grading/attempts/:attemptId/overall-feedback` | ✅ Đặt/xóa nhận xét chung cho cả lượt (≤ 2000 ký tự; `null`/rỗng = xóa). Admin + giáo viên của lớp; lượt đã nộp. Học viên thấy ở `GET /attempts/:id/result` (`overallFeedback`) khi kết quả đã công bố |
| PUT | `/assessments/:id/structure` | ✅ Thay TOÀN BỘ cấu trúc (phần + câu) của đề **nháp** trong một transaction (`sections: []` = xóa sạch; đã publish => 409 `ASSESSMENT_NOT_DRAFT`). id phần/câu được tạo lại |
| PUT | `/assessments/:id/sections/order` | ✅ v2.8 **[FE]** Sắp xếp lại section của đề **nháp**: body `{sectionIds}` = hoán vị ĐÚNG và ĐỦ các section hiện có (sai => 422, thứ tự cũ giữ nguyên; đã publish => 409 `ASSESSMENT_NOT_DRAFT`). Trả cả đề, `position` đánh lại 1..n |
| PUT | `/assessments/:id/sections/:sectionId/questions/order` | ✅ v2.8 **[FE]** Sắp xếp lại câu trong một section của đề nháp: body `{assessmentQuestionIds}` (id câu TRONG ĐỀ), cùng quy tắc hoán vị. Không ép câu cùng nhóm đứng liền nhau |
| PUT | `/question-groups/:groupId/structure` | ✅ v2.8 **[FE]** Thay cả bộ câu con của nhóm (sửa cả bộ ghép nối) trong một transaction: `questions[]` có `questionId` = giữ/cập nhật, không có = thêm, thiếu = lưu trữ. 409 `QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT` / `QUESTION_GROUP_IN_DRAFT_ASSESSMENT` / `QUESTION_GROUP_CHANGED` |
| GET | `/assessments/:id/results` | ✅ Bảng kết quả từng học viên của một đề đã publish của lớp: lượt tốt nhất, số lượt, trạng thái (`graded`/`pending_grading`/`in_progress`/`not_started`/`no_score`), `pendingAttemptId`. Admin/Manager/giáo viên của lớp; cùng phép tính với thống kê lớp |
| GET/PATCH | `/assessments/:id` | Chi tiết/cập nhật hoạt động |
| POST | `/assessments/:id/publish` | Validate và snapshot đề trước khi công bố |

Student-facing assessment payload must include question content and safe display metadata only. It must not include `answer_key_json`, `answer_key_snapshot_json`, grading-only rubric, or correctness flags before release is allowed.

## 6. Attempts and grading

| Method | Path | Mục đích |
|---|---|---|
| POST | `/assessments/:id/attempts` | ✅ M7. Tạo/bắt đầu attempt (idempotent: 201 mới, 200 trả lại lượt dở) và trả deadline server-side |
| GET | `/attempts/:attemptId` | ✅ M7. Tiếp tục làm bài: câu hỏi (đã trộn), câu trả lời đã lưu, thời gian còn lại; chạm vào lượt quá hạn sẽ chốt nó |
| PUT | `/attempts/:attemptId/answers/:assessmentQuestionId` | ✅ M7. Autosave một câu trả lời; retry-safe |
| POST | `/attempts/:attemptId/submit` | ✅ M7. Submit idempotently; server kiểm tra deadline |
| GET | `/attempts/:attemptId/result` | ✅ M8. Kết quả theo chính sách release (chưa công bố: chỉ trạng thái) |
| GET | `/me/attempts` | ✅ M8. Lịch sử attempt của bản thân (điểm chỉ ở lượt đã công bố) |
| GET | `/grading/queue` | ✅ M9b. Hàng đợi chấm (teacher: lớp mình phụ trách; Admin/Manager: tất cả; mặc định chờ chấm, cũ nhất trước). Mỗi dòng có `attempt: { gradingStatus, manualCount, gradedCount }` = tiến độ chấm của cả lượt |
| GET | `/answers/:answerId` | ✅ M9b. Xem một bài để chấm (văn bản, số từ, rubric, kết quả chấm hiện tại) |
| PATCH | `/answers/:answerId/grade` | ✅ M9b. Chấm/chấm lại theo rubric + nhận xét (Admin, teacher của lớp; Manager 403) |

## 7. Files and discussions

| Method | Path | Mục đích |
|---|---|---|
| POST | `/files` | Upload multipart; kiểm tra mime/type/size |
| GET | `/files/:fileId/download` | Download sau khi kiểm tra quyền |
| GET/POST | `/classes/:classId/discussions` | ✅ M11. Liệt kê/tạo thảo luận trong lớp. v2.8 **[FE]**: GET nhận thêm `?q=` (tìm trong tiêu đề + nội dung) và `?mine=true` (chỉ bài của mình), lọc ở BE nên phân trang đúng |
| GET/PATCH/DELETE | `/discussions/:threadId` | ✅ M11. Chi tiết + trả lời / sửa (tác giả) hoặc kiểm duyệt (moderator) / xóa mềm |
| POST | `/discussions/:threadId/replies` | ✅ M11. Trả lời thảo luận |
| PATCH/DELETE | `/discussions/:threadId/replies/:replyId` | ✅ M11. Ẩn/hiện (moderator) / xóa mềm (tác giả hoặc moderator) |

## 8. Analytics

- ✅ M10 `GET /analytics/overview` — Admin/Manager; tổng quan toàn hệ thống.
- ✅ M10 `GET /classes/:classId/analytics` — Admin/Manager hoặc Teacher của lớp; theo đề, theo học viên, theo kỹ năng, tình trạng nộp bài tập.
- ✅ M10 `GET /me/dashboard` — Student; điểm trung bình, theo kỹ năng, bài tập (chỉ lượt đã công bố).
- `GET /classes/:classId/progress` — Admin/Manager hoặc Teacher được phân công.
- `GET /me/progress` — Student; dữ liệu bản thân.

## 9. Contract must-haves

1. Backend xác minh quyền ở mọi request, không dựa vào route guard FE.
2. Pagination/error envelope nhất quán.
3. Mọi route có schema request và response được phản ánh trong Swagger/OpenAPI.
4. Các response liên quan attempt phân biệt status `in_progress`, `submitted`, `auto_submitted`, `graded` và các trạng thái lỗi.
5. Kết quả Writing/Speaking có trạng thái chờ chấm; không giả lập auto score.
6. Tất cả thay đổi API có ghi chú để hai thành viên cập nhật code tương ứng.

## 10. Bổ sung sau review

### Tài khoản và hồ sơ

- `POST /auth/login` nhận `{email,password}` hoặc `{username,password}`. Chỉ Student có username `hv-<user_id>`. Username nhận chữ hoa/thường và khoảng trắng hai đầu, ID phải là số nguyên dương an toàn. Thiếu hoặc gửi đồng thời hai định danh trả 422. Sai tài khoản hoặc mật khẩu trả 401. Mật khẩu đúng cho tài khoản bị khóa/lưu trữ trả 403 `ACCOUNT_LOCKED`. `login_events.email_attempted` ghi định danh nhập vào với cả hai dạng.
- DTO user thêm `username` (null cho staff), `hasContactEmail`, `dateOfBirth` và `placeOfBirth`. `email` giữ kiểu string để tương thích. FE dùng `hasContactEmail` để phân biệt email liên hệ. Miền `@accounts.invalid` dành cho import theo mã học viên. Public register, Admin tạo/sửa email và import theo email từ chối miền này. Đăng nhập tài khoản nội bộ bằng username. Admin tìm user theo username đầy đủ qua `GET /users?q=hv-...`.
- Admin có thể gửi `dateOfBirth` (YYYY-MM-DD, ngày lịch hợp lệ, không sau ngày hiện tại tại Việt Nam) và `placeOfBirth` (trim, 200 ký tự) cho Student qua `POST /users` và `PATCH /users/:id`. Bỏ key khi PATCH giữ giá trị cũ, `null` xóa. Chính chủ đọc hồ sơ và đổi mật khẩu qua endpoint hiện có. PATCH username trả 422. Admin đổi email hoặc role của tài khoản nội bộ trả 403. Roster và kết quả lớp giữ tập trường danh tính tương thích. Hai trường ngày/nơi sinh chỉ xuất hiện ở hồ sơ Admin/chính chủ, phản hồi import Admin và API phiếu thi Admin.

### Excel học viên

- `GET /users/import/template?format=input` tải sheet `INPUT`. Mặc định hoặc `format=legacy` tải mẫu `Students`. Một tệp chỉ có một sheet nguồn (`Students` hoặc `INPUT`). Sheet `OUTPUT` đi kèm được bỏ qua.
- INPUT có STT, Họ và tên đệm, Tên, Ngày, tháng, năm sinh, Nơi sinh (theo giấy khai sinh), Mã học viên, Email, Số điện thoại và Mã lớp. Tên bắt buộc, tổng họ tên tối đa 150 ký tự. Ngày sinh có thể là ngày Excel, DD/MM/YYYY, DD-MM-YYYY hoặc YYYY-MM-DD. Ô mã và số điện thoại nên định dạng Text.
- Mỗi dòng INPUT chọn một email liên hệ hoặc mã học viên 2–40 ký tự ASCII (chữ, số, gạch nối, gạch dưới, bắt đầu bằng chữ/số). Giữ cùng mã khi nhập lại. Email nội bộ được suy ra từ mã, ví dụ `student.hv-a001@accounts.invalid`. STT chỉ dùng hiển thị. Công thức và macro bị từ chối. Tệp tối đa 5 MB và 500 dòng.
- Dry-run tệp đọc được trả 200 và tóm tắt tạo mới/đã có/ghi danh. Tệp sai định dạng trả lỗi 4xx trước khi kiểm tra dòng. Commit giữ hợp đồng JSON/XLSX 201. INPUT xuất `OUTPUT` với tên tách từ nguồn, tên đầy đủ/ngày/nơi sinh từ tài khoản đã lưu và username. JSON thêm username, cờ email, ngày/nơi sinh và các trường nguồn với INPUT. Legacy giữ sheet `Kết quả`. Import lại giữ hồ sơ, mật khẩu và ghi danh đã có. Lịch sử chỉ lưu số liệu và lỗi.

### Phiếu dự thi thử và tiến độ

- `GET /assessments/:assessmentId/exam-tickets?page=1&pageSize=50` chỉ Admin. 404 khi đề thiếu hoặc chưa phải mock test đã công bố của một lớp. Trả `{data:{assessment,students},pagination}`, học viên có ghi danh active đúng lớp, giới hạn 100 người mỗi trang. Mỗi dòng có ID, họ tên, username, ngày/nơi sinh nullable và mã tham chiếu `IELTS-<assessmentId>-<studentId>`. Phản hồi `private, no-store`. Trang preview cho phép chọn người từ roster của trang hiện tại rồi In / Lưu PDF từ trình duyệt.
- `GET /classes/:id/progress` thêm username trong `student`. Các chỉ số dựa trên tiến độ đã ghi ở bài đã công bố. Ngày giờ hoạt động gần nhất hiển thị theo giờ Việt Nam.
