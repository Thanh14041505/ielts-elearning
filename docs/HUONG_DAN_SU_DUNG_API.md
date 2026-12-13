# Hướng dẫn dùng và kiểm thử API (milestone hiện tại: M9d chọn nhiều đáp án, AUTH-06 mật khẩu, M12 phần 2 import học viên, bảo trì)

Tài liệu này đi từng bước: cài đặt, chạy server, thử API bằng 4 cách, JSON mẫu cho từng endpoint, bảng test case,
cách chạy test tự động, và xử lý lỗi thường gặp.

> **Phạm vi hiện tại:** đăng nhập/phân quyền, người dùng, khóa học, lớp, phân công giáo viên, ghi danh, bài học, tiến độ học, tệp (upload/tải/phát audio),
> **ngân hàng câu hỏi** (kỹ năng, chủ đề, nhóm câu hỏi/đoạn đọc/audio, câu hỏi 5 dạng: trắc nghiệm, Đúng/Sai/Không có thông tin, điền từ, ghép tiêu đề `matching`, trả lời ngắn `short_answer`),
> và **đề thi** (tạo đề, chia section, chọn câu thủ công hoặc tự động theo tiêu chí, publish kèm snapshot, nhân bản, lưu trữ; học viên xem thông tin đề).
> **M9d (chọn nhiều đáp án) đã có: Bước 23.** Đổi/đặt lại mật khẩu, nhật ký đăng nhập và import học viên: Bước 20-22. **Nâng cấp từ bản trước M9d:** chạy `sql/04_migration_m9d_multiple_select.sql` (chỉ mở rộng ENUM, chạy lặp được) hoặc dựng lại DB từ `sql/02_schema.sql`.

> **Về môi trường đã kiểm chứng:** mọi lệnh và bộ test dưới đây mình đã chạy thật trên Linux với Node 22 và MySQL 8.0.46.
> Các lệnh PowerShell cho Windows là cú pháp chuẩn nhưng **mình chưa chạy trên máy Windows**; nếu có lệnh nào lỗi, hãy báo lại.
> Postman collection đã được chạy tự động bằng Newman (công cụ dòng lệnh của Postman), chưa chạy qua giao diện Postman Desktop. Có thể chạy lại nhiều lần trên cùng database (import dùng lớp `PM-IMPORT` và email cố định, chấp nhận trạng thái đã có).

---

## 1. Chuẩn bị

| Cần có | Phiên bản | Kiểm tra |
|---|---|---|
| Node.js | **20.11 trở lên** (đã thử 22) | `node -v` |
| MySQL | **8.0 trở lên** (MariaDB 10.11 đã chạy thử đạt 300/300 test) | `mysql --version` |
| Postman (tùy chọn) | bản mới | để chạy bộ test tự động có sẵn |

## 2. Cài đặt và chạy server (làm một lần)

### Bước 1: Tạo database

Từ thư mục gốc của dự án (chạy lần lượt, đúng thứ tự `01` → `02` → `03`):

**Mọi hệ điều hành** (chạy ở thư mục gốc dự án, mỗi lệnh hỏi mật khẩu root MySQL):
```
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/01_create_database.sql"
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/02_schema.sql"
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/03_seed_reference_data.sql"
```
Để chính `mysql` đọc file (`source`) thay vì dùng `<` hoặc `|`: PowerShell 5.1 không hỗ trợ `<`, và khi pipe sẽ làm hỏng ký tự tiếng Việt trong file seed.
Windows không nhận lệnh `mysql`? Dùng cách dễ hơn: mở file `.sql` trong **MySQL Workbench** (File → Open SQL Script) và bấm chạy (⚡) theo đúng thứ tự 01 → 02 → 03.

Kiểm tra: trong MySQL chạy `USE ielts_elearning; SHOW TABLES;` phải thấy **27 bảng**, và `SELECT code FROM roles;` có `admin, manager, teacher, student`.

> Nếu đã chạy bản SQL cũ trước đó: chạy `DROP DATABASE ielts_elearning;` rồi làm lại từ đầu, vì schema đã thêm cột.

### Bước 2 (khuyến nghị): Tạo user MySQL riêng cho ứng dụng

```sql
CREATE USER 'ielts_app'@'localhost' IDENTIFIED BY 'DAT_MAT_KHAU_MANH_O_DAY';
GRANT ALL ON ielts_elearning.* TO 'ielts_app'@'localhost';
FLUSH PRIVILEGES;
```
Dùng `root` khi chạy local cũng được, nhưng đừng dùng `root` ở môi trường thật.

### Bước 3: Cài thư viện và tạo file `.env`

```bash
cd backend
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Mở `backend/.env` và sửa các dòng sau (các dòng còn lại để mặc định):

```ini
DB_USER=ielts_app
DB_PASSWORD=DAT_MAT_KHAU_MANH_O_DAY
DB_NAME=ielts_elearning

# Bắt buộc, tối thiểu 32 ký tự ngẫu nhiên. Tạo nhanh bằng lệnh bên dưới rồi dán vào:
JWT_ACCESS_SECRET=...

# Tài khoản Admin đầu tiên (mật khẩu >= 12 ký tự)
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=Mat-khau-admin-cua-ban-2026
ADMIN_FULL_NAME=Quản trị viên

# CHỈ KHI TEST: tăng giới hạn đăng nhập để chạy Postman/smoke nhiều lần liền không bị 429
AUTH_RATE_LIMIT_MAX=200
```
Tạo `JWT_ACCESS_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`

> **Vì sao cần `AUTH_RATE_LIMIT_MAX=200`:** mặc định server chỉ cho 20 lần đăng nhập/đăng ký trong 15 phút mỗi IP (chống dò mật khẩu).
> Mỗi lần chạy Postman collection hoặc smoke test dùng khoảng 10 lần đăng nhập, nên chạy 2-3 lần liền sẽ gặp lỗi `429 RATE_LIMITED`. Đó là tính năng, không phải lỗi.

### Bước 4: Tạo Admin đầu tiên

```bash
npm run seed:admin
```
Kết quả mong đợi: `Đã tạo Admin: admin@example.com (id=1)...`. Chạy lại lần nữa sẽ báo "đã tồn tại" và không làm gì (an toàn).

### Bước 5: Chạy server

```bash
npm run dev
```
Phải thấy dòng log có `"msg":"server_started"` và `"port":4000`. Nếu thấy lỗi "Cấu hình môi trường không hợp lệ", đọc dòng báo thiếu biến nào (xem mục 10).

### Bước 6: Kiểm tra server sống

Mở trình duyệt: http://localhost:4000/api/v1/health — kết quả mong đợi:

```json
{ "data": { "status": "ok", "version": "0.1.0", "uptimeSeconds": 3,
            "checks": { "database": "ok", "uploadDir": "ok" } } }
```
Nếu `status` là `degraded` (HTTP 503), một trong hai check bị `fail`: kiểm tra MySQL đang chạy và thông tin `DB_*` trong `.env`.

---

## 3. Bốn cách thử API

Chọn cách phù hợp. **Khuyến nghị: B (Postman, chạy tự động) rồi A (Swagger, thử tay).**

### Cách A: Swagger UI (thử tay, không cần cài gì)

1. Mở http://localhost:4000/api/v1/docs.
2. Mở `POST /auth/login` → **Try it out** → nhập JSON → **Execute**:
   ```json
   { "email": "admin@example.com", "password": "Mat-khau-admin-cua-ban-2026" }
   ```
3. Copy giá trị `data.accessToken` trong response.
4. Bấm nút **Authorize** (góc phải trên) → dán token → **Authorize** → **Close**.
   **Chỉ dán token, đừng gõ chữ "Bearer"** (Swagger tự thêm).
5. Thử các endpoint khác. Token sống **15 phút**; hết hạn thì đăng nhập lại và Authorize lại.
6. Muốn thử với vai trò khác (giáo viên, học viên): đăng nhập bằng tài khoản đó, rồi Authorize lại bằng token mới.

Upload tệp trong Swagger: mở `POST /files` → Try it out → chọn tệp ở ô `file`, chọn `purpose` → Execute.

### Cách B: Postman collection (tự chạy 280 request, 411 kiểm tra; phủ M1-M12, M9d, đổi mật khẩu và import học viên)

1. Postman → **Import** → chọn 2 file trong `docs/postman/`:
   - `ielts-api.postman_collection.json`
   - `ielts-local.postman_environment.json`
2. Góc phải trên chọn môi trường **IELTS local**. Bấm biểu tượng mắt (👁) → **Edit** môi trường, sửa:
   - `adminEmail`, `adminPassword`: đúng tài khoản Admin ở bước 4 (mặc định file ghi `DOI-MAT-KHAU-ADMIN-CUA-BAN` để nhắc bạn đổi).
   - Nếu server không chạy ở cổng 4000: sửa `baseUrl` và `origin`.
3. **Cho Postman đọc được các tệp mẫu để upload** (các request ở nhóm 6, 1 request ở nhóm 7 và các request upload ở nhóm 16, 17). Chọn một trong hai:
   - Postman → **Settings → General → Working directory** → chọn thư mục `docs/postman` (chứa thư mục `samples/`); hoặc
   - Mở từng request upload, ở dòng `file` bấm **Select file** và chọn lại tệp trong `docs/postman/samples/`.
4. Chuột phải vào collection → **Run collection** → **Run**. Chạy **toàn bộ theo thứ tự** (các request lưu ID/token cho request sau).
5. Kết quả mong đợi: **tất cả xanh, 0 failed**. Mỗi request có tab **Test Results** nói rõ kiểm tra gì.

Chạy bằng dòng lệnh (không cần mở Postman), từ thư mục `docs/postman`:
```bash
npx newman run ielts-api.postman_collection.json -e ielts-local.postman_environment.json \
  --env-var adminPassword="Mat-khau-admin-cua-ban-2026" --working-dir .
```
Kết quả mong đợi cuối báo cáo: `requests 280`, `assertions 411`, cột failed toàn `0`.

Cấu trúc collection (đi theo một câu chuyện hoàn chỉnh):

| Nhóm | Nội dung |
|---|---|
| 0 | Health check |
| 1 | Đăng nhập Admin, `/auth/me`, refresh token, đăng nhập sai |
| 2 | Admin tạo giáo viên, 2 học viên, 1 quản lý; đăng ký công khai; thử gán `roleCode=admin` |
| 3 | Khóa học, 2 lớp, phân công giáo viên, ghi danh, lớp đầy, trùng ghi danh |
| 4 | Giáo viên soạn bài (published + nháp), thêm link, link độc hại |
| 5 | Học viên xem bài, cập nhật tiến độ, xem phần trăm; giáo viên xem tiến độ lớp |
| 6 | Upload PDF, tệp giả mạo đuôi, gắn vào bài học, tải tệp, audio + URL có chữ ký + tua (Range) |
| 7 | **14 phép thử phân quyền, tất cả phải bị chặn** |
| 8 | Admin khóa/mở khóa tài khoản |
| 9 | **Ngân hàng câu hỏi**: kỹ năng/chủ đề, nhóm câu hỏi, 5 dạng câu hỏi, validate, quyền sở hữu giữa 2 giáo viên, học viên bị chặn, lưu trữ |
| 10 | **Đề thi**: dựng đề, chọn câu thủ công + tự động (seed), publish, **chứng minh snapshot** (sửa câu gốc, đề không đổi), khóa cấu trúc, học viên chỉ thấy thông tin, nhân bản, lưu trữ |

Mỗi lần chạy tạo dữ liệu mới với hậu tố ngẫu nhiên (`runId`) nên chạy lại nhiều lần không bị trùng.

### Cách C: Smoke test bằng một lệnh

Server đang chạy ở terminal khác, rồi:
```bash
cd backend
npm run smoke
```
Cần `ADMIN_EMAIL` và `ADMIN_PASSWORD` trong `.env` (đọc từ đó). Kết quả mong đợi: `Kết quả: 139 đạt, 0 lỗi.` (mục 1-8 là M1-M6; **mục 9-15 phủ thêm đổi mật khẩu, làm bài, chấm Writing, thống kê, thảo luận, import/export Excel và chọn nhiều đáp án**). Smoke tạo dữ liệu thật trong DB; dùng database riêng khi thử.

### Cách D: curl / PowerShell

**bash:**
```bash
B=http://localhost:4000/api/v1

# Đăng nhập, lấy token
TOKEN=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"Mat-khau-admin-cua-ban-2026"}' \
  | node -p "JSON.parse(require('fs').readFileSync(0)).data.accessToken")

# Gọi API có token
curl -s $B/auth/me -H "Authorization: Bearer $TOKEN"

# Upload tệp (KHÔNG tự đặt Content-Type; curl tự thêm boundary)
curl -s -X POST $B/files -H "Authorization: Bearer $TOKEN" \
  -F purpose=lesson_resource -F "file=@docs/postman/samples/sample.pdf"
```

**Windows PowerShell** (lưu ý dùng `Invoke-RestMethod`; lệnh `curl` trong PowerShell cũ là bí danh của một lệnh khác, nên dùng `curl.exe` nếu muốn curl thật):
```powershell
$B = "http://localhost:4000/api/v1"
$login = Invoke-RestMethod -Method Post -Uri "$B/auth/login" -ContentType "application/json" `
  -Body '{"email":"admin@example.com","password":"Mat-khau-admin-cua-ban-2026"}'
$H = @{ Authorization = "Bearer $($login.data.accessToken)" }
Invoke-RestMethod -Uri "$B/auth/me" -Headers $H
```

---

## 4. Quy ước cần biết trước khi test

**Thành công:** `{ "data": ... }`, danh sách thêm `"pagination": { page, pageSize, totalItems, totalPages }` (mặc định `pageSize=20`, tối đa 100).

**Lỗi:** luôn có dạng
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please check the submitted fields.",
             "details": [ { "in": "body", "field": "email", "message": "Invalid email address" } ] },
  "requestId": "3f1c9a52-..." }
```
`requestId` cũng có trong header `X-Request-Id`; dùng nó để tìm dòng log tương ứng khi báo lỗi.

| HTTP | `error.code` | Ý nghĩa |
|---|---|---|
| 400 | `VALIDATION_ERROR` | JSON gửi lên sai cú pháp |
| 401 | `UNAUTHENTICATED` | Thiếu token / token sai hoặc hết hạn / sai email-mật khẩu |
| 403 | `FORBIDDEN` | Đã đăng nhập nhưng không có quyền với tài nguyên này |
| 403 | `ACCOUNT_LOCKED` | Tài khoản bị khóa |
| 404 | `NOT_FOUND` | Không tồn tại (hoặc học viên truy cập bài nháp) |
| 409 | `CONFLICT`, `ALREADY_ENROLLED`, `CLASS_FULL`, `CLASS_CAPACITY_TOO_LOW`, `FILE_IN_USE` | Xung đột trạng thái |
| 413 | `FILE_TOO_LARGE` | Tệp vượt `MAX_UPLOAD_SIZE_MB` (mặc định 50) |
| 415 | `FILE_TYPE_NOT_ALLOWED` | Sai loại tệp hoặc nội dung không khớp đuôi |
| 422 | `VALIDATION_ERROR` | Dữ liệu sai (xem `details`) |
| 429 | `RATE_LIMITED` | Quá nhiều request |

**Hai loại token:**
- **Access token** (15 phút): gửi ở header `Authorization: Bearer <token>`.
- **Refresh token**: nằm trong cookie HttpOnly tên `refresh_token` (chỉ gửi tới `/api/v1/auth/*`). Postman và trình duyệt tự giữ cookie; khi access token hết hạn thì gọi `POST /auth/refresh` (không cần body) để lấy token mới.

**ID trong JSON phải là SỐ**, không phải chuỗi: `"courseId": 5` đúng, `"courseId": "5"` sẽ bị 422.
(Trong Postman, viết `"courseId": {{courseId}}` không có dấu nháy.)

---

## 5. JSON mẫu theo từng bước (kịch bản thủ công đầy đủ)

Làm theo thứ tự. Mỗi bước ghi rõ **dùng token của ai**, **gửi gì**, **kết quả mong đợi**. Thay `1`, `2`... bằng ID thật nhận được ở các bước trước.

### Bước 1: Admin đăng nhập
`POST /auth/login` (không cần token)
```json
{ "email": "admin@example.com", "password": "Mat-khau-admin-cua-ban-2026" }
```
**Mong đợi 200:** `data.accessToken`, `data.tokenType = "Bearer"`, `data.expiresIn = 900`, `data.user.role = "admin"`. Không có refresh token trong body (nó nằm trong cookie).

### Bước 2: Admin tạo giáo viên và 2 học viên
`POST /users` (token Admin), gọi 3 lần:
```json
{ "email": "gv.lan@demo.test", "password": "Demo-Pass-12345", "fullName": "Nguyễn Thị Lan", "roleCode": "teacher" }
```
```json
{ "email": "hv.minh@demo.test", "password": "Demo-Pass-12345", "fullName": "Trần Văn Minh", "roleCode": "student" }
```
```json
{ "email": "hv.hoa@demo.test", "password": "Demo-Pass-12345", "fullName": "Lê Thị Hoa", "roleCode": "student" }
```
**Mong đợi 201** mỗi lần; ghi lại `data.id` của từng người (giả sử giáo viên = 2, Minh = 3, Hoa = 4).
`roleCode` nhận: `admin`, `manager`, `teacher`, `student`.

### Bước 3: Admin tạo khóa học và 2 lớp
`POST /courses` (token Admin)
```json
{ "code": "ielts-foundation", "title": "IELTS Foundation", "description": "Khóa nền tảng cho người mới bắt đầu",
  "levelLabel": "Band 4.5 - 5.5", "status": "published" }
```
**Mong đợi 201**, `data.code = "IELTS-FOUNDATION"` (server tự đổi IN HOA). Ghi lại `data.id` (giả sử 1).

`POST /classes` (token Admin), gọi 2 lần:
```json
{ "courseId": 1, "code": "if-2026-a", "name": "Lớp A", "scheduleText": "Thứ 2-4-6, 19:00-21:00",
  "startDate": "2026-11-01", "endDate": "2027-02-28", "capacity": 1, "status": "active" }
```
```json
{ "courseId": 1, "code": "if-2026-b", "name": "Lớp B", "status": "active" }
```
**Mong đợi 201**; giả sử Lớp A = 1, Lớp B = 2. Lớp A cố ý chỉ có **1 chỗ** để thử "lớp đầy".

### Bước 4: Phân công giáo viên và ghi danh học viên (token Admin)
`POST /classes/1/teachers`
```json
{ "teacherId": 2 }
```
**Mong đợi 201**, `data.teachers` có giáo viên.

`POST /classes/1/enrollments`
```json
{ "studentId": 3 }
```
**Mong đợi 201** (Minh vào Lớp A).

Gửi lại đúng request đó → **409 `ALREADY_ENROLLED`**.
`POST /classes/1/enrollments` với `{ "studentId": 4 }` (Hoa) → **409 `CLASS_FULL`** vì lớp chỉ có 1 chỗ.

### Bước 5: Giáo viên soạn bài (đăng nhập bằng tài khoản giáo viên)
`POST /auth/login` với `{ "email": "gv.lan@demo.test", "password": "Demo-Pass-12345" }` → lấy token giáo viên.

`POST /courses/1/lessons` (token giáo viên)
```json
{ "title": "Bài 1: Làm quen với Listening", "description": "Giới thiệu dạng bài",
  "content": "Nội dung bài học (văn bản thuần).", "estimatedMinutes": 30, "status": "published" }
```
**Mong đợi 201** (giả sử bài = 1). Tạo thêm một bài nháp: `{ "title": "Bài nháp" }` (mặc định `status: "draft"`), giả sử = 2.

`POST /lessons/1/resources` (token giáo viên), thêm link:
```json
{ "type": "video", "title": "Video bài giảng", "externalUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }
```
**Mong đợi 201.** Thử link độc hại `{ "type": "link", "title": "x", "externalUrl": "javascript:alert(1)" }` → **422**.

### Bước 6: Giáo viên tải tệp và gắn vào bài học
**Tải lên:** `POST /files` (token giáo viên), dạng **form-data** (không phải JSON):

| key | loại | giá trị |
|---|---|---|
| `purpose` | text | `lesson_resource` |
| `file` | file | `docs/postman/samples/sample.pdf` |

**Mong đợi 201:** `data.id`, `data.mimeType = "application/pdf"`, `data.accessLevel = "private"`. Response **không** có đường dẫn lưu trữ.

**Gắn vào bài:** `POST /lessons/1/resources` (token giáo viên)
```json
{ "type": "document", "title": "Giáo trình PDF", "fileId": 1 }
```
**Mong đợi 201:** `data.fileId = 1`, `data.externalUrl = null`, có `data.file`. Từ giờ tệp tự chuyển `accessLevel = "class"`.

### Bước 7: Học viên học bài (đăng nhập bằng Minh)
- `GET /courses/1/lessons` → chỉ thấy **bài đã publish** (không thấy bài nháp), và không kèm `content`.
- `GET /lessons/1` → có `content` và `resources`.
- `GET /lessons/2` (bài nháp) → **404**.
- `PUT /lessons/1/progress`
  ```json
  { "status": "in_progress", "lastPositionSeconds": 42 }
  ```
  rồi
  ```json
  { "status": "completed" }
  ```
  → `data.status = "completed"`, có `completedAt` do server đặt. Gửi lại `in_progress` thì **vẫn là `completed`** (không bị hạ xuống).
- `GET /me/progress` → `totalLessons: 1`, `completedLessons: 1`, `percent: 100`.
- `GET /me/classes/1/progress` → chi tiết từng bài.
- `GET /files/1/download` → tải được tệp PDF (header `Content-Disposition: attachment`).

Giáo viên xem tiến độ cả lớp: `GET /classes/1/progress` (token giáo viên) → `studentCount: 1`, `averagePercent: 100`.

### Bước 8: Phát audio Listening bằng URL có chữ ký
Thẻ `<audio>` của trình duyệt không gửi được header `Authorization`, nên dùng URL có chữ ký:

1. Giáo viên upload `docs/postman/samples/sample.mp3` với `purpose = listening_audio` → ghi lại `data.id` (giả sử 2).
2. `POST /files/2/access-url` (token giáo viên, không body) → nhận
   ```json
   { "data": { "url": "/api/v1/files/2/content?token=eyJ...", "expiresInSeconds": 300, "expiresAt": "..." } }
   ```
3. Mở `http://localhost:4000` + `url` trực tiếp trên trình duyệt (không cần đăng nhập) → phát được audio. Thêm header `Range: bytes=0-9` → **206** (tua được).
4. Sửa một ký tự trong `token` → **401**. Đợi quá 5 phút → **401** (xin URL mới).

### Bước 9: Admin khóa tài khoản
`PATCH /users/4/status` (token Admin)
```json
{ "status": "locked" }
```
Học viên đó đăng nhập → **403 `ACCOUNT_LOCKED`**. Mở khóa bằng `{ "status": "active" }`. `status` nhận: `active`, `locked`, `archived`.

### Bước 10: Ngân hàng câu hỏi (giáo viên soạn câu hỏi; học viên bị chặn)

> **Quy tắc quyền:** Admin toàn quyền. Manager chỉ xem (kể cả đáp án). Giáo viên tạo mới, thấy mục **đã publish của mọi người** và mọi mục của **chính mình**,
> và chỉ sửa được mục do mình tạo. **Học viên không vào được** (dữ liệu chứa đáp án). Không có API xóa cứng: dùng `"status": "archived"`.
> ID dưới đây giả định DB mới (9 chủ đề seed nên chủ đề mới là `10`, nhóm đầu là `1`). ID thật của bạn có thể khác, hãy dùng ID nhận được.

Dùng **token giáo viên** (đăng nhập `gv.lan@demo.test`).

**10.1. Tạo chủ đề** `POST /topics`
```json
{ "name": "Wetlands", "description": "Chủ đề đất ngập nước" }
```
**Mong đợi 201:** `data.id = 10`, `data.slug = "wetlands"` (slug tự sinh, bỏ dấu tiếng Việt). Tạo lại cùng tên → **409**.

**10.2. Tạo nhóm câu hỏi (đoạn đọc)** `POST /question-groups`
```json
{ "skillCode": "reading", "title": "Passage: Reintroducing Wetlands",
  "passageText": "Paragraph A: The city council announced a plan to restore the wetland...",
  "instructions": "Choose the correct answer.", "topicId": 10, "status": "published" }
```
**Mong đợi 201:** `data.id = 1`, `data.questionCount = 0`. `status` mặc định là `draft` nếu không gửi.

**10.3. Tạo câu trắc nghiệm trong nhóm** `POST /questions`
```json
{ "skillCode": "reading", "type": "multiple_choice", "difficulty": "medium", "topicId": 10, "groupId": 1, "status": "published",
  "content": { "prompt": "What is the main idea of the passage?", "responseType": "single_choice",
    "options": [ { "value": "A", "text": "Wetlands are being restored" }, { "value": "B", "text": "Cities are growing" }, { "value": "C", "text": "Rain is increasing" } ] },
  "answerKey": { "answer": "A", "acceptedAnswers": ["A"], "gradingMethod": "normalized_exact" },
  "explanation": "Paragraph A states the restoration goal.", "points": 1 }
```
**Mong đợi 201:** `data.id = 1`, `data.groupPosition = 1` (tự đánh số), `data.answerKey.answer = "A"`.
`content` là phần **học viên sẽ thấy** (không có đáp án); `answerKey` chỉ staff thấy.

**10.4. Tạo câu Đúng/Sai/Không có thông tin** (mặc định `draft`)
```json
{ "skillCode": "reading", "type": "true_false_not_given", "difficulty": "easy", "groupId": 1,
  "content": { "prompt": "The wetland site was previously used for housing.", "responseType": "single_choice",
    "options": [ { "value": "TRUE", "text": "TRUE" }, { "value": "FALSE", "text": "FALSE" }, { "value": "NOT GIVEN", "text": "NOT GIVEN" } ] },
  "answerKey": { "answer": "FALSE", "acceptedAnswers": ["FALSE"], "gradingMethod": "normalized_exact" } }
```
**Mong đợi 201:** `data.status = "draft"`, `data.groupPosition = 2`. Bộ lựa chọn phải đúng `TRUE/FALSE/NOT GIVEN` (hoặc `YES/NO/NOT GIVEN`).

**10.5. Tạo câu điền từ (Listening, không thuộc nhóm nào)**
```json
{ "skillCode": "listening", "type": "fill_blank", "difficulty": "hard",
  "content": { "prompt": "The library closes at ______ p.m.", "responseType": "text", "maxWords": 1, "placeholder": "One word" },
  "answerKey": { "answer": "nine", "acceptedAnswers": ["nine", "9"], "maxWords": 1, "gradingMethod": "normalized_exact" } }
```
**Mong đợi 201.** `maxWords` là giới hạn hiển thị cho học viên; mọi đáp án chấp nhận không được vượt giới hạn này.

**10.6. Thử dữ liệu SAI (phải bị từ chối 422, `details` chỉ rõ chỗ sai)**

Đáp án `Z` không nằm trong lựa chọn → **422**, `details[].field = "answerKey.answer"`:
```json
{ "skillCode": "reading", "type": "multiple_choice",
  "content": { "prompt": "x?", "responseType": "single_choice", "options": [ { "value": "A", "text": "a" }, { "value": "B", "text": "b" } ] },
  "answerKey": { "answer": "Z", "acceptedAnswers": ["Z"], "gradingMethod": "normalized_exact" } }
```
Dạng chưa hỗ trợ → **422** "not supported yet":
```json
{ "skillCode": "reading", "type": "essay", "content": { "prompt": "Write 250 words" }, "answerKey": {} }
```
Điền từ có đáp án chấp nhận 2 từ trong khi `maxWords: 1` → **422**:
```json
{ "skillCode": "listening", "type": "fill_blank",
  "content": { "prompt": "Closes at ______", "responseType": "text", "maxWords": 1 },
  "answerKey": { "answer": "nine", "acceptedAnswers": ["nine", "nine pm"], "maxWords": 1, "gradingMethod": "normalized_exact" } }
```

**10.7. Xem, tìm kiếm, lọc**
- `GET /question-groups/1` → chi tiết nhóm kèm các câu **theo thứ tự**, mặt nhìn staff (có đáp án).
- `GET /questions?q=main%20idea` → tìm theo đề bài, **không phân biệt hoa/thường**.
- `GET /questions?skillCode=reading&type=true_false_not_given&difficulty=easy&status=draft&mine=true` → lọc kết hợp.
- `GET /questions?groupId=1&pageSize=5&page=1` → phân trang.

**10.8. Sửa câu hỏi** `PATCH /questions/1`
```json
{ "points": 2, "explanation": "Cập nhật giải thích" }
```
**Mong đợi 200.** Không đổi được `type` và `skillCode` (gửi lên → **422**). Gửi `content` hoặc `answerKey`: server kiểm tra lại **bản gộp**. Ví dụ đổi lựa chọn bỏ mất `A` trong khi đáp án vẫn là `A` → **422**:
```json
{ "content": { "prompt": "Edited?", "responseType": "single_choice", "options": [ { "value": "B", "text": "x" }, { "value": "C", "text": "y" } ] } }
```

**10.9. Lưu trữ và khôi phục** `PATCH /questions/2`
```json
{ "status": "archived" }
```
Câu biến khỏi danh sách mặc định (xem lại bằng `GET /questions?status=archived`) và **nhả vị trí** trong nhóm. Khôi phục bằng `{ "status": "draft" }`.

**10.10. Phân quyền giữa hai giáo viên** (tạo thêm giáo viên thứ hai ở bước 2, đăng nhập bằng tài khoản đó)
- `GET /questions` → chỉ thấy câu **đã publish** của giáo viên 1 (không thấy câu nháp).
- `GET /questions/<id câu nháp của GV1>` → **403**; `GET /questions/1` (đã publish) → **200**.
- `PATCH /questions/1` → **403** (chỉ người tạo hoặc Admin được sửa, kể cả câu đã publish).
- `POST /questions` với `"groupId": 1` → **403** (nhóm của người khác).
- Học viên gọi bất kỳ endpoint nào ở bước này → **403**.

**10.11. Audio cho nhóm Listening**
1. Upload audio: `POST /files` form-data `purpose=listening_audio`, `file=samples/sample.mp3` → ghi lại `data.id`.
2. `POST /question-groups`:
   ```json
   { "skillCode": "listening", "title": "Bài nghe 1", "audioFileId": 2, "status": "published" }
   ```
   **Mong đợi 201.** Tệp tự chuyển `accessLevel = "class"`. Nhóm đang dùng audio thì `DELETE /files/2` → **409 `FILE_IN_USE`**.
3. Gắn audio cho nhóm **reading**, hoặc dùng tệp PDF, hoặc tệp của giáo viên khác → **422 / 422 / 403**.

**10.12. Nạp thử 20 câu demo qua API:** lấy một bộ trong `backend/demo-data/question_bank_demo.json`, tạo nhóm rồi `POST /questions` cho từng câu
(chuyển `snake_case` sang `camelCase`: `response_type` → `responseType`, `max_words` → `maxWords`, `accepted_answers` → `acceptedAnswers`, `grading_method` → `gradingMethod`;
`prompt` nằm trong `content`; bỏ `question_order`). Mọi câu đều phải trả 201. (Cách nhanh hơn: `npm run seed:demo-questions`.)

### Bước 11: Đề thi (giáo viên dựng đề; học viên chỉ xem thông tin)

> **Quy tắc quyền:** Admin toàn quyền (kể cả đề luyện tập công khai). **Giáo viên chỉ tạo/sửa đề cho lớp mình được phân công dạy.** Manager chỉ xem (kể cả đáp án).
> **Học viên chỉ thấy THÔNG TIN đề đã publish của lớp mình đang học** (tên, thời gian, số lượt, các section và số câu): không có câu hỏi, đoạn đọc, đáp án.
> Đề có vòng đời: **nháp** (sửa tự do) → **publish** (tạo SNAPSHOT, cấu trúc bị khóa) → **lưu trữ**. Muốn chỉnh cấu trúc đề đã publish: **nhân bản** thành đề nháp mới.
> ID dưới đây giả định bạn vừa làm xong bước 1-10 trên DB mới (lớp A có id `1`, câu hỏi bước 10 là `1..3`, nên câu mới là `4..6`, đề đầu tiên là `1`, section là `1, 2`).
> ID thật của bạn có thể khác: hãy dùng ID nhận được trong response.

Dùng **token giáo viên** (`gv.lan@demo.test`, người đang dạy lớp A).

**11.1. Tạo 3 câu hỏi đã publish để dựng đề** (`POST /questions`)
```json
{ "skillCode": "reading", "type": "multiple_choice", "difficulty": "medium", "status": "published", "points": 2,
  "content": { "prompt": "Reading question one?", "responseType": "single_choice", "options": [ { "value": "A", "text": "Option A" }, { "value": "B", "text": "Option B" } ] },
  "answerKey": { "answer": "B", "acceptedAnswers": ["B"], "gradingMethod": "normalized_exact" }, "explanation": "Vì B." }
```
```json
{ "skillCode": "reading", "type": "multiple_choice", "difficulty": "medium", "status": "published",
  "content": { "prompt": "Reading question two?", "responseType": "single_choice", "options": [ { "value": "A", "text": "Option A" }, { "value": "B", "text": "Option B" } ] },
  "answerKey": { "answer": "A", "acceptedAnswers": ["A"], "gradingMethod": "normalized_exact" } }
```
```json
{ "skillCode": "listening", "type": "fill_blank", "difficulty": "easy", "status": "published",
  "content": { "prompt": "The library closes at ______ p.m.", "responseType": "text", "maxWords": 1 },
  "answerKey": { "answer": "nine", "acceptedAnswers": ["nine", "9"], "maxWords": 1, "gradingMethod": "normalized_exact" } }
```
**Mong đợi 201** mỗi lần; ID là `4`, `5`, `6`. Chỉ câu **đã publish** mới publish được đề.

**11.2. Tạo đề (nháp)** `POST /assessments`
```json
{ "classId": 1, "title": "Mock test 1", "type": "mock_test", "instructions": "Làm bài trong 60 phút.",
  "timeLimitMinutes": 60, "closesAt": "2099-12-31T23:59:59+07:00", "maxAttempts": 2, "releasePolicy": "after_grading" }
```
**Mong đợi 201:** `data.id = 1`, `data.status = "draft"`, `data.className = "Lớp A"`, `data.closesAt = "2099-12-31T16:59:59.000Z"` (server lưu UTC).
`type`: `practice | assignment | mock_test`. `releasePolicy`: `after_submit | after_grading | after_close | manual` (khi nào học viên được xem kết quả/đáp án; sẽ dùng ở bước làm bài).
Gửi `classId` của lớp bạn **không dạy** → **403**. Đề luyện tập công khai (không thuộc lớp): `{ "isPublicPractice": true, "title": "...", "type": "practice" }`, **chỉ Admin**.

**11.3. Thêm section (kỹ năng)** `POST /assessments/1/sections`
```json
{ "skillCode": "reading", "title": "Reading", "timeLimitMinutes": 40 }
```
```json
{ "skillCode": "listening", "title": "Listening", "timeLimitMinutes": 20 }
```
**Mong đợi 201** (section `1` Reading, `2` Listening). Response là cả đề, xem `data.sections[].id`.

**11.4. Chọn câu thủ công** `POST /assessments/1/sections/1/questions`
```json
{ "questionIds": [4, 5] }
```
**Mong đợi 201:** `data.questionCount = 2`, `data.totalPoints = 3` (câu 4 là 2 điểm, câu 5 là 1 điểm).
Bị từ chối: câu **khác kỹ năng** với section → 422; câu **đã có trong đề** → **409 `QUESTION_ALREADY_ADDED`**; câu nháp/lưu trữ/không có quyền thấy → 422.

**11.5. Tạo đề tự động theo tiêu chí** `POST /assessments/1/generate`
```json
{ "sectionId": 2, "count": 1, "type": "fill_blank", "seed": 7 }
```
**Mong đợi 201:** `data.generated.count = 1`, `data.generated.seed = 7`, `data.assessment.questionCount = 3`.
Server chọn ngẫu nhiên trong các câu **đã publish** đúng kỹ năng của section, **bỏ câu đã có trong đề**. **Cùng `seed` thì cùng kết quả** (tái lập được); không gửi `seed` thì server sinh và trả về. Tiêu chí được ghi vào `data.assessment.selectionCriteria`.
Lọc được theo `topicId`, `difficulty`, `type`, `groupId`. `"by": "group"` chọn **trọn nhóm** (đoạn đọc/bài nghe) để câu không bị tách khỏi đoạn (khi đó chỉ nhận `topicId`).
Yêu cầu nhiều hơn số câu có → **422** nêu rõ "Only N matching published question(s) are available".

**11.6. Xem đề nháp:** `GET /assessments/1` (token giáo viên) → có `sections[].questions[]` kèm **đáp án** và `questionStatus`. Học viên gọi cùng URL → **404** (đề nháp không tồn tại với học viên).

**11.7. Publish và SNAPSHOT** `POST /assessments/1/publish` (không body)

**Mong đợi 200:** `data.status = "published"`, có `data.publishedAt`. Lúc này server **sao chép đóng băng** nội dung, đáp án, điểm và đoạn đọc/audio của nhóm vào đề.
Publish bị từ chối (422, `details` liệt kê từng vấn đề): chưa có section, section trống, còn câu **nháp/lưu trữ**, `closesAt` đã qua. Publish lần 2 → **409 `ASSESSMENT_NOT_DRAFT`**. Học viên/Manager/giáo viên lớp khác → **403**.

**11.8. Chứng minh snapshot: SỬA câu hỏi gốc sau khi publish**

`PATCH /questions/4`
```json
{ "content": { "prompt": "Reading question one ĐÃ SỬA?", "responseType": "single_choice", "options": [ { "value": "A", "text": "Option A" }, { "value": "B", "text": "Option B" } ] }, "points": 9 }
```
`PATCH /questions/5`
```json
{ "status": "archived" }
```
Rồi `GET /assessments/1`: đề bài câu 4 **vẫn là "Reading question one?"**, điểm vẫn là **2** (không phải 9), tổng điểm vẫn **4**, và câu 5 (đã lưu trữ) **vẫn nằm trong đề**. Câu hỏi gốc đã đổi, nhưng đề đã giao thì không.

**11.9. Sau publish: cấu trúc bị khóa**
- Thêm/xóa/sửa section, thêm/bỏ câu, tạo tự động → **409 `ASSESSMENT_NOT_DRAFT`**.
- `PATCH /assessments/1` với `{ "timeLimitMinutes": 90 }` (hoặc `type`, `randomizeQuestions`, `shuffleOptions`) → **409 `ASSESSMENT_PUBLISHED`**.
- Giảm `maxAttempts` → **409**. Được phép sửa:
```json
{ "title": "Mock test 1 (v2)", "maxAttempts": 3, "closesAt": "2099-12-31T23:59:59+07:00", "releasePolicy": "manual", "resultsReleased": false }
```

**11.10. Học viên xem thông tin đề** (token Minh, đã ghi danh lớp A)
- `GET /assessments` → thấy đề vừa publish (không thấy đề nháp), **không có** câu hỏi/đáp án.
- `GET /assessments/1` → `title`, `timeLimitMinutes`, `maxAttempts`, `availability` (`not_open_yet | open | closed`, **do server tính**), `sections[]` chỉ có `skill`, `title`, `questionCount`, và `questionCount`, `totalPoints`. **Không có** `questions`, `answerKey`, `passageText`, `explanation`.
- Học viên **chưa ghi danh** lớp A (ví dụ Hoa) → **403**. Học viên tạo/sửa/publish đề → **403**.
- Manager `GET /assessments/1` → có đáp án (chỉ đọc); Manager tạo đề → **403**.

**11.11. Nhân bản và lưu trữ**
- `POST /assessments/1/duplicate` → **201**, đề **nháp** mới `"Mock test 1 (v2) (copy)"` có cùng section/câu, bỏ `opensAt`/`closesAt`. Giáo viên lớp khác → **403**.
- `PATCH /assessments/1`:
```json
{ "status": "archived" }
```
→ **200**; học viên không còn thấy đề (404); sửa tiếp → **409 `ASSESSMENT_ARCHIVED`**.

### Bước 12: Học viên làm bài (M7)

Dùng đề đã publish ở Bước 11 (giả sử `id = 1`, có `timeLimitMinutes: 60`) và học viên **Minh** (đã ghi danh lớp A). Muốn thử trộn, tạo đề với `"randomizeQuestions": true, "shuffleOptions": true` (không đổi được sau publish). Việc FE cần làm: `docs/FE_HANDOFF_ATTEMPT.md`.

**12.1. Bắt đầu** `POST /assessments/1/attempts` (token Minh, không body)

**Mong đợi 201:** `data.status = "in_progress"`, `attemptNo = 1`, `startedAt`, `deadlineAt` (= `startedAt` + 60 phút), `remainingSeconds ≈ 3600`, `sections[].questions[]` (mỗi câu có `id`, `number`, `content`, `answer: null`) và `sections[].groups[]` (đoạn đọc). **Không có** `answerKey`, `acceptedAnswers`, `explanation`.
Gọi lại lần nữa → **200**, cùng `id`, cùng `startedAt` (idempotent), `remainingSeconds` giảm theo giờ server. Admin/Manager/giáo viên gọi → **403**; Hoa (chưa ghi danh) → **403**.

**12.2. Autosave** `PUT /attempts/1/answers/{id câu trong đề}` (lấy `id` từ `sections[].questions[].id`)
```json
{ "answer": "B" }
```
**Mong đợi 200:** `data.answer = "B"`, `savedAt`, `remainingSeconds`. Gửi lại y hệt → vẫn 200. `{ "answer": null }` → bỏ chọn. `{ "answer": "Z" }` (không thuộc lựa chọn) → **422**. Câu hỏi `fill_blank`: `{ "answer": "  Kuala Lumpur  " }` → lưu `"Kuala Lumpur"`.

**12.3. Tiếp tục làm bài** `GET /attempts/1` → câu trả lời đã lưu nằm trong `questions[].answer`. Token học viên khác (hoặc Admin) → **404** / **403**.

**12.4. Nộp bài** `POST /attempts/1/submit` (không body)

**Mong đợi 200:** `data.status = "submitted"`, `submittedAt`, `timeSpentSeconds`, `remainingSeconds = 0`. **Chưa có điểm** (M8). Nộp lần hai → 200, đúng kết quả cũ. Autosave sau khi nộp → **409 `ATTEMPT_CLOSED`**. Bắt đầu lại khi đã hết `maxAttempts` → **409 `ATTEMPT_LIMIT_REACHED`**.

**12.5. Thử hết giờ nhanh:** tạo và publish một đề `"timeLimitMinutes": 1`, học viên bắt đầu rồi đợi ~70 giây (60 giây + 5 giây ân hạn) và `GET /attempts/{id}` → `status = "auto_submitted"`, `submittedAt` = `deadlineAt`. Không gọi gì cả thì lượt vẫn ở `in_progress` trong DB cho tới khi có request chạm tới hoặc chạy `npm run attempts:finalize`.

### Bước 13: Xem kết quả và lịch sử (M8)

Dùng lượt đã nộp ở Bước 12. Kết quả hiện hay ẩn tùy `releasePolicy` của đề (đặt khi tạo đề: `after_submit` | `after_grading` | `after_close` | `manual`). Việc FE cần làm: `docs/FE_HANDOFF_ATTEMPT.md` mục 8.

**13.1. Xem kết quả** `GET /attempts/1/result` (token Minh)

- Đề `after_submit` hoặc `after_grading` → **200**, `data.released = true`, có `score { rawScore, maxScore, percentage, correctCount, answeredCount, totalQuestions }` và `sections[].questions[]` với `answer`, `isCorrect`, `score`, `correctAnswer`, `explanation` (câu điền có thêm `acceptedAnswers`). **Không có band.**
- Đề `manual` (chưa công bố) → **200**, `data.released = false`, `releaseReason = "waiting_for_teacher"`, **chỉ có trạng thái**: không có điểm, đáp án hay giải thích.
- Đề `after_close` → chưa công bố tới đúng `closesAt` (`releasesAt` cho biết giờ mở); đề không có `closesAt` thì không bao giờ tự công bố.

**13.2. Công bố/thu hồi sớm** `PATCH /assessments/1` (token giáo viên hoặc Admin)
```json
{ "resultsReleased": true }
```
Gọi lại 13.1 → `released = true` (`releaseReason = "released_by_teacher"`). Đặt `false` thì ẩn lại. Áp dụng cho mọi chính sách.

**13.3. Lịch sử** `GET /me/attempts?page=1&pageSize=20` (có thể thêm `&assessmentId=1`)

**Mong đợi 200:** `data[]` mới nhất trước, mỗi dòng có `status`, `released`, `releaseReason`, và `score` (`null` nếu chưa công bố). Học viên khác chỉ thấy lượt của họ. Giáo viên/Admin gọi → **403**.

**13.4. Thử chấm đúng sai:** tạo đề có câu trắc nghiệm đáp án `B` (1 điểm) và câu điền đáp án chấp nhận `["Kuala Lumpur","KL"]` (2 điểm). Chọn `B`, điền `"  kl "` → `rawScore = 3`, 2 câu đúng. Chọn `A`, bỏ trống câu điền → `rawScore = 0`. Sau khi nộp, **sửa câu hỏi gốc** (đổi đáp án) rồi gọi lại 13.1 → kết quả **không đổi** (đọc từ snapshot).

### Bước 14: Hai dạng câu hỏi mới `matching` và `short_answer` (M9a)

**Ý đồ:** hai dạng này tự chấm và dùng lại đúng các API ở Bước 10-13 (không có endpoint mới), nên cách thử là tạo câu → đưa vào đề → làm bài → xem kết quả như bình thường. Việc FE cần làm: `docs/FE_HANDOFF_ATTEMPT.md` mục 9.

**14.1. Tạo câu `matching`** `POST /questions` (token giáo viên). Mỗi mục cần ghép là **một câu**, danh sách tiêu đề nằm trong `options`:
```json
{ "skillCode": "reading", "type": "matching", "difficulty": "medium", "status": "published",
  "content": { "prompt": "Which heading fits paragraph B?", "responseType": "single_choice",
               "options": [ { "value": "i", "text": "The origins of the river" }, { "value": "ii", "text": "A surprising discovery" }, { "value": "iii", "text": "Early trade routes" }, { "value": "iv", "text": "Modern conservation" } ] },
  "answerKey": { "answer": "iii", "acceptedAnswers": ["iii"], "gradingMethod": "normalized_exact" },
  "explanation": "Paragraph B describes trade along the river." }
```
**Mong đợi 201.** Tạo thêm các mục khác (Paragraph A, C...) với **cùng danh sách `options`** và đáp án tương ứng; hai mục có thể cùng đáp án (dùng lại một tiêu đề). Đưa các câu vào **cùng một nhóm câu hỏi** (đoạn đọc) bằng `groupId`.

**14.2. Tạo câu `short_answer`:** giống `fill_blank` nhưng câu hỏi đứng riêng (không có `______`):
```json
{ "skillCode": "reading", "type": "short_answer", "difficulty": "easy", "status": "published",
  "content": { "prompt": "What is the oldest bridge in the city called?", "responseType": "text", "maxWords": 2, "placeholder": "No more than TWO words" },
  "answerKey": { "answer": "Smith Bridge", "acceptedAnswers": ["Smith Bridge", "Smith"], "maxWords": 2, "gradingMethod": "normalized_exact" } }
```

**14.3. Thử lỗi (mong đợi 422, chỉ rõ chỗ sai):** `matching` có `answer` không nằm trong `options`; hai tiêu đề trùng `value` (kể cả khác hoa/thường); hơn 20 lựa chọn; `matching` cho kỹ năng `writing`; `short_answer` có đáp án chấp nhận vượt `maxWords`; `essay`/`file_submission` vẫn "not supported yet".

**14.4. Làm bài:** thêm các câu trên vào một đề `reading`, publish, học viên bắt đầu làm (Bước 12). Autosave `matching` bằng `{ "answer": "iii" }` (**giá trị** tiêu đề, không phải nhãn); `"III"`, `"vii"` hay `"Early trade routes"` đều 422. Bật `randomizeQuestions` + `shuffleOptions` khi tạo đề: các mục `matching` của một nhóm vẫn đứng liền nhau và **danh sách tiêu đề luôn đúng thứ tự i, ii, iii...**, còn trắc nghiệm thường thì lựa chọn bị trộn.

**14.5. Kết quả:** sau khi nộp, `GET /attempts/{id}/result` (Bước 13): mỗi mục `matching` được chấm **độc lập** (hai mục cùng đáp án vẫn chấm riêng); `matching` hiện `correctAnswer` (không có `acceptedAnswers`), `short_answer` hiện thêm `acceptedAnswers`.

### Bước 15: Câu `essay` và chấm tay Writing (M9b)

**Ý đồ:** `essay` là dạng đầu tiên không có đáp án chuẩn: học viên viết bài, **giáo viên chấm theo 4 tiêu chí IELTS** rồi hệ thống tính điểm. Cách thử: tạo câu → đưa vào đề Writing → học viên viết và nộp → giáo viên chấm → học viên xem kết quả. Việc FE cần làm: `docs/FE_HANDOFF_ATTEMPT.md` mục 10 (học viên) và mục 11 (giáo viên).

**15.1. Tạo câu essay** `POST /questions` (token giáo viên). Kỹ năng **phải là `writing`**, **không gửi `answerKey` và không gửi `rubric`** (server tự gắn rubric 4 tiêu chí IELTS):
```json
{ "skillCode": "writing", "type": "essay", "difficulty": "medium", "status": "published",
  "content": { "prompt": "The chart shows internet use by age group. Summarise the information.", "responseType": "long_text", "minWords": 150, "placeholder": "Write at least 150 words" },
  "explanation": "Gợi ý cho giáo viên khi chấm." }
```
**Mong đợi 201:** `points = 9` (mặc định), `answerKey = null`, `rubric.criteria` có 4 tiêu chí. Muốn Task 2 tính gấp đôi: thêm `"points": 18`. Thử lỗi (422): gửi `answerKey`; thiếu `minWords`; `skillCode: "reading"`.

**15.2. Tạo đề Writing:** `POST /assessments` rồi thêm section `writing` và các câu essay, **publish** (như Bước 11). Muốn thử công bố sau khi chấm xong: đặt `"releasePolicy": "after_grading"`.

**15.3. Học viên viết và nộp** (như Bước 12): câu essay có `content.responseType = "long_text"` và `content.minWords`. Autosave `PUT /attempts/{id}/answers/{id câu}` với `{ "answer": "văn bản dài..." }` → 200 kèm **`wordCount`**. Giữ nguyên xuống dòng; quá 20.000 ký tự → 422. Nộp bài (`POST .../submit`).

**15.4. Kết quả khi chưa chấm** `GET /attempts/{id}/result` (token học viên): với `after_grading` → `released = false`, `releaseReason = "waiting_for_grading"`. Với `after_submit` → trả kết quả **tạm thời**: `score.complete = false`, `score.pendingCount = 1`, `percentage = null`, câu essay `gradingStatus = "pending"`, `score = null`.

**15.5. Hàng đợi chấm** `GET /grading/queue` (token giáo viên của lớp): thấy bài vừa nộp (cũ nhất trước), có `wordCount` nhưng không có toàn văn. **Giáo viên lớp khác** gọi → danh sách rỗng; **học viên** → 403; **Manager** xem được.

**15.6. Xem bài để chấm** `GET /answers/{answerId}` → toàn văn, `wordCount`, `question.rubric.criteria`, `grading.status = "pending"`, `canGrade`.

**15.7. Chấm** `PATCH /answers/{answerId}/grade` (token giáo viên của lớp hoặc Admin):
```json
{ "rubricScores": { "task_response": 7, "coherence_cohesion": 6.5, "lexical_resource": 6.5, "grammatical_range_accuracy": 7 },
  "feedback": "Clear overview. Add more data comparisons." }
```
**Mong đợi 200:** `grading.score = 6.75` (trung bình 4 tiêu chí 6,75 với `points = 9`; với `points = 18` ra 13,5), `grading.status = "graded"`, `gradedBy`, `gradedAt`. Nếu đề có nhiều câu chấm tay, lượt chuyển `graded` khi **chấm xong hết**.
Thử lỗi (422, chỉ rõ tiêu chí sai): thiếu một tiêu chí; tiêu chí lạ; điểm 9.5 hoặc -1; điểm 6.25 (không phải bội của 0,5); điểm là chuỗi. **Manager** gọi PATCH → 403; **giáo viên lớp khác** → 403.

**15.8. Học viên xem kết quả sau khi chấm xong:** `GET /attempts/{id}/result` → `released = true`, `status = "graded"`, `score` với `complete = true` và `percentage`; câu essay có `rubricScores` (kèm nhãn), `feedback`, `gradingStatus = "graded"`, **không có `correctAnswer`**.

**15.9. Chấm lại:** `PATCH` lần nữa với điểm khác → điểm câu và **tổng điểm lượt đổi đúng** (không cộng dồn); nếu kết quả đã công bố thì điểm học viên thấy đổi theo.

**15.10. Thử essay bỏ trống:** học viên nộp mà không viết gì → essay đó **không vào hàng đợi**, 0 điểm ngay và không chặn công bố `after_grading`.

### Bước 16: Speaking `file_submission`: nộp tệp, nghe, chấm, tệp nhận xét (M9c)

**Ý đồ:** câu trả lời Speaking là **tệp ghi âm/video**, giáo viên chấm theo 4 tiêu chí IELTS Speaking. Phần cần thử kỹ nhất là **quyền xem tệp**: giáo viên chỉ nghe được bài của lớp mình, học viên khác không nghe được. **Nâng cấp từ M9b: nhớ dựng lại DB** (`DROP DATABASE` rồi chạy lại `sql/01..03`). Việc FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 12.

**16.1. Tạo câu** `POST /questions` (token giáo viên; kỹ năng **`speaking`**, không gửi `answerKey`/`rubric`):
```json
{ "skillCode": "speaking", "type": "file_submission", "difficulty": "medium", "status": "published",
  "content": { "prompt": "Describe your hometown.", "responseType": "file", "maxDurationSeconds": 120 } }
```
**Mong đợi 201:** `points = 9`, `content.maxFiles = 1`, `content.allowedExtensions = ["mp3","wav","mp4","webm"]` (mặc định được điền sẵn), `answerKey = null`, `rubric` 4 tiêu chí Speaking (`fluency_coherence`, `lexical_resource`, `grammatical_range_accuracy`, `pronunciation`). Thử lỗi (422): `skillCode` writing/reading; `maxFiles: 4`; `allowedExtensions: ["pdf"]`; có `answerKey`.

**16.2. Tạo đề Speaking:** thêm section `speaking`, thêm câu, **publish** (như Bước 11). Muốn thử công bố sau khi chấm: `"releasePolicy": "after_grading"`.

**16.3. Học viên tải tệp rồi gắn vào câu** (Bước 12 để bắt đầu lượt):
1. `POST /files` (multipart: `file` = tệp mp3/wav/mp4/webm, `purpose` = `submission`) → lấy `data.id`.
2. `PUT /attempts/{attemptId}/answers/{assessmentQuestionId}/files/{fileId}` (không body) → **200** `data.files = [{ fileId, name, extension, mimeType, sizeBytes }]`. Gọi lại → vẫn 200 (idempotent).
3. Thử lỗi: gắn tệp thứ hai vào câu `maxFiles = 1` → **409 `FILE_LIMIT_REACHED`**; gắn tệp `.mp4` vào câu chỉ cho `mp3/wav` → **422**; gắn tệp của học viên khác → **404**; gắn cùng một tệp vào hai câu → **409 `FILE_ALREADY_USED`**; autosave văn bản vào câu này (`PUT .../answers/{aqId}` với `{ "answer": "x" }`) → **422**.
4. `DELETE` cùng đường dẫn → gỡ tệp (idempotent). `GET /attempts/{id}` → câu có `files`.
5. Nộp bài (`POST .../submit`). Sau đó gắn/gỡ tệp → **409 `ATTEMPT_CLOSED`**. Thử `DELETE /files/{id}` với tệp đã gắn → **409 `FILE_IN_USE`**.

**16.4. Giáo viên nghe và chấm:** `GET /grading/queue` → dòng có `question.type = "file_submission"` và `fileCount` (không có `wordCount`). `GET /answers/{answerId}` → `answer.files`, `question.rubric`. Nghe tệp: `POST /files/{fileId}/access-url` (token giáo viên **của lớp**) → **200** có `url`. **Chấm** `PATCH /answers/{answerId}/grade`:
```json
{ "rubricScores": { "fluency_coherence": 7, "lexical_resource": 6.5, "grammatical_range_accuracy": 6.5, "pronunciation": 7 }, "feedback": "Good fluency." }
```
**Mong đợi 200:** `grading.score = 6.75` (với `points = 9`). Gửi tiêu chí của Writing (`task_response`...) cho câu Speaking → **422**.

**16.5. Thử quyền xem tệp (quan trọng):** với tệp bài nộp của học viên A, `POST /files/{fileId}/access-url` bằng: học viên A → 200; **giáo viên của lớp** → 200; Admin, Manager → 200; **học viên B (cùng lớp) → 403**; **giáo viên lớp khác → 403**; không token → 401. Gỡ giáo viên khỏi lớp (`DELETE /classes/{id}/teachers/{teacherId}`) → giáo viên đó **hết quyền ngay** (403, hàng đợi rỗng). Tệp tải lên nhưng **chưa gắn** vào bài nộp nào: giáo viên không xem được.

**16.6. Tệp nhận xét:** giáo viên tải tệp `POST /files` với `purpose = feedback` rồi `PUT /answers/{answerId}/feedback-files/{fileId}` → **200** (`grading.feedbackFiles`). Thử: Manager → 403; giáo viên lớp khác → 403; tệp có `purpose` khác → 422; đính kèm tệp thứ 4 → **409 `FEEDBACK_FILE_LIMIT`**; `DELETE` cùng đường dẫn để gỡ. **Học viên** `POST /files/{feedbackFileId}/access-url`: khi kết quả **chưa công bố** → 403; sau khi chấm xong và công bố (hoặc `PATCH /assessments/{id}` với `{"resultsReleased": true}`) → 200; thu hồi công bố → lại 403.

**16.7. Kết quả của học viên:** `GET /attempts/{id}/result` (đã công bố): câu Speaking có `files`, `feedbackFiles`, `gradingStatus = "graded"`, `rubricScores` (4 tiêu chí Speaking kèm nhãn), `feedback`; không có `wordCount`/`correctAnswer`. **Không nộp tệp nào** = bỏ trống: 0 điểm, không vào hàng đợi.

### Bước 17: Thống kê (M10): dashboard học viên, thống kê lớp, tổng quan

**Ý đồ:** xem số liệu **đã tổng hợp sẵn** ở BE. Phần cần thử kỹ là ba quy tắc: (1) mỗi đề lấy **lượt tốt nhất**; (2) lượt **còn câu chờ chấm không vào trung bình**; (3) học viên **chỉ thấy lượt đã công bố**. Cần: một đề Reading đã publish (Bước 11), học viên đã nộp ít nhất một lượt (Bước 12).

**17.1. Dashboard học viên** `GET /me/dashboard` (token học viên). **Mong đợi 200** (ví dụ đã có hai lượt công bố, lượt 2 đúng hết):
```json
{ "data": { "averageBestPercentage": 100, "countedAssessmentCount": 2, "awaitingResultCount": 0,
  "skills": [ { "skillCode": "reading", "percentage": 100, "rawScore": 14, "maxScore": 14, "attemptCount": 2 } ],
  "assessments": [ { "id": 1, "title": "Reading mock 1", "type": "mock_test",
    "best": { "attemptNo": 2, "rawScore": 7, "maxScore": 7, "percentage": 100 }, "latest": { "attemptNo": 2, "percentage": 100, "submittedAt": "2026-12-01T09:00:00.000Z" },
    "countedAttempts": 2, "submittedAttempts": 2 } ],
  "assignments": [ { "id": 2, "title": "Homework 1", "className": "Lớp A", "closesAt": "2026-12-01T11:00:00.000Z", "state": "submitted", "bestPercentage": 100 } ] } }
```
Thử: đề `releasePolicy = manual` chưa mở → `awaitingResultCount = 1`, `assessments = []`, **không có** `percentage`; giáo viên `PATCH /assessments/{id}` `{ "resultsReleased": true }` → gọi lại thì đã thấy điểm.

**17.2. Thống kê lớp** `GET /classes/{classId}/analytics` (token Admin, Manager hoặc **giáo viên của lớp**). **Mong đợi 200** với `studentCount`, `averageBestPercentage` (trung bình các lượt tốt nhất), `skills`, `assessments[]` (theo đề), `students[]` (theo học viên), `assignments[]` (tình trạng nộp: `counts` = `submitted`/`inProgress`/`notStarted`/`overdue`). Thử quyền: **giáo viên lớp khác → 403**, học viên → 403, lớp không có → 404, id chữ → 422.

**17.3. Lượt chờ chấm:** học viên nộp bài có câu Writing (Bước 15) khi giáo viên chưa chấm → `pendingGradingCount = 1`, `averageBestPercentage = null` (chưa tính). Giáo viên chấm đủ → lượt thành `graded`, số liệu xuất hiện.

**17.4. Bài tập có hạn:** tạo đề `type = assignment` với `closesAt`; học viên chưa làm → `not_started`, đang làm dở → `in_progress`, qua `closesAt` mà chưa nộp → `overdue`, đã nộp → `submitted`.

**17.5. Tổng quan** `GET /analytics/overview` (Admin hoặc Manager; giáo viên/học viên → 403). **Mong đợi 200:**
```json
{ "data": { "users": { "total": 6, "byRole": { "admin": 1, "manager": 1, "teacher": 2, "student": 2 } }, "activeClasses": 2,
  "recentSubmissions": { "days": 30, "count": 4 }, "pendingGradingCount": 0,
  "skills": [ { "skillCode": "reading", "percentage": 67.9, "rawScore": 19, "maxScore": 28, "attemptCount": 4 } ] } }
```
Lưu ý: `skills` của tổng quan tính trên **mọi** lượt đã chấm xong (19/28), còn của lớp/dashboard tính trên **lượt tốt nhất**: hai con số có thể khác nhau (cố ý).

### Bước 18: Thảo luận lớp (M11)

**Ý đồ:** hỏi đáp trong lớp. Phần cần thử kỹ là **ai làm được gì**: tác giả sửa lời mình, giáo viên/Admin chỉ kiểm duyệt (đóng/ẩn), Manager chỉ xem, người ngoài lớp không thấy gì (404). Cần: lớp có giáo viên và học viên ghi danh (Bước 3-4).

**18.1. Học viên đăng bài** `POST /classes/{classId}/discussions` (token học viên):
```json
{ "title": "Câu hỏi về Task 2", "body": "Em chưa hiểu cách mở bài." }
```
**Mong đợi 201:** `status = "open"`, `replyCount = 0`, `author.role = "student"`, `permissions = { canReply: true, canEdit: true, canDelete: true, canModerate: false }`. Không có `email` của tác giả trong JSON. Thử lỗi: tiêu đề/nội dung toàn khoảng trắng, tiêu đề 201 ký tự, nội dung 5001 ký tự, thêm field lạ (`fileId`...) → **422**.

**18.2. Giáo viên trả lời** `POST /discussions/{threadId}/replies` (token giáo viên của lớp) `{ "body": "Em thử mở bài bằng câu paraphrase đề nhé." }` → **201**, `author.role = "teacher"`.

**18.3. Xem:** `GET /classes/{classId}/discussions` (danh sách, bài có hoạt động mới nhất lên đầu, `replyCount`, `preview`) và `GET /discussions/{threadId}` (chi tiết + `replies` cũ nhất trước, `pagination` theo trả lời).

**18.4. Sửa và kiểm duyệt:**
1. Học viên (tác giả) `PATCH /discussions/{id}` `{ "title": "Tiêu đề mới" }` → **200**, `updatedAt` đổi. Học viên khác, **giáo viên, Admin** sửa nội dung → **403** (chỉ tác giả sửa lời mình).
2. Giáo viên `PATCH` `{ "status": "closed" }` → **200**. Học viên vẫn đọc được nhưng trả lời → **409 `THREAD_NOT_OPEN`**; tác giả sửa → **409**. Học viên gửi `status` → **403**.
3. Giáo viên `PATCH` `{ "status": "hidden" }` → học viên gọi lại bài/danh sách: **404** / không còn; Admin, Manager, giáo viên vẫn thấy kèm `status = "hidden"`. `{ "status": "open" }` để khôi phục.
4. Ẩn một trả lời: `PATCH /discussions/{id}/replies/{replyId}` `{ "status": "hidden" }` (moderator) → học viên không còn thấy trả lời đó, `replyCount` giảm.

**18.5. Xóa mềm:** `DELETE /discussions/{id}` (tác giả hoặc giáo viên/Admin) → **204**; dữ liệu **không bị xóa cứng**, Admin vẫn thấy `status = "hidden"`. Tác giả xóa xong thì bài là 404 với họ và họ **không tự khôi phục** được. `DELETE .../replies/{replyId}` tương tự.

**18.6. Quyền (quan trọng):** Manager `POST`/`PATCH`/`DELETE` → **403** (chỉ xem). Học viên **không ghi danh** lớp: `GET /classes/{id}/discussions` → **403**, còn `GET /discussions/{threadId}` → **404** (không lộ bài tồn tại). Giáo viên lớp khác → **404** trên bài. Lớp `archived`: học viên/giáo viên không còn thấy; Admin đăng bài/trả lời → **409 `CLASS_ARCHIVED`**.

**18.7. Văn bản thuần:** gửi nội dung `<script>alert(1)</script>` → BE lưu và trả lại **nguyên văn** (không lọc); FE phải escape khi hiển thị.

### Bước 19: Import câu hỏi từ Excel, tệp mẫu, xuất Excel (M12)

**Ý đồ:** nhập nhanh hàng chục câu hỏi từ Excel thay vì tạo từng câu. Phần cần thử kỹ: (1) **một dòng sai thì không lưu gì**; (2) **import lại không tạo trùng**; (3) lỗi báo **đúng dòng, đúng cột**; (4) tệp xuất ra **không có công thức** và import lại được. Cần: token giáo viên (Bước 2) và Excel/LibreOffice để mở tệp.

**19.1. Tải tệp mẫu** `GET /questions/import/template` (token giáo viên hoặc Admin). Trong Postman chọn **Send and Download** để lưu `question-import-template.xlsx`. Mở ra: sheet `Questions` (5 dòng ví dụ), `Groups`, `Hướng dẫn` (mô tả từng cột). **Mong đợi 200**, `Content-Type` là xlsx, `Content-Disposition: attachment`. Manager/học viên → **403**.

**19.2. Tải tệp lên** `POST /files` (Body = form-data): field `file` (kiểu File, chọn tệp `.xlsx`), field `purpose` = `import`. **Mong đợi 201**, ghi lại `data.id` (đây là `fileId`). Ví dụ curl:
```bash
curl -X POST http://localhost:3000/api/v1/files -H "Authorization: Bearer $TOKEN" -F purpose=import -F "file=@questions.xlsx"
```

**19.3. Kiểm tra trước (dryRun)** `POST /questions/import`:
```json
{ "fileId": 1, "dryRun": true }
```
**Mong đợi 200** (không ghi gì, không tạo job):
```json
{ "data": { "dryRun": true, "valid": true, "totalRows": 3, "errorCount": 0, "errors": [],
  "summary": { "groupsCreated": 1, "groupsUpdated": 0, "questionsCreated": 2, "questionsUpdated": 0 } } }
```

**19.4. Import thật** `POST /questions/import` `{ "fileId": 1 }` → **201**, `status = "completed"`, `summary` như trên. Kiểm tra: `GET /questions?mine=true` có các câu mới (`status = published`, `externalId` đúng), nhóm có câu theo đúng **thứ tự dòng**.

**19.5. Tệp có lỗi:** sửa tệp: ô `answer` của một dòng thành giá trị không có trong `options`, xóa `maxWords` của một dòng `fill_blank`, đổi `type` một dòng thành `essay`. Tải lên và import → **422 `IMPORT_FAILED`**:
```json
{ "error": { "code": "IMPORT_FAILED", "message": "Import failed with 3 error(s); nothing was saved (job #2).",
  "details": [
    { "in": "file", "sheet": "Questions", "row": 2, "field": "answer", "message": "Answer \"Z\" is not one of the options." },
    { "in": "file", "sheet": "Questions", "row": 3, "field": "maxWords", "message": "maxWords is required for type \"fill_blank\" (1-10)." },
    { "in": "file", "sheet": "Questions", "row": 4, "field": "type", "message": "Type \"essay\" is graded by a teacher and cannot be imported from Excel; create it in the system." } ] } }
```
`row` là **số dòng thật trong Excel** (dòng 1 = tiêu đề), `field` là tên cột. **Kiểm tra quan trọng:** các dòng đúng của tệp này **không** được lưu (tất cả hoặc không gì cả): `GET /questions?mine=true` không có thêm câu nào. `GET /imports` và `GET /imports/{id}` cho thấy job `failed` kèm báo cáo lỗi.

**19.6. Import lại cùng tệp (idempotent):** sửa lời hỏi của một dòng, thêm một dòng mới vào cùng nhóm, import lại → **201**, `summary` có `questionsUpdated` và `questionsCreated = 1`; **không** tạo trùng (cùng `externalId` là cùng câu); câu mới có `groupPosition` nối tiếp. Câu đã `archived` vẫn `archived` (cập nhật không đổi trạng thái).

**19.7. Quyền sở hữu:** giáo viên khác import tệp dùng lại `externalId` của bạn → **422** với thông báo `belongs to another user` (không câu nào được ghi). Admin thì cập nhật được. Đổi `type` hoặc `skillCode` của câu đã có → **422**.

**19.8. Giới hạn và an toàn:** tệp > 5 MB → **413**; quá 2000 dòng → **422**; tệp `.xlsx` hỏng/"zip bomb" → **422** (field `fileId`), server vẫn chạy bình thường. Công thức Excel không được tính: ô `=1+1` kiểu văn bản được lưu nguyên văn.

**19.9. Xuất ngân hàng câu hỏi** `GET /questions/export` (Admin, Manager, giáo viên; học viên 403). Thử thêm bộ lọc `?type=matching`, `?mine=true`, `?status=draft`. Mở tệp: `Questions` + `Groups` (đúng cột như tệp mẫu, **có đáp án**), `Manual` (câu essay/file_submission, chỉ để xem). Giáo viên chỉ thấy mục đã publish của người khác. **Thử vòng tròn:** tải tệp xuất lên và import lại → **201**, mọi câu `questionsUpdated`, không có gì thay đổi. Văn bản bắt đầu bằng `=` `+` `-` `@` hiện với dấu `'` đứng đầu (chống chèn công thức): bình thường.

**19.10. Xuất kết quả lớp** `GET /classes/{classId}/results/export` (Admin, Manager, giáo viên của lớp; giáo viên lớp khác/học viên → **403**). Sheet `Tổng hợp` (mỗi học viên: số đề đã có điểm, điểm trung bình các lượt tốt nhất %, số lượt chờ chấm) và `Chi tiết` (mỗi học viên × đề: trạng thái, điểm tốt nhất, điểm tối đa, %, số lượt). Không có band.

---

### Bước 20: Đổi mật khẩu và Admin đặt lại mật khẩu (AUTH-06)

**20a. Học viên tự đổi mật khẩu** (token học viên). `POST /auth/change-password`:
```json
{ "currentPassword": "Sup3r-secret-pass", "newPassword": "Mat-khau-moi-2026" }
```
Kết quả 200 (giống đăng nhập; cookie `refresh_token` được đặt lại; mọi phiên cũ bị thu hồi):
```json
{ "data": { "tokenType": "Bearer", "accessToken": "eyJ...(rút gọn)", "expiresIn": 900,
  "user": { "id": 6, "email": "student2@x.co", "fullName": "User student2@x.co", "phone": null, "role": "student", "status": "active", "lastLoginAt": "2026-12-01T09:00:00.000Z", "createdAt": "2026-12-01T09:00:00.000Z" } } }
```
Sai mật khẩu hiện tại: **422** (không phải 401), field `currentPassword`:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please check the submitted fields.",
  "details": [ { "in": "body", "field": "currentPassword", "message": "Mật khẩu hiện tại không đúng" } ] }, "requestId": "..." }
```
Thử thêm: mật khẩu mới trùng mật khẩu cũ / ngắn hơn 8 ký tự / dài hơn 72 byte => 422. Đăng nhập lại bằng mật khẩu cũ => 401, bằng mật khẩu mới => 200.

**20b. Admin đặt lại mật khẩu** (token Admin). `POST /users/{id}/reset-password` (không có body):
```json
{ "data": { "user": { "id": 5, "email": "student1@x.co", "fullName": "User student1@x.co", "phone": null, "role": "student", "status": "active", "lastLoginAt": "2026-12-01T09:00:00.000Z", "createdAt": "2026-12-01T09:00:00.000Z" },
  "temporaryPassword": "meqFZ3EinTvMpZ" } }
```
`temporaryPassword` chỉ hiện **một lần** (response `Cache-Control: no-store`); gọi lại sẽ ra mật khẩu khác. Mọi phiên cũ của người đó bị thu hồi. Admin gọi cho **chính mình** => 403; giáo viên/học viên => 403.

### Bước 21: Import học viên từ Excel (M12 phần 2, chỉ Admin)

1. Tải tệp mẫu: `GET /users/import/template` (token Admin) → mở bằng Excel, **xóa 2 dòng ví dụ** (`@example.invalid`), điền danh sách. Cột: `email`, `fullName` (bắt buộc), `phone`, `classCode`.
2. Tải tệp lên: `POST /files` (multipart) với `purpose = import`, field `file` là tệp `.xlsx` → lấy `data.id` (ví dụ `2`).
3. **Chạy thử** `POST /users/import`:
```json
{ "fileId": 2, "dryRun": true }
```
```json
{ "data": { "dryRun": true, "valid": true, "totalRows": 2, "errorCount": 0, "errors": [],
  "summary": { "usersCreated": 2, "usersExisting": 0, "enrollmentsCreated": 1, "enrollmentsSkipped": 0 } } }
```
4. **Import thật** (cùng `fileId`, bỏ `dryRun`): 201, kèm **mật khẩu tạm một lần**:
```json
{ "data": { "id": 1, "type": "students", "status": "completed", "fileId": 2, "totalRows": 2, "successRows": 2, "errorCount": 0,
  "summary": { "usersCreated": 2, "usersExisting": 0, "enrollmentsCreated": 1, "enrollmentsSkipped": 0 }, "errors": [], "createdBy": 1, "createdAt": "2026-12-01T09:00:00.000Z",
  "accounts": [
    { "row": 2, "email": "an.nguyen@example.com", "fullName": "Nguyễn Văn An", "classCode": "CLASS-A", "userId": 7, "created": true, "enrollment": "created", "temporaryPassword": "vceW36wA6bgyn6" },
    { "row": 3, "email": "binh.tran@example.com", "fullName": "Trần Thị Bình", "classCode": null, "userId": 8, "created": true, "enrollment": null, "temporaryPassword": "fWqsG3CdfBLe9n" } ] } }
```
Muốn nhận luôn **tệp Excel kết quả** (có cột Mật khẩu tạm): gửi `{ "fileId": 2, "responseFormat": "xlsx" }` (Postman: **Send and Download**). **Lưu ngay**: không có cách xem lại mật khẩu.
5. Đăng nhập thử bằng email và `temporaryPassword` vừa nhận => 200, `role: "student"`. Xem lớp: `GET /classes/{id}/enrollments` có học viên mới.
6. **Import lại cùng tệp**: 201, `usersCreated: 0`, mọi `temporaryPassword` là `null`, không ghi danh lặp; mật khẩu đã cấp vẫn dùng được.
7. **Tệp có lỗi** => 422 `IMPORT_FAILED`, **không tạo gì** (kể cả dòng đúng). Lỗi trong tệp được báo trước; lỗi đối chiếu DB chỉ báo khi tệp đã sạch:
```json
{ "error": { "code": "IMPORT_FAILED", "message": "Import failed with 2 error(s); nothing was saved (job #3).",
  "details": [
    { "in": "file", "sheet": "Students", "row": 2, "field": "email", "message": "\"teachera@x.co\" belongs to a teacher account, not a student." },
    { "in": "file", "sheet": "Students", "row": 2, "field": "classCode", "message": "Class \"NO-CLASS\" does not exist." } ] }, "requestId": "..." }
```
Lịch sử: `GET /imports?type=students` (job thành công và thất bại).

### Bước 22: Nhật ký đăng nhập và dọn tệp mồ côi

**22a.** `GET /users/{id}/login-events?pageSize=2` (token Admin). Mới nhất trước; lọc `?success=false` để xem các lần thất bại:
```json
{ "data": [ { "id": 7, "success": true, "failureReason": null, "ipAddress": "127.0.0.1", "userAgent": "", "createdAt": "2026-12-01T09:00:00.000Z" } ],
  "pagination": { "page": 1, "pageSize": 2, "totalItems": 1, "totalPages": 1 } }
```
`failureReason` thất bại: `bad_password`, `account_not_active`. Giáo viên/học viên/Manager => 403.

**22b. Dọn tệp mồ côi** (dòng lệnh, không phải API): tệp tải lên mà không gắn vào bài học/nhóm câu hỏi/bài nộp, cũ hơn 7 ngày.
```bash
cd backend
npm run files:cleanup                    # CHỈ liệt kê (dry-run)
npm run files:cleanup -- --apply         # xóa thật
npm run files:cleanup -- --apply --days 30
```
Tệp còn được dùng không bao giờ bị xóa; tệp `.xlsx` import đã xử lý xong được dọn như tệp mồ côi.

**22c. Dựng database không cần CLI `mysql`** (tiện trên Windows): `npm run db:setup` (từ chối nếu DB đã có bảng), `npm run db:setup -- --with-test` (dựng thêm `<DB_NAME>_test`), `npm run db:setup -- --drop` (xóa và dựng lại; chỉ cho DB có chữ `test` trừ khi đặt `ALLOW_DROP=1`).


### Bước 23: Câu hỏi trắc nghiệm chọn nhiều đáp án (M9d, `multiple_select`)

**23a. Giáo viên tạo câu** (token giáo viên). `POST /questions`:
```json
{ "skillCode": "reading", "type": "multiple_select", "status": "published",
  "content": { "prompt": "Which TWO facts about the museum does the writer mention?", "responseType": "multi_choice", "selectCount": 2,
    "options": [ { "value": "A", "text": "It is free" }, { "value": "B", "text": "It has a cafe" }, { "value": "C", "text": "It opens at 9 am" },
                 { "value": "D", "text": "It is closed on Mondays" }, { "value": "E", "text": "It has a gift shop" } ] },
  "answerKey": { "answers": ["B", "C"], "gradingMethod": "normalized_exact" } }
```
Kết quả 201: `points` mặc định **2** (= `selectCount`), `answerKey.answers = ["B","C"]`. Thử sai: `answers` chỉ 1 phần tử, trùng nhau, có nhãn `Z` ngoài danh sách, hoặc `selectCount` bằng số lựa chọn => **422** (`details[].field` như `answerKey.answers`, `content.selectCount`). Dùng cho `writing` => 422. Lọc: `GET /questions?type=multiple_select`.

**23b. Đưa vào đề và làm bài** (như Bước 11-12: thêm câu vào section rồi publish). Học viên `POST /assessments/{id}/attempts` => câu này trong `sections[].questions[]` (KHÔNG có `answers`/`answerKey`):
```json
{ "id": 1, "type": "multiple_select", "points": 2,
  "content": { "prompt": "Which TWO facts about the museum does the writer mention?", "responseType": "multi_choice", "options": [ "... 5 lựa chọn A-E ..." ], "selectCount": 2 },
  "number": 1, "numberEnd": 2, "groupId": null, "answer": null, "savedAt": null }
```
Câu chiếm **2 số hiển thị** (`number: 1`, `numberEnd: 2`); câu kế tiếp có `number: 3`.

**23c. Autosave** `PUT /attempts/{attemptId}/answers/{assessmentQuestionId}`, body là **mảng**:
```json
{ "answer": ["C", "A"] }
```
=> 200, `"answer": ["A","C"]` (server lưu theo thứ tự lựa chọn của câu). Thử sai (đều **422**, field `answer`):
- `["A","B","C"]` => `You can select at most 2 option(s) for this question.`
- `"B"` (chuỗi) => `This question takes a list of option values (choose several).`
- `["A","A"]` => `The answer contains duplicate values.`; giá trị không có trong lựa chọn => 422.
Chọn ít hơn N (vd `["C"]`) được phép; `[]` hoặc `null` xóa câu trả lời. Gửi **mảng** cho câu dạng khác (một đáp án, điền từ) cũng là 422.

**23d. Nộp và xem kết quả** (`POST .../submit`, `GET /attempts/{id}/result`): với `["A","C"]` (1 đúng, 1 sai) học viên được **1/2 điểm** (không bị trừ vì chọn sai):
```json
{ "id": 1, "type": "multiple_select", "number": 1, "numberEnd": 2, "answer": ["A", "C"],
  "isCorrect": false, "score": 1, "maxScore": 2,
  "correctAnswers": ["B", "C"], "selectedCorrectCount": 1 }
```
`isCorrect` chỉ `true` khi chọn đúng cả N và không chọn gì sai. Không có `correctAnswer` đơn lẻ.

**23e. Excel:** trong `Questions` đặt `type = multiple_select`, `options` như trắc nghiệm, `answer = B|C`, `points` bỏ trống (= số đáp án). Tệp mẫu `GET /questions/import/template` có ví dụ `EXAMPLE-MS-1`.

## 6. Bảng test case

Cột "Mong đợi" là kết quả đúng. Các dòng đánh dấu ★ **đã nằm sẵn trong Postman collection**; các dòng còn lại là test thêm để bạn thử tay (hầu hết cũng có trong bộ test tự động ở mục 7).

### 6.1 Đăng nhập và tài khoản

| # | Việc thử | Cách làm | Mong đợi |
|---|---|---|---|
| A1 ★ | Đăng nhập đúng | `POST /auth/login` | 200, có `accessToken`; cookie `refresh_token` HttpOnly |
| A2 ★ | Sai mật khẩu | `POST /auth/login` mật khẩu sai | 401 `UNAUTHENTICATED` |
| A3 | Email không tồn tại | `POST /auth/login` email lạ | 401, **cùng thông báo** với A2 (không lộ email nào đã đăng ký) |
| A4 ★ | Không token | `GET /users` không header | 401 |
| A5 | Token rác | Header `Authorization: Bearer abc.def.ghi` | 401 |
| A6 | Token hết hạn | Đặt `ACCESS_TOKEN_TTL_SECONDS=60` trong `.env`, khởi động lại, đăng nhập, đợi 61 giây, gọi `/auth/me` | 401; gọi `POST /auth/refresh` rồi thử lại → 200 |
| A7 ★ | Refresh token | `POST /auth/refresh` ngay sau khi đăng nhập | 200, token mới; **cookie bị đổi** (xoay vòng) |
| A8 | Đăng xuất | `POST /auth/logout`, rồi `POST /auth/refresh` | 204; sau đó refresh → 401 |
| A9 ★ | Đăng ký công khai | `POST /auth/register` `{ "email", "password", "fullName" }` | 201, `role = "student"` |
| A10 ★ | Đăng ký cố gán quyền | thêm `"roleCode": "admin"` (hoặc `"role_id": 1`) | 422, **không tạo user** |
| A11 | Email trùng | đăng ký hai lần cùng email | lần 2: 409 `CONFLICT` |
| A12 | Mật khẩu yếu | `"password": "1234567"` (7 ký tự) | 422 |
| A13 | Mật khẩu quá dài | mật khẩu 73 ký tự ASCII | 422 (giới hạn 72 byte của bcrypt) |
| A14 | Email sai định dạng | `"email": "khong-phai-email"` | 422, `details` chỉ ra field `email` |
| A15 | JSON hỏng | gửi body `{"email":` | 400 `VALIDATION_ERROR` |
| A16 | Rate limit | dùng `AUTH_RATE_LIMIT_MAX=3`, gọi login 4 lần | lần 4: 429 `RATE_LIMITED` |
| A17 ★ | Khóa tài khoản | Admin `PATCH /users/:id/status {"status":"locked"}`, user đó đăng nhập | 403 `ACCOUNT_LOCKED`; refresh token cũ cũng hết tác dụng |

### 6.2 Phân quyền (quan trọng nhất)

| # | Việc thử | Mong đợi |
|---|---|---|
| S1 ★ | Student `GET /users` | 403 |
| S2 ★ | Student `POST /courses` | 403 |
| S3 ★ | Student tự nâng quyền `PATCH /users/<id mình> {"roleCode":"admin"}` | 403, vai trò không đổi |
| S4 ★ | Student xem hồ sơ người khác `GET /users/<id khác>` | 403 |
| S5 ★ | Student xem lớp mình **không** ghi danh | 403 |
| S6 ★ | Student xem danh sách học viên của lớp | 403 |
| S7 ★ | Học viên chưa ghi danh xem bài học | 403 |
| S8 ★ | **Teacher lớp A xem lớp B** (chưa được phân công) | 403 |
| S9 ★ | Teacher lớp A xem tiến độ lớp B | 403 |
| S10 ★ | Teacher tự ghi danh học viên | 403 (chỉ Admin) |
| S11 | Teacher A sửa bài học của khóa học mà họ không dạy | 403 |
| S12 ★ | Manager `GET /classes/:id` | 200 (chỉ đọc) |
| S13 ★ | Manager tạo khóa học / bài học / tải tệp lên | 403 |
| S14 | `GET /classes` bằng token Teacher | chỉ thấy lớp được phân công (`totalItems` đúng số lớp mình dạy) |
| S15 | `GET /classes` bằng token Student | chỉ thấy lớp đang ghi danh; **không có** field `activeStudentCount` |
| S16 | Gỡ giáo viên khỏi lớp (`DELETE /classes/:id/teachers/:teacherId`) rồi giáo viên xem lớp | 403 ngay |
| S17 | Rút học viên (`PATCH enrollments/:id {"status":"withdrawn"}`) rồi học viên xem lớp | 403 ngay |
| S18 | Khóa học đang `draft`: học viên đã ghi danh xem | 403, và biến mất khỏi danh sách |

### 6.3 Khóa học, lớp, ghi danh

| # | Việc thử | Mong đợi |
|---|---|---|
| C1 ★ | Tạo khóa học với `code` có chữ thường | 201, `code` bị đổi IN HOA |
| C2 ★ | Tạo khóa học trùng mã | 409 |
| C3 | `code` có khoảng trắng (`"a b"`) | 422 |
| C4 | Gửi field lạ (`"createdBy": 1`) | 422 (server không nhận field ngoài danh sách) |
| C5 ★ | Lớp có `endDate` trước `startDate` | 422 |
| C6 | Ngày không tồn tại (`"startDate": "2026-02-31"`) | 422 |
| C7 | `capacity: 0` | 422 |
| C8 | Tạo lớp với `courseId` không tồn tại | 422 |
| C9 | Sửa `endDate` trước `startDate` bằng PATCH (chỉ gửi `endDate`) | 422 (server so với `startDate` đã lưu) |
| C10 | Hạ `capacity` xuống thấp hơn số học viên đang học | 409 `CLASS_CAPACITY_TOO_LOW` |
| E1 ★ | Ghi danh lần 1 | 201 |
| E2 ★ | Ghi danh lần 2 cùng học viên | 409 `ALREADY_ENROLLED` |
| E3 ★ | Ghi danh vào lớp đầy | 409 `CLASS_FULL` |
| E4 ★ | Phân công **học viên** làm giáo viên | 422 |
| E5 | Ghi danh một tài khoản **giáo viên** vào lớp | 422 |
| E6 | Ghi danh vào lớp có `status: "completed"` | 409 |
| E7 | Rút học viên rồi ghi danh lại | 201, **cùng `id` enrollment** (kích hoạt lại, không tạo dòng mới) |
| E8 | `GET /classes/abc` | 422 |
| E9 | `GET /classes/99999` | 404 |
| E10 | `GET /classes?pageSize=101` | 422 (tối đa 100) |

### 6.4 Bài học và tiến độ

| # | Việc thử | Mong đợi |
|---|---|---|
| L1 ★ | Học viên xem danh sách bài | chỉ bài `published`, không thấy bài nháp |
| L2 ★ | Học viên mở bài nháp | 404 |
| L3 ★ | Link `javascript:`, `data:`, `file:`, `ftp:` | 422 (chỉ nhận http/https) |
| L4 | Bài học mới không gửi `position` | tự tăng dần 1, 2, 3... |
| P1 ★ | `PUT progress {"status":"completed"}` | 200, `completedAt` do server đặt |
| P2 ★ | Gửi `in_progress` sau khi đã `completed` | vẫn `completed`, nhưng `lastPositionSeconds` cập nhật |
| P3 | `{"status":"not_started"}` | 422 |
| P4 | Cố tự đặt thời gian: `{"status":"completed","completedAt":"2020-01-01"}` | 422 |
| P5 | `lastPositionSeconds: -5` | 422 |
| P6 | Teacher hoặc Manager gọi `PUT progress` | 403 |
| P7 | Học viên ghi danh **2 lớp cùng khóa học** gọi `PUT progress` không có `classId` | 422 (bắt buộc gửi `classId`) |
| P8 ★ | `GET /me/progress` | `percent` tính theo số bài đã publish đã hoàn thành |

### 6.5 Tệp

| # | Việc thử | Mong đợi |
|---|---|---|
| F1 ★ | Teacher upload PDF (`lesson_resource`) | 201, không lộ đường dẫn |
| F2 ★ | **`not-really-a-pdf.pdf`** (thực chất là file thực thi) | 415 `FILE_TYPE_NOT_ALLOWED` (kiểm tra nội dung thật, không tin đuôi) |
| F3 | Upload file `.png` hoặc `.html` | 415 |
| F4 | Upload file không có đuôi | 415 |
| F5 | Đổi tên `sample.pdf` thành `sample.docx` rồi upload | 415 (nội dung không khớp đuôi) |
| F6 | Upload file rỗng | 4xx (không tạo bản ghi) |
| F7 | Đặt `MAX_UPLOAD_SIZE_MB=1`, khởi động lại, upload tệp > 1 MB | 413 `FILE_TOO_LARGE` |
| F8 ★ | Student upload với `purpose=lesson_resource` | 403 |
| F9 | Teacher upload với `purpose=submission` | 403 (chỉ Student) |
| F10 | `purpose=listening_audio` nhưng tệp là PDF | 415 (chỉ mp3/wav) |
| F11 | `purpose=hack` | 422 |
| F12 | Gửi JSON thay vì form-data | 422 |
| F13 ★ | Học viên xem tệp **trước** khi gắn vào bài | 403 |
| F14 ★ | Sau khi gắn vào bài (đã publish): học viên đã ghi danh tải | 200 |
| F15 ★ | Học viên chưa ghi danh tải | 403 |
| F16 | Bài học còn **nháp**: học viên đã ghi danh tải tệp | 403 (publish bài xong mới tải được) |
| F17 | Teacher B gắn tệp của Teacher A vào bài học | 403 (chỉ gắn tệp của chính mình) |
| F18 | Gắn tệp PDF với `"type": "video"` | 422 (loại không khớp tệp) |
| F19 | Gửi cả `externalUrl` và `fileId` | 422 |
| F20 ★ | Xóa tệp đang được bài học dùng | 409 `FILE_IN_USE` |
| F21 ★ | Xóa tệp chưa dùng | 204; tải lại → 404 |
| F22 ★ | Header khi tải | `X-Content-Type-Options: nosniff`, PDF là `attachment`, mp3 là `inline` |
| F23 ★ | Range hợp lệ (`bytes=0-9`) | 206 |
| F24 | Range ngoài kích thước tệp | 416 |
| F25 ★ | Sửa token trên URL có chữ ký | 401 |
| F26 | Dùng token của tệp 1 cho tệp 2 | 401 |
| F27 | Admin khóa học viên rồi dùng URL có chữ ký họ đã xin | 401 |
| F28 | Học viên bị rút khỏi lớp rồi dùng URL cũ | 403 |

### 6.6 Kiểm tra chung

| # | Việc thử | Mong đợi |
|---|---|---|
| G1 | `GET /api/v1/khong-ton-tai` | 404 `NOT_FOUND`, đúng dạng envelope, có `requestId` |
| G2 | Gửi header `X-Request-Id: my-trace-12345` | response trả lại đúng giá trị đó |
| G3 | Dừng MySQL rồi gọi `/health` | 503, `database: "fail"`, **không lộ** địa chỉ máy chủ hay thông báo lỗi |
| G4 | Xem log server sau khi chạy hết các test | không có mật khẩu, access token, refresh token, hay token trong URL |
| G5 | Mở `http://localhost:4000/api/v1/openapi.json` | trả đặc tả OpenAPI (đủ endpoint ở Swagger) |


### 6.7 Ngân hàng câu hỏi

★ = đã có trong Postman (nhóm 9). Các dòng còn lại có trong `tests/questionBankApi.test.js` (chạy cả trên bản giả lập lẫn MySQL thật).

| # | Việc thử | Mong đợi |
|---|---|---|
| Q1 ★ | Học viên gọi `/skills`, `/topics`, `/questions`, `/question-groups` (đọc hoặc ghi) | 403 |
| Q2 ★ | Không token | 401 |
| Q3 ★ | Manager `GET /questions/:id`; Manager `POST /questions` | 200 (có đáp án); 403 |
| Q4 ★ | Tạo câu trắc nghiệm / Đúng-Sai-Không có thông tin / điền từ hợp lệ | 201, mặc định `draft`, đúng người tạo |
| Q5 ★ | Dạng `essay`, `file_submission` (chưa hỗ trợ; `matching` và `short_answer` đã hỗ trợ từ M9a, xem Q35-Q40) | 422 "not supported yet" |
| Q6 ★ | Dạng chấm tự động cho kỹ năng `writing`/`speaking` | 422 |
| Q7 ★ | Đáp án không thuộc lựa chọn | 422, `field: "answerKey.answer"` |
| Q8 | Hai lựa chọn trùng giá trị (`A` và `a`) | 422 |
| Q9 | Đúng/Sai sai bộ lựa chọn (`TRUE/FALSE/MAYBE`) hoặc 4 lựa chọn | 422 |
| Q10 ★ | Điền từ: đáp án chấp nhận vượt `maxWords` | 422 |
| Q11 | Điền từ: `answerKey.maxWords` khác `content.maxWords` | 422 |
| Q12 | `content` có field lạ (ví dụ `"correct": "B"`) | 422 (chống lẫn đáp án vào phần học viên thấy) |
| Q13 | `points: 0` hoặc `101` | 422 |
| Q14 | `skillCode: "grammar"`, `difficulty: "extreme"`, field cấp cao lạ | 422 |
| Q15 | `topicId` không tồn tại | 422 |
| Q16 | `groupPosition` mà không có `groupId` | 422 |
| Q17 ★ | Hai câu cùng vị trí trong một nhóm | 409 `POSITION_TAKEN` |
| Q18 ★ | Không gửi vị trí khi thêm vào nhóm | tự đánh số 1, 2, 3... |
| Q19 | Lưu trữ một câu rồi tạo câu mới đúng vị trí đó | 201 (vị trí được nhả) |
| Q20 | Câu `listening` vào nhóm `reading` | 422 |
| Q21 ★ | Giáo viên B xem câu **nháp** của A; xem câu **đã publish** của A | 403; 200 |
| Q22 ★ | Giáo viên B sửa câu của A (kể cả đã publish) | 403 |
| Q23 ★ | Giáo viên B thêm câu vào nhóm của A | 403 |
| Q24 ★ | Admin sửa câu của giáo viên | 200 |
| Q25 ★ | PATCH đổi lựa chọn làm đáp án cũ không còn hợp lệ | 422 |
| Q26 ★ | PATCH đổi `type` hoặc `skillCode` | 422 |
| Q27 | PATCH body rỗng | 422 |
| Q28 ★ | `?q=main idea` / `?q=MAIN IDEA` | khớp như nhau (không phân biệt hoa/thường) |
| Q29 | `?q=%` hoặc `?q=_` | chỉ khớp ký tự `%`/`_` thật, **không** thành ký tự đại diện |
| Q30 ★ | Lưu trữ câu rồi liệt kê | biến khỏi danh sách mặc định; `?status=archived` thấy lại; khôi phục `draft` được |
| Q31 | `pageSize=101`, `type=bogus`, `status=deleted`, `mine=maybe`, `topicId=abc` | 422 |
| Q32 | Gắn audio: vào nhóm reading / tệp PDF / tệp của giáo viên khác / hợp lệ | 422 / 422 / 403 / 201 |
| Q33 | Xóa tệp audio đang được nhóm dùng | 409 `FILE_IN_USE` |
| Q34 | `POST` cả 20 câu demo qua API | đều 201; `GET /questions?type=fill_blank` ra 12 câu |
| Q35 | Giáo viên B mở nhóm đã publish của A | thấy nhóm, nhưng chỉ thấy các câu đã publish trong nhóm |


### 6.8 Đề thi

★ = đã có trong Postman (nhóm 10). Các dòng còn lại có trong `tests/assessments.test.js` (chạy cả trên bản giả lập lẫn MySQL thật) và `tests/integration/assessments.integration.js` (đồng thời).

| # | Việc thử | Mong đợi |
|---|---|---|
| D1 ★ | Giáo viên tạo đề cho **lớp mình dạy** | 201, `draft`, có `className` |
| D2 ★ | Giáo viên tạo đề cho lớp mình **không dạy** | 403 |
| D3 ★ | Giáo viên tạo đề công khai; Admin tạo đề công khai | 403; 201 (loại phải `practice`, không kèm `classId`) |
| D4 ★ | Học viên / Manager tạo đề; không token | 403 / 403 / 401 |
| D5 | Lớp không tồn tại; lớp đã lưu trữ | 422; 409 |
| D6 ★ | `closesAt` ≤ `opensAt`; `maxAttempts` 0 hoặc 21; `timeLimitMinutes` 0 hoặc 601; thời điểm không có múi giờ; field lạ | 422 |
| D7 | Thời điểm `2031-07-01T09:00:00+07:00` | lưu và trả `2031-07-01T02:00:00.000Z` (UTC) |
| D8 ★ | Chọn câu `reading` vào section `listening` (và ngược lại) | 422 |
| D9 ★ | Chọn câu đã có trong đề; trùng ngay trong request | 409 `QUESTION_ALREADY_ADDED`; 422 |
| D10 | Chọn câu nháp của **người khác**; câu không tồn tại; câu lưu trữ | 422 (hai trường hợp đầu **cùng thông báo**, không lộ sự tồn tại của câu nháp) |
| D11 ★ | Thêm câu nháp **của mình** vào đề nháp; rồi publish | thêm được (201); publish 422 nêu "still a draft" |
| D12 | Bỏ câu / xóa section khỏi đề nháp; section hoặc câu không có | 200 / 204; 404 |
| D13 ★ | Tạo tự động theo câu: tiêu chí, `seed` | 201; chỉ câu **đã publish**, không chọn lại câu đã có; cùng seed cùng kết quả; tiêu chí và seed được ghi lại |
| D14 ★ | Tạo tự động nhiều hơn số câu có | 422 "Only N matching ..." |
| D15 | `count: 0`; `sectionId` lạ; giáo viên lớp khác; học viên | 422; 422; 403; 403 |
| D16 | Tạo tự động theo **nhóm** (`by: "group"`) | chọn trọn một nhóm, đúng thứ tự trong nhóm; hết nhóm 422; kèm `difficulty` hoặc `type` 422 |
| D17 ★ | Publish đề chưa có section / section trống | 422 |
| D18 | Publish đề có `closesAt` đã qua (theo giờ server) | 422 |
| D19 ★ | Publish bởi học viên / Manager / giáo viên lớp khác; không token | 403 / 403 / 403 / 401 |
| D20 ★ | Publish thành công; publish lần 2 | 200 có `publishedAt`; 409 `ASSESSMENT_NOT_DRAFT` |
| D21 ★ | **SNAPSHOT:** sau publish, sửa đề bài/đáp án/giải thích/điểm câu gốc, lưu trữ câu gốc, sửa tiêu đề/đoạn đọc của nhóm | đề **không đổi** (nội dung, đáp án, điểm, đoạn đọc), với cả Admin, Manager, giáo viên |
| D22 | **Trước** publish, sửa câu gốc | đề nháp phản ánh bản sửa (kể cả điểm) |
| D23 ★ | Sau publish: thêm/xóa/sửa section, thêm/bỏ câu, tạo tự động | 409 `ASSESSMENT_NOT_DRAFT` |
| D24 ★ | Sau publish: đổi `timeLimitMinutes`/`type`/`randomizeQuestions`/`shuffleOptions`; giảm `maxAttempts` | 409 `ASSESSMENT_PUBLISHED` |
| D25 ★ | Sau publish: đổi tên, tăng `maxAttempts`, đổi `closesAt`, `releasePolicy`, `resultsReleased` | 200 |
| D26 | `opensAt` sau `closesAt` đã lưu (PATCH chỉ một phía) | 422 "closesAt must be after opensAt" |
| D27 ★ | Lưu trữ đề; sửa đề đã lưu trữ; `PATCH {"status":"published"}` | 200; 409 `ASSESSMENT_ARCHIVED`; 422 (publish chỉ qua `/publish`) |
| D28 ★ | Nhân bản đề (kể cả đề đã publish) | 201, đề **nháp** mới, cùng section/câu, bỏ mốc thời gian; giáo viên lớp khác 403 |
| D29 ★ | Học viên xem đề **nháp** | 404 |
| D30 ★ | Học viên xem đề đã publish | 200 chỉ có thông tin đề; **không** có `questions`, `answerKey`, `passageText`, `explanation`, `content`, `prompt` |
| D31 ★ | Học viên chưa ghi danh lớp; học viên đã rút khỏi lớp | 403 |
| D32 | `availability` khi đồng hồ server trước `opensAt` / trong khoảng / từ `closesAt` | `not_open_yet` / `open` / `closed` (đúng ranh giới) |
| D33 ★ | Học viên xem đề đã **lưu trữ** | 404, biến mất khỏi danh sách |
| D34 | Đề công khai: học viên chưa ghi danh lớp nào; giáo viên; đề công khai còn nháp | thấy (200); xem được nhưng **không sửa/nhân bản** (403); chỉ Admin thấy |
| D35 ★ | Manager xem đề kèm đáp án; Manager ghi | 200; 403 |
| D36 ★ | Giáo viên lớp khác: `GET /assessments` và `GET /assessments/:id` | danh sách không có đề lớp A; 403 |
| D37 | Danh sách: lọc `classId`/`status`/`type`/`q`, phân trang; `pageSize=101`, `status=deleted`, `type=exam` | đúng kết quả; 422 |
| D38 | Audit sau tạo/chọn câu/publish/nhân bản | có bản ghi, **không chứa** đề bài/đáp án/giải thích |
| D39 | Dựng full test từ 20 câu demo: Reading theo nhóm + Listening theo nhóm | publish được; 20 câu, 20 điểm; học viên thấy 2 section 10 + 10 câu, không có đáp án |
| D40 | **Đồng thời** (chỉ test trên MySQL thật): publish song song với thêm câu; hai lần publish cùng lúc; publish song song với sửa câu gốc | đề đã publish không bao giờ có câu thiếu snapshot; đúng một lần publish thắng; snapshot luôn nhất quán |

### 6.9 Làm bài (M7)

Tất cả có trong `tests/attempts.test.js` (chạy cả trên bản giả lập lẫn MySQL thật) và `tests/integration/attempts.integration.js` (đồng thời, chỉ MySQL thật). Luồng chính có trong **Postman nhóm 12** và smoke mục 10.

| # | Việc thử | Mong đợi |
|---|---|---|
| W1 | Học viên đúng lớp bắt đầu làm bài | 201; `deadlineAt` = bắt đầu + thời lượng; không có đáp án/giải thích |
| W2 | Bắt đầu lần hai khi đang làm dở | 200, cùng `id`; không tốn thêm lượt |
| W3 | Admin / Manager / giáo viên / không token | 403 / 403 / 403 / 401 |
| W4 | Học viên chưa ghi danh; đã rút khỏi lớp; đề nháp; đề lưu trữ | 403; 403; 404; 404 |
| W5 | Đề công khai do Admin tạo, học viên chưa ghi danh lớp nào | 201 |
| W6 | Trước `opensAt`; từ `closesAt` | 409 `ASSESSMENT_NOT_OPEN`; 409 `ASSESSMENT_CLOSED` |
| W7 | Bắt đầu khi còn 10 phút tới `closesAt` mà đề dài 30 phút | `deadlineAt` = `closesAt` (min) |
| W8 | Đề không có `timeLimitMinutes`: tất cả section có thời lượng; chỉ một số section có; chỉ có `closesAt` | tổng thời lượng; `deadlineAt = null`; `deadlineAt = closesAt` |
| W9 | `maxAttempts = 2`: nộp, bắt đầu, nộp, bắt đầu | lượt 2 tạo được; lần thứ 3 409 `ATTEMPT_LIMIT_REACHED` |
| W10 | Autosave: ghi đè, gửi lại, `null`, điền có khoảng trắng | 200; ghi đè đúng; chuỗi rỗng = xóa |
| W11 | Autosave giá trị sai (không thuộc lựa chọn, sai hoa/thường, quá dài, kiểu khác, field lạ, thiếu `answer`) | 422 |
| W12 | Autosave câu không thuộc lượt / thuộc đề khác | 404 |
| W13 | Học viên khác `GET/PUT/submit` lượt của người khác; staff gọi | 404; 403 |
| W14 | Autosave trong ân hạn (deadline + 5s) / quá ân hạn | 200 / 409 `ATTEMPT_CLOSED`, lượt thành `auto_submitted`, câu trễ không được lưu |
| W15 | Không gửi gì, request `GET` sau khi hết hạn | `auto_submitted`, `submittedAt = deadlineAt`; trong ân hạn thì vẫn `in_progress` |
| W16 | Nộp sớm / nộp lại / nộp trong ân hạn / nộp quá ân hạn | `submitted` / cùng kết quả / `submitted` với `submittedAt = deadlineAt` / `auto_submitted` |
| W17 | Đề không giới hạn thời gian, qua nhiều ngày | không bao giờ tự hết giờ; lệnh quét bỏ qua |
| W18 | Lệnh quét (`finalizeExpired`) | chốt đúng lượt quá hạn, bỏ qua lượt còn hạn/trong ân hạn; chạy lại vô hại; audit không chứa câu trả lời |
| W19 | Đề bật trộn: tải lại nhiều lần; nhiều lượt | cùng thứ tự trong một lượt; lượt khác nhau có thứ tự khác; chỉ trộn trong section; nhóm liền nhau; T/F/NG giữ nguyên lựa chọn |
| W20 | Sửa/lưu trữ câu gốc sau khi đã bắt đầu | bài đang làm không đổi (snapshot) |
| W21 | Audio bài nghe: trước/sau khi có lượt; học viên khác; audio không thuộc đề | 403 / 200 / 403 / 403 |
| W22 | Quét khóa và giá trị mọi response làm bài | không có `answerKey`, `acceptedAnswers`, `explanation`, đáp án điền |
| W23 | **Đồng thời** (MySQL thật): 8 bắt đầu cùng lúc; nộp song song quét; nộp chen giữa lúc autosave đang ghi; hai lượt `in_progress` chèn thẳng vào DB | đúng một lượt; đúng một bên chốt; không câu trả lời nào lọt vào lượt đã chốt; `ER_DUP_ENTRY` ở `uq_attempt_one_open` |

### 6.10 Tự chấm và kết quả (M8)

Có trong `tests/results.test.js` (chạy cả trên bản giả lập lẫn MySQL thật), `tests/grading.test.js` (hàm thuần) và `tests/integration/attempts.integration.js` (đồng thời, chỉ MySQL thật). Kết quả tự chấm 1/3 điểm có trong **Postman nhóm 12** (12.18-12.20) và smoke mục 10; các chính sách công bố khác chỉ có trong test tự động.

| # | Việc thử | Mong đợi |
|---|---|---|
| R1 | Nộp bài có 1 câu đúng, 1 sai, 1 bỏ trống, 1 điền đúng (đáp án chấp nhận thứ hai, viết hoa, thừa khoảng trắng) | Điểm từng câu đúng, `rawScore` đúng, `percentage` làm tròn 1 chữ số, câu bỏ trống = 0 |
| R2 | Đúng hết / sai hết / chọn rồi bỏ chọn | 100% / 0% / bỏ chọn tính là bỏ trống |
| R3 | `after_submit`: đang làm dở; sau khi nộp | `released=false` (`not_submitted`); `released=true` |
| R4 | `after_grading` với đề chỉ có câu tự chấm | Công bố ngay khi nộp |
| R5 | `after_close`: trước `closesAt` 1 giây; đúng `closesAt`; đề không có `closesAt` | Chưa (kèm `releasesAt`); công bố; không bao giờ tự công bố |
| R6 | `manual`: chưa công bố; PATCH `resultsReleased=true`; PATCH `false` | Chưa; công bố; ẩn lại |
| R7 | `after_close` + `resultsReleased=true` trước giờ đóng | Công bố sớm |
| R8 | Quét khóa và giá trị trên payload chưa công bố, `GET /attempts/:id`, response nộp bài, `me/attempts` | Không có điểm, `isCorrect`, `correctAnswer`, `explanation`, đáp án điền |
| R9 | Lượt tự chốt khi hết giờ; câu trả lời gửi sau hạn | Được chấm (`auto_submitted`); câu sau hạn không tính |
| R10 | Lệnh quét định kỳ chốt lượt quá hạn | Lượt cũng được chấm |
| R11 | Sửa đáp án/điểm/giải thích câu gốc, lưu trữ câu gốc sau khi nộp | Kết quả không đổi (snapshot) |
| R12 | Đề bật trộn câu/lựa chọn | Kết quả giữ đúng thứ tự, `number`, thứ tự lựa chọn; chấm theo GIÁ TRỊ lựa chọn |
| R13 | Học viên khác / Admin, Manager, giáo viên / không token / id không có | 404 / 403 / 401 / 404 |
| R14 | `GET /me/attempts`: phân trang, lọc theo đề, lượt của người khác, `pageSize=101`, `assessmentId=0` | Chỉ lượt của mình, mới nhất trước; `score` chỉ ở lượt đã công bố; 422 |
| R15 | Chuẩn hóa: khoảng trắng/tab/xuống dòng, hoa/thường, NFC; dấu câu và dấu tiếng Việt | Khớp; khác nhau nếu khác dấu câu hoặc dấu tiếng Việt |
| R16 | Đáp án đúng của câu điền là chữ "null"; học viên bỏ trống | Bỏ trống KHÔNG được chấm đúng |
| R17 | **Đồng thời** (MySQL thật): chốt + chấm song song 3 bên; chấm lỗi giữa chừng | Chấm đúng một lần; lỗi thì hủy cả việc chốt, lượt vẫn `in_progress`, không điểm nửa vời; `saved_at` không đổi |

### 6.11 Dạng câu `matching` và `short_answer` (M9a)

Có trong `tests/questionTypesM9a.test.js` (chạy cả trên bản giả lập lẫn MySQL thật), `tests/questionBank.test.js` (kiểm tra schema thuần) và `tests/grading.test.js`. Dạng câu mới chỉ có trong test tự động (Postman nhóm 9 có kiểm tra essay sai nội dung 422).

| # | Việc thử | Mong đợi |
|---|---|---|
| M1 | Giáo viên tạo câu `matching` (6 tiêu đề) và `short_answer` | 201, đáp án trả về cho staff |
| M2 | `matching`: đáp án ngoài danh sách; tiêu đề trùng (kể cả khác hoa/thường); 21 lựa chọn; 1 lựa chọn; `responseType` sai; có `maxWords`; thiếu `gradingMethod` | 422 chỉ đúng trường sai |
| M3 | `matching` đủ 20 lựa chọn; hai mục dùng chung một đáp án | Hợp lệ |
| M4 | `short_answer`: `maxWords` đáp án lệch câu hỏi; đáp án chấp nhận vượt số từ; thiếu đáp án chính; đáp án trùng; `responseType` sai; có `options` | 422 chỉ đúng trường sai |
| M5 | `matching`/`short_answer` cho kỹ năng writing/speaking; học viên tạo câu | 422 / 403 |
| M6 | `essay`, `file_submission`, dạng lạ | 422 "not supported yet" |
| M7 | Học viên xem câu ở ngân hàng câu hỏi | 403 (không thấy đáp án) |
| M8 | Làm bài: A đúng, B sai, C đúng (cùng đáp án với B), D bỏ trống, short_answer đúng bằng đáp án chấp nhận (viết hoa, thừa khoảng trắng), trắc nghiệm đúng | `rawScore` đúng, mỗi mục chấm độc lập, `matching` có `correctAnswer` không có `acceptedAnswers`, `short_answer` có `acceptedAnswers` |
| M9 | Autosave `matching`: giá trị đúng; `"III"`; `"vii"`; nhãn hiển thị; `null` | 200; 422; 422; 422; 200 (bỏ chọn) |
| M10 | Autosave `short_answer`: có khoảng trắng hai đầu; toàn khoảng trắng; 301 ký tự; kiểu số | cắt khoảng trắng; xóa; 422; 422 |
| M11 | Quét khóa và giá trị mọi payload trước khi công bố (start/get/autosave/nộp/result chưa công bố) | Không có `answerKey`, `acceptedAnswers`, `explanation`, `correctAnswer`, `isCorrect`, đáp án short_answer |
| M12 | Đề bật `randomizeQuestions` + `shuffleOptions`, 7 lượt | Tiêu đề `matching` luôn đúng thứ tự cố định; mục cùng nhóm liền nhau; trắc nghiệm thường vẫn bị trộn |
| M13 | Sửa đáp án/lưu trữ câu gốc sau khi nộp | Kết quả không đổi (snapshot) |
| M14 | Hàm chấm: `matching` chuẩn hóa hoa/thường, `short_answer` như `fill_blank`; danh sách dạng tự chấm | Khớp `questionTypes.js` |

### 6.12 Câu `essay` và chấm tay Writing (M9b)

Có trong `tests/essayGrading.test.js` (chạy cả trên bản giả lập lẫn MySQL thật), `tests/rubrics.test.js` (hàm thuần) và `tests/integration/attempts.integration.js` (đồng thời/SQL, chỉ MySQL thật). Luồng chấm Writing có trong **Postman nhóm 13** và smoke mục 11.

| # | Việc thử | Mong đợi |
|---|---|---|
| E1 | Giáo viên tạo essay (writing), không gửi `points` | 201; `points = 9`; `answerKey = null`; `rubric` 4 tiêu chí |
| E2 | Essay với `answerKey`; thiếu/0 `minWords`; `maxWords < minWords`; `responseType` sai; có `options`; client tự gửi `rubric`; kỹ năng reading; câu trắc nghiệm cho writing; học viên tạo | 422 chỉ đúng chỗ sai / 403 |
| E3 | Sửa essay: đổi nội dung/points; gửi `answerKey` thật | 200 / 422 |
| E4 | Học viên làm bài: payload có `minWords`, KHÔNG có rubric/điểm/nhận xét/giải thích | Đúng |
| E5 | Autosave essay: nhiều dòng, khoảng trắng đôi, toàn khoảng trắng, đúng 20.000 ký tự, 20.001, kiểu số | Giữ nguyên văn + `wordCount`; `null`; 200; 422; 422 |
| E6 | Nộp bài có essay có bài (`after_submit`) | Kết quả tạm: `complete=false`, `pendingCount`, `percentage=null`, essay `pending` và `score=null` |
| E7 | Essay bỏ trống (một hoặc cả hai) | 0 điểm ngay, `not_required`, không vào hàng đợi; `after_grading` mở ngay nếu không còn câu chờ |
| E8 | Hàng đợi: giáo viên lớp mình / lớp khác / Admin / Manager / học viên / ẩn danh | Thấy / rỗng / tất cả / tất cả / 403 / 401 |
| E9 | Hàng đợi: thứ tự (cũ nhất trước), phân trang, lọc `classId`/`assessmentId`, `status=graded`, tham số sai | Đúng thứ tự theo giờ nộp; 422 với tham số sai; lượt đang làm dở không có mặt |
| E10 | Đề luyện tập công khai có essay | Giáo viên không thấy và không chấm được (403); Admin chấm được |
| E11 | `GET /answers/:id`: giáo viên lớp / Admin / Manager / giáo viên lớp khác / học viên / id sai | 200 (Manager `canGrade=false`) / 403 / 403 / 404 |
| E12 | Chấm: điểm trung bình × points (9 và 18); lượt `pending` → `partial` → `graded`; kết quả `after_grading` | 6,75 và 13,5; lượt `graded` khi chấm xong hết; kết quả mở đúng lúc đó, tổng đúng |
| E13 | Chấm sai: thiếu/thừa tiêu chí, ngoài 0-9, sai bước 0,5, chuỗi; thiếu `rubricScores`; field lạ; `feedback` quá dài | 422 chỉ rõ tiêu chí; không để lại điểm nửa vời |
| E14 | Quyền chấm: Manager / giáo viên lớp khác / học viên / ẩn danh; sau khi thêm giáo viên vào lớp | 403 / 403 / 403 / 401; chấm được |
| E15 | Chấm lại (Admin sửa điểm của giáo viên), lặp lại cùng điểm | Điểm và tổng đổi đúng, không cộng dồn; idempotent; audit ghi điểm trước/sau, không ghi nhận xét |
| E16 | Nhận xét/điểm tiêu chí khi chưa công bố (`manual`); công bố; thu hồi | Không lộ; có; ẩn lại |
| E17 | Sửa/lưu trữ câu essay gốc sau khi nộp | Bài vẫn chấm theo snapshot (points, rubric), nội dung câu không đổi |
| E18 | Lượt tự chốt khi hết giờ có essay | Vào hàng đợi, chấm được |
| E19 | **Đồng thời** (MySQL thật): hai người chấm HAI câu của cùng một lượt song song (15 vòng); chấm lại song song cùng một câu; guard từ chối | Tổng luôn đủ cả hai câu, lượt luôn `completed/graded`; `previous` đúng; từ chối thì hoàn tác hoàn toàn |
| E20 | SQL hàng đợi trên MySQL thật: phạm vi lớp, thứ tự, phân trang, lọc, câu trống/lượt dở không vào, đề công khai | Đúng |
| E21 | Rubric thuần: biên 0/9, bước 0,5, đủ/thừa tiêu chí, kiểu số; công thức (6,625 → 6,63, không làm tròn về 6,5) | Đúng |

### 6.13 Speaking `file_submission` và quyền tải tệp (M9c)

Có trong `tests/speakingGrading.test.js` (chạy cả trên bản giả lập lẫn MySQL thật) và `tests/integration/attempts.integration.js` (đồng thời/SQL, chỉ MySQL thật). Speaking chưa có trong Postman/smoke (chỉ test tự động); cần tệp ghi âm thật.

| # | Việc thử | Mong đợi |
|---|---|---|
| S1 | Giáo viên tạo `file_submission` (speaking), không gửi `points` | 201; `points = 9`; mặc định `maxFiles = 1`, đủ 4 loại tệp; `answerKey = null`; rubric Speaking |
| S2 | Kỹ năng writing/reading; essay cho speaking; dạng tự chấm cho speaking; `maxFiles` 0/4; loại tệp pdf/rỗng/trùng; `maxDurationSeconds < 10`; `responseType` sai; có `minWords`/`answerKey`; học viên tạo | 422 chỉ đúng chỗ sai (thông báo nêu đúng kỹ năng) / 403 |
| S3 | Payload làm bài: có hướng dẫn tệp, `files: []`, KHÔNG có rubric/điểm/nhận xét; autosave văn bản (kể cả `null`) vào câu | Đúng; 422 |
| S4 | Gắn tệp: đúng; gắn lại; tệp thứ hai vượt `maxFiles`; câu 2 tệp; tệp dùng ở câu khác; loại tệp không được phép | 200; 200 idempotent; 409 `FILE_LIMIT_REACHED`; 200; 409 `FILE_ALREADY_USED`; 422 |
| S5 | Tệp của người khác; tệp không tồn tại; câu trắc nghiệm; câu không có; lượt của người khác; staff; ẩn danh; id sai | 404; 404; 422; 404; 404; 403; 401; 422 |
| S6 | Gỡ tệp (idempotent), gỡ tệp không có, gỡ khỏi câu trắc nghiệm; gắn lại tệp ở câu khác sau khi gỡ | 200; 200; 422; 200 |
| S7 | Sau khi nộp: gắn/gỡ tệp; xóa tệp đã gắn (`DELETE /files/:id`); xóa tệp chưa gắn | 409 `ATTEMPT_CLOSED`; 409 `FILE_IN_USE`; 204 |
| S8 | Hết giờ rồi gắn tệp | 409; lượt thành `auto_submitted` |
| S9 | Nộp có tệp (Part 1) và Part 2 trống | Chỉ Part 1 vào hàng đợi (`fileCount`, không có `wordCount`); Part 2 = 0 điểm `not_required` |
| S10 | Chấm bằng tiêu chí Writing cho câu Speaking | 422 (`Unknown criterion`) |
| S11 | Chấm Speaking: (7+6,5+6,5+7)/4 với `points` 9; hai phần (9 và 18 điểm); chấm lại bởi Admin | 6,75; tổng đúng, lượt `graded`; không cộng dồn |
| S12 | Quyền chấm: Manager / giáo viên lớp khác / học viên | 403 |
| S13 | Lượt tự chốt khi hết giờ có tệp | Vào hàng đợi, chấm được |
| S14 | Sửa/lưu trữ câu gốc sau khi bắt đầu | Luật tệp (loại, số tệp) và bài đang chấm theo snapshot |
| S15 | **Quyền tải bài nộp:** học viên đã tải / giáo viên của lớp / Admin / Manager | 200 |
| S16 | Học viên khác cùng lớp / giáo viên lớp khác / ẩn danh | 403 / 403 / 401 |
| S17 | Tệp chưa gắn vào bài nộp: giáo viên; thêm giáo viên vào lớp rồi gỡ khỏi lớp | 403; được xem rồi hết quyền ngay (cả hàng đợi) |
| S18 | **Tệp nhận xét:** đính kèm bởi giáo viên của lớp/Admin; Manager, giáo viên lớp khác, học viên; tệp người khác/purpose sai/không có; tệp thứ 4 | 200; 403; 404/422; 409 `FEEDBACK_FILE_LIMIT` |
| S19 | Học viên tải tệp nhận xét: chưa công bố / đã công bố / thu hồi / học viên khác | 403 / 200 / 403 / 403 |
| S20 | Payload làm bài và kết quả chưa công bố không có `feedbackFiles`; `files` chỉ có bài nộp của học viên | Đúng |
| S21 | **Đồng thời** (MySQL thật): 12 gắn tệp song song (tối đa 2); một tệp vào hai câu song song; gắn song song với chốt lượt (12 vòng, chèn chậm); tệp nhận xét song song (tối đa 3) | Đúng 2 tệp; đúng một nơi + `ER_DUP_ENTRY` ở `uq_attempt_file_submission_once`; chấm đúng theo việc có tệp, không lọt tệp sau chốt; đúng 3 tệp |
| S22 | SQL quyền xem tệp theo lớp trên MySQL thật; ngữ cảnh tệp nhận xét của học viên | Chỉ giáo viên được phân công; chỉ chính học viên đó |


### 6.14 Thống kê (M10)

Có trong `tests/analytics.test.js` (chạy cả trên bản giả lập lẫn MySQL thật). Có trong **Postman nhóm 14** và smoke mục 12.

| # | Việc thử | Mong đợi |
|---|---|---|
| T1 | Học viên có 2 lượt (1/7 rồi 7/7) và học viên khác 4/7 trong cùng đề; xem thống kê lớp | Lấy lượt tốt nhất: trung bình ≈ 78,6%; kỹ năng reading 11/14; theo học viên 100 và 57,1 |
| T2 | Lượt còn essay chờ chấm | `pendingGradingCount = 1`, trung bình `null`, `skills = []` (cả lớp lẫn tổng quan); chấm đủ thì mới được tính |
| T3 | Đề `manual` chưa mở công bố; sau đó `resultsReleased = true` | Dashboard: `awaitingResultCount = 1`, không có `percentage`; mở xong thì thấy điểm; staff luôn thấy điểm; không lộ đáp án |
| T4 | Học viên khác (cùng lớp, chưa làm) xem dashboard | Rỗng: không thấy dữ liệu của người khác |
| T5 | Đề `assignment` có `closesAt`: một người nộp, một người chưa; người kia bắt đầu làm; qua hạn | `submitted/notStarted` → `inProgress` → `overdue`; người đã nộp vẫn `submitted` |
| T6 | Học viên rút khỏi lớp; đề nháp | Không còn trong thống kê lớp; đề nháp không xuất hiện |
| T7 | Đề đã **lưu trữ** nhưng còn lượt làm | Rời khỏi báo cáo lớp (không còn trong bảng theo đề, không góp vào trung bình/kỹ năng) |
| T8 | Tổng quan Admin/Manager; qua 31 ngày | Người dùng theo vai trò, lớp active, lượt nộp 30 ngày (về 0 sau 31 ngày), chờ chấm, % kỹ năng |
| T9 | Phân quyền: ẩn danh; giáo viên/học viên gọi tổng quan; giáo viên lớp khác; học viên gọi thống kê lớp; staff gọi dashboard; lớp không có; id chữ | 401; 403; 403; 403; 403; 404; 422 |
| T10 | Hàm thuần: lượt tính được, hòa % lấy lượt mới, kỹ năng theo trọng số điểm, trạng thái nộp | Đúng bảng chân trị |


### 6.15 Thảo luận lớp (M11)

Có trong `tests/discussions.test.js` (cả bản giả lập lẫn MySQL thật) và `tests/integration/discussions.integration.js` (đồng thời, chỉ MySQL thật). Có trong **Postman nhóm 15** và smoke mục 13.

| # | Việc thử | Mong đợi |
|---|---|---|
| D1 | Học viên đăng bài; giáo viên và học viên trả lời; xem chi tiết/danh sách | 201; trả lời cũ nhất trước; `replyCount`, `preview`, `lastActivityAt` đúng; cờ `permissions` đúng; không lộ `email`/hash |
| D2 | Ai đọc/ai viết: Admin, Manager, giáo viên lớp, học viên ghi danh, giáo viên lớp khác, học viên đã rút, ẩn danh | đọc 200 / Manager viết 403 / lớp ngoài 403 / **bài ngoài lớp 404** / 401 |
| D3 | Sửa nội dung: tác giả; học viên khác; giáo viên; Admin; vừa sửa vừa đổi trạng thái; bài đóng | 200; 403; 403; 403; 403 và **không ghi gì**; 409 `THREAD_NOT_OPEN` |
| D4 | Đóng/mở/ẩn/hiện bài bởi moderator; học viên thử đóng; giáo viên lớp khác | đóng: đọc được nhưng trả lời 409; ẩn: học viên 404 và biến khỏi danh sách (lọc `hidden` rỗng), staff thấy; học viên 403; 404; audit ghi đúng 4 lần đổi, không chứa nội dung |
| D5 | Xóa mềm bài: tác giả, người khác, moderator, Manager; tác giả cố khôi phục | 204; 403; 204 (idempotent); 403; **404** (không tự khôi phục); dữ liệu còn, staff thấy `hidden` |
| D6 | Trả lời: ẩn/hiện, xóa mềm, trả lời của bài khác trong URL, học viên thao tác | học viên không thấy trả lời ẩn và không thấy nội dung; trả lời ẩn với học viên là 404; thuộc bài khác 404; học viên ẩn/hiện 403 |
| D7 | Thứ tự danh sách và phân trang (bài, trả lời) | trả lời mới đẩy bài lên đầu; `totalItems`/`totalPages`; `replyCount` là tổng chứ không phải của trang |
| D8 | Lớp `archived` | học viên/giáo viên 404; Admin đọc 200, viết 409 `CLASS_ARCHIVED`, ẩn bài 200 |
| D9 | Đầu vào: trống, quá dài (biên 200/5000/3000), field lạ/tệp đính kèm, PATCH rỗng, status lạ, id chữ, `pageSize` 101; HTML; emoji; tiếng Việt | 422 đúng `field`; đúng biên 201; HTML lưu **nguyên văn**; preview đúng 200 ký tự không chẻ emoji |
| D10 | (MySQL) trả lời vào bài đang bị đóng nhưng lệnh đóng chưa commit; sửa nội dung đúng lúc đóng; đóng song song 20 trả lời | không lọt vào; không ghi đè; số dòng DB = số lần báo thành công |


### 6.16 Import/Export Excel (M12)

Có trong `tests/importExport.test.js` (cả bản giả lập lẫn MySQL thật), `tests/importExportUnit.test.js` (hàm thuần) và `tests/integration/import.integration.js` (đồng thời, chỉ MySQL thật). Có trong **Postman nhóm 16** và smoke mục 14.

| # | Việc thử | Mong đợi |
|---|---|---|
| E1 | Import tệp có nhóm + 5 dạng câu | 201 `completed`; nội dung y hệt tạo thủ công qua `POST /questions`; thứ tự trong nhóm theo dòng; job và audit (không chứa nội dung) |
| E2 | Import lại cùng tệp (có sửa, có thêm dòng mới, một câu đã `archived`) | Cập nhật không tạo trùng; vị trí giữ nguyên, dòng mới nối tiếp; câu `archived` vẫn `archived` |
| E3 | Tệp có nhiều dòng sai (đáp án ngoài lựa chọn, thiếu maxWords, essay, nhóm sai kỹ năng) | 422 `IMPORT_FAILED`, lỗi đúng sheet/dòng/cột; **không lưu gì** (kể cả dòng đúng); job `failed` xem lại được |
| E4 | 250 lỗi; thiếu sheet; thiếu cột bắt buộc; cột lạ | Trả 200 lỗi đầu nhưng `errorCount` = 250; lỗi rõ ràng, không đẻ lỗi dây chuyền |
| E5 | Đụng độ: mã của người khác, đổi dạng/kỹ năng, nhóm lưu trữ/khác kỹ năng/của người khác/không tồn tại; Admin cập nhật | 422 đúng thông báo, **không dòng nào được ghi**; Admin cập nhật được, chủ sở hữu giữ nguyên |
| E6 | `dryRun` (hợp lệ, có lỗi, đụng độ trong DB) | 200, không ghi, không tạo job |
| E7 | Tệp: sai mục đích, của người khác, không tồn tại, > 5 MB, hỏng, field thừa/sai | 422 (fileId) / 404 / 404 / 413 / 422 / 422 |
| E8 | Zip bomb (80 MB giải nén), khai man kích thước | 422 trong chưa tới 2 giây, server vẫn sống |
| E9 | Ô văn bản `=HYPERLINK(...)` khi import | Lưu nguyên văn như văn bản, không tính |
| E10 | Phân quyền import/mẫu/lịch sử/xuất; ẩn danh | học viên 403; Manager chỉ xuất 200; giáo viên khác 404 với job người khác; Admin thấy tất cả; 401 |
| E11 | Tệp mẫu | Tải được, đúng loại tệp; **import nguyên trạng không lỗi** |
| E12 | Xuất câu hỏi: phạm vi theo vai trò, sheet Manual, bộ lọc, audit | Giáo viên không thấy nháp của người khác; essay ở Manual; lọc đúng; audit không chứa nội dung |
| E13 | Xuất rồi import lại; ô `= + - @` | Dấu `'` khi xuất, gỡ khi import; **không có công thức trong tệp xuất**; không thay đổi dữ liệu |
| E14 | Xuất kết quả lớp | Điểm thô/%/số lượt đúng; `Chưa làm`/`Đang làm`; giáo viên lớp khác 403; 404; 422; 401 |
| E15 | (MySQL) lỗi DB giữa lô | Hoàn tác sạch cả nhóm và các câu đã chèn |
| E16 | (MySQL) import chờ khi người khác đang đổi chủ/lưu trữ nhóm/chèn câu vào nhóm (chưa commit) | Chờ khóa rồi quyết định trên dữ liệu mới: từ chối, không ghi đè, vị trí không trùng |
| E17 | (MySQL) hai import song song cùng mã mới / cùng nhóm | Mỗi mã đúng một bản ghi; vị trí liền mạch; chỉ có thể có `IMPORT_CONFLICT` |

### 6.17 Đổi / đặt lại mật khẩu (AUTH-06)

Có trong `tests/passwordManagement.test.js` (cả bản giả lập lẫn MySQL thật) và smoke mục 9 và **Postman nhóm 11**.

| # | Việc thử | Mong đợi |
|---|---|---|
| P1 | Đổi mật khẩu đúng | 200, trả phiên mới + cookie; mật khẩu cũ 401, mật khẩu mới 200 |
| P2 | Hai thiết bị cùng đăng nhập, một bên đổi | Phiên thiết bị kia bị thu hồi (refresh 401); cookie cũ của thiết bị đổi cũng bị thu hồi; cookie mới dùng được |
| P3 | Sai mật khẩu hiện tại | **422** field `currentPassword` (không phải 401); mật khẩu không đổi |
| P4 | Mật khẩu mới trùng cũ / ngắn / > 72 byte / thiếu field / field lạ | 422 |
| P5 | Token còn hạn nhưng tài khoản vừa bị khóa | 401 |
| P6 | Audit và response | Có `user.change_password`; không có mật khẩu/hash ở bất kỳ đâu; DB chỉ giữ hash bcrypt |
| P7 | Admin đặt lại mật khẩu | 200 + mật khẩu tạm 14 ký tự, `no-store`; đăng nhập được; mật khẩu cũ và phiên cũ vô hiệu |
| P8 | Đặt lại hai lần | Hai mật khẩu khác nhau; mật khẩu tạm lần trước bị thay; người dùng đổi tiếp được |
| P9 | Đặt lại cho tài khoản đang khóa | 200 nhưng đăng nhập vẫn `ACCOUNT_LOCKED`; audit không chứa mật khẩu |
| P10 | Phân quyền đặt lại | Giáo viên/học viên 403; Admin cho chính mình 403; 404 user lạ; 422 id sai/body có field; 401 ẩn danh |
| P11 | Hàm sinh mật khẩu tạm | 300 lần: đủ hoa/thường/số, 14 ký tự, không ký tự dễ nhầm, không trùng |

### 6.18 Import học viên (M12 phần 2)

Có trong `tests/studentImport.test.js` (cả hai tầng; kể cả hai ca **đồng thời** trên MySQL) và smoke mục 14 và **Postman nhóm 17**.

| # | Việc thử | Mong đợi |
|---|---|---|
| S1 | Import 3 dòng (2 mới, 1 học viên có sẵn, mã lớp viết thường) | 201; `usersCreated 2, usersExisting 1, enrollmentsCreated 2`; mật khẩu tạm đăng nhập được; học viên có sẵn **không** đổi mật khẩu/họ tên; ghi danh đúng lớp |
| S2 | Mật khẩu tạm ở đâu | Chỉ ở response; DB chỉ hash; job/audit không có mật khẩu; audit không có email |
| S3 | Import lại cùng tệp | `usersCreated 0`, mật khẩu `null`, không ghi danh lặp, mật khẩu cũ vẫn dùng được |
| S4 | `dryRun` | 200, không tạo tài khoản/ghi danh/job, không sinh mật khẩu |
| S5 | Tệp sai (email sai, trùng, thiếu họ tên) rồi tệp sai theo DB (email giáo viên, tài khoản khóa, lớp không tồn tại) | 422 `IMPORT_FAILED` đúng dòng/cột; **không tạo gì** (kể cả dòng đúng); 2 job `failed` |
| S6 | Lớp sĩ số 2, import 3 dòng | 422 chỉ ở dòng thứ 3; không tạo gì; import đúng 2 dòng thì được |
| S7 | Lớp đã hoàn thành; học viên từng rút | 422 ở lớp hoàn thành; học viên rút được **ghi danh lại** (`reactivated`) |
| S8 | `responseFormat: "xlsx"` | 201 tệp xlsx (nosniff, no-store, `X-Import-Job-Id`); mật khẩu trong tệp đăng nhập được; tài khoản có sẵn để trống |
| S9 | Phân quyền và đầu vào | Giáo viên/Manager/học viên 403; ẩn danh 401; field lạ/`responseFormat` sai 422; tệp không tồn tại 404; sai mục đích 422 |
| S10 | Tệp mẫu | Tải được, đọc được, hợp lệ về cấu trúc; email ví dụ `@example.invalid` |
| S11 | (cả hai tầng) hai import đồng thời vào lớp 1 chỗ: tài khoản mới; và học viên có sẵn | Đúng một bên 201; bên kia 422/409; lớp không vượt sĩ số; không tài khoản mồ côi |
| S12 | Parser: thiếu sheet/cột lạ (`password`)/thiếu cột/không dòng; email trùng khác hoa-thường; phone/mã lớp sai; công thức; > 500 dòng | Báo lỗi rõ; không có đường nhập mật khẩu; đúng 500 dòng thì được |

### 6.19 Nhật ký đăng nhập, dọn tệp mồ côi

Có trong `tests/maintenance.test.js` (cả hai tầng).

| # | Việc thử | Mong đợi |
|---|---|---|
| M1 | Admin xem nhật ký của một học viên (2 lần sai, 1 đúng) | Mới nhất trước, đủ `failureReason`, lọc `success`, phân trang; không lộ mật khẩu hay email lạ |
| M2 | Giáo viên/Manager/học viên/ẩn danh; user lạ; query sai | 403 / 401 / 404 / 422 |
| M3 | Dọn tệp: tệp còn mới, tệp đang gắn bài học, tệp mồ côi, tệp import | Còn mới và đang dùng không đụng; dry-run không xóa; xóa thật cả storage lẫn DB; học viên vẫn tải được tệp bài học; chạy lại an toàn |
| M4 | Tệp đã mất nội dung trong storage; ngưỡng ngày < 1 | Vẫn đánh dấu `deleted`; ngưỡng sai bị từ chối |

### 6.20 Chọn nhiều đáp án (M9d)

Có trong `tests/multipleSelect.test.js` (cả hai tầng), smoke mục 15 và **Postman nhóm 18**.

| # | Việc thử | Mong đợi |
|---|---|---|
| D1 | Tạo câu hợp lệ (N=2/3), không gửi `points` | 201; `points` = N; `points` tùy chỉnh được giữ |
| D2 | Schema: N < 2 hoặc > 5; N ≥ số lựa chọn; < 3 lựa chọn; đáp án thừa/thiếu/trùng/ngoài danh sách; nhãn trùng; field của dạng khác (`answer`, `acceptedAnswers`, `correct`) | 422 chỉ rõ `answerKey.answers` / `content.selectCount` / `content.options` |
| D3 | Dùng cho Writing/Speaking; học viên tạo câu | 422; 403 |
| D4 | PATCH đổi `selectCount` mà không đổi đáp án | 422; đổi cả hai nhất quán thì 200 |
| D5 | Autosave `["D","B"]` | 200, lưu/trả `["B","D"]` (theo thứ tự lựa chọn) |
| D6 | Autosave chọn ít hơn N | 200 (điểm một phần) |
| D7 | Autosave chọn quá N / trùng / giá trị lạ / chuỗi / object / mảng > 10 phần tử | 422 field `answer`; câu trả lời đã lưu không đổi |
| D8 | Gửi mảng cho câu một đáp án và câu điền từ | 422 (không phải 500) |
| D9 | `[]` hoặc `null` | 200, câu trả lời bị xóa (`answer: null`) |
| D10 | Chấm: đúng cả N / đúng 1 + sai 1 / chỉ đúng 1 / toàn sai / bỏ trống / trùng giá trị / thứ tự đảo / chọn quá N (sửa tay) | trọn điểm / 1/2 điểm (không trừ) / 1/2 / 0 / 0 / 1/2 / trọn điểm / 0 |
| D11 | `points` = 3 với N=2 chọn đúng 1; `points`=1 với N=3 | 1,5 điểm; 0,33 và 0,67 (làm tròn 2 chữ số) |
| D12 | Đánh số: câu chọn nhiều N=2 rồi câu thường rồi câu N=3 | `1-2`, `3`, `4-6` ở cả bài làm lẫn kết quả |
| D13 | Kết quả sau khi nộp | `score` một phần, `isCorrect:false`, `correctAnswers`, `selectedCorrectCount`; `correctCount` chỉ đếm câu trọn điểm; không có `correctAnswer` |
| D14 | Lượt thứ hai chọn đúng hết | trọn điểm, `isCorrect:true` |
| D15 | Không lộ đáp án: payload làm bài, kết quả chưa công bố (policy manual) | không có `answers`/`correctAnswers`/`answerKey`/giải thích; có `selectCount` |
| D16 | Sửa câu gốc (đổi N và đáp án) sau khi publish | đề đã giao vẫn N cũ, vẫn chặn theo snapshot, chấm theo đáp án lúc publish |
| D17 | Đề bật `shuffleOptions` | lựa chọn câu chọn nhiều không bị trộn (và tải lại không đổi) |
| D18 | Excel: `B|D`, `b | D`, `A|C|E` với điểm `1,5`; `B` (1 nhãn), `B|Z`, `B|B`, thiếu `options` | tạo đúng; lỗi theo dòng/cột và không ghi gì; xuất ghi `B|D`; import lại không đổi |

---

## 7. Chạy bộ test tự động

Tất cả chạy trong thư mục `backend/`.

| Lệnh | Cần MySQL? | Việc làm | Kết quả mong đợi (bản hiện tại) |
|---|---|---|---|
| `npm run check` | không | kiểm tra cú pháp mọi file | `Đã kiểm tra 164 file, 0 lỗi.` |
| `npm run lint` | không | ESLint: lỗi thật (biến không khai báo/thừa...), không áp phong cách | không in gì = sạch |
| `npm test` | không | test API với repository giả lập | `# tests 300`, `# pass 300`, `# fail 0` |
| `npm run test:integration` | **có** | test trên MySQL thật | `# tests 300`, `# pass 300`, `# fail 0` |
| `npm run smoke` | có + server đang chạy | chạy luồng thật qua HTTP | `139 đạt, 0 lỗi` |
| `npm run db:setup` | có (không cần CLI `mysql`) | dựng database từ `sql/01..03`; từ chối ghi đè DB đã có bảng | `✔ Database ... sẵn sàng (27 bảng ...)` |
| `npm run files:cleanup` | có | liệt kê (dry-run) hoặc xóa (`-- --apply`) tệp mồ côi cũ hơn 7 ngày | `[dry-run] Tìm thấy N tệp mồ côi ...` |

### Chuẩn bị cho `npm run test:integration`

Test này **xóa sạch dữ liệu** nên bắt buộc dùng database riêng; script từ chối chạy nếu `DB_NAME` không chứa chữ `test`.

**macOS / Linux (bash):**
```bash
for f in 01_create_database 02_schema 03_seed_reference_data; do
  sed 's/ielts_elearning/ielts_elearning_test/g' sql/$f.sql | mysql -u root -p --default-character-set=utf8mb4
done
```
**Windows (dùng MySQL Workbench, tránh lỗi mã hóa ký tự của PowerShell):** với từng file `01`, `02`, `03` theo thứ tự: mở file → nhấn **Ctrl+H** → thay `ielts_elearning` bằng `ielts_elearning_test` (Replace All) → chạy (⚡). **Đừng lưu đè** file gốc.
Nếu dùng user `ielts_app`, cấp quyền: `GRANT ALL ON ielts_elearning_test.* TO 'ielts_app'@'localhost';`

Rồi chạy, trỏ sang database test bằng biến môi trường (không sửa `.env` chính):

**bash:** `DB_NAME=ielts_elearning_test npm run test:integration`
**PowerShell:** `$env:DB_NAME="ielts_elearning_test"; npm run test:integration`

### Cách đọc kết quả
Dòng cuối của Node test runner: `# pass N` / `# fail M`. Nếu có `not ok`, tên test ghi rõ hành vi nào sai. Chạy riêng một file để xem chi tiết: `node --test tests/files.test.js`.

---

## 8. Nạp dữ liệu câu hỏi demo

```bash
cd backend
npm run seed:demo-questions -- --dry-run        # chỉ kiểm tra, không ghi DB
npm run seed:demo-questions                     # nạp (cần Admin đã tạo ở bước 4)
```
Kết quả mong đợi: `Dữ liệu hợp lệ: 2 nhóm, 20 câu hỏi.` rồi `Xong: 2 nhóm, tạo 20 câu...`. Chạy lại lần 2 → `tạo 0 câu, cập nhật 20 câu` (không trùng).

File audio `listening-campus-services.mp3` **không đi kèm**; không có nó, nhóm Listening vẫn nạp nhưng không có audio (script in cảnh báo). Nếu bạn có file, thêm `-- --audio-dir <thư mục chứa file>`.

## 9. Xem dữ liệu câu hỏi demo bằng SQL

Dữ liệu demo nạp bằng `seed:demo-questions` nằm trong cùng các bảng mà API ngân hàng câu hỏi dùng, nên xem được cả qua API (`GET /question-groups`, `GET /questions`) lẫn trực tiếp trong MySQL:

```sql
USE ielts_elearning;

-- 2 nhóm câu hỏi (đoạn đọc / bài nghe) và số câu mỗi nhóm
SELECT g.group_id, g.external_id, s.code AS skill, g.title, g.audio_file_id IS NOT NULL AS co_audio,
       COUNT(q.question_id) AS so_cau
FROM question_groups g JOIN skills s ON s.skill_id = g.skill_id
LEFT JOIN questions q ON q.group_id = g.group_id
GROUP BY g.group_id;

-- Phần HỌC VIÊN được thấy của các câu trong nhóm 1 (không có đáp án)
SELECT group_position AS cau, question_type AS dang, content_json->>'$.prompt' AS de_bai
FROM questions WHERE group_id = 1 ORDER BY group_position;

-- Phần chỉ STAFF được thấy (đáp án, giải thích)
SELECT external_id, answer_key_json->>'$.answer' AS dap_an, answer_key_json->'$.acceptedAnswers' AS chap_nhan, explanation
FROM questions WHERE group_id = 1 ORDER BY group_position;

-- Đếm theo dạng câu hỏi (mong đợi: fill_blank 12, multiple_choice 4, true_false_not_given 4)
SELECT question_type, COUNT(*) FROM questions GROUP BY question_type;
```

---

## 10. Xử lý lỗi thường gặp

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Server không khởi động, in `Cấu hình môi trường không hợp lệ` + tên biến | Thiếu/sai biến trong `.env` | Đọc dòng báo biến nào. `JWT_ACCESS_SECRET` phải ≥ 32 ký tự |
| `ALLOWED_FILE_TYPES chứa loại chưa được hỗ trợ...` | Thêm đuôi như `html`, `svg`, `exe` | Xóa khỏi danh sách (chỉ hỗ trợ pdf, doc, docx, ppt, pptx, xls, xlsx, mp3, wav, mp4, webm) |
| `/health` trả 503, `database: "fail"` | MySQL chưa chạy hoặc sai `DB_*` | Bật MySQL; thử đăng nhập bằng đúng user/mật khẩu trong `.env` |
| Log có `ER_ACCESS_DENIED_ERROR` | Sai user/mật khẩu MySQL | Kiểm tra `DB_USER`, `DB_PASSWORD`; user tạo cho `'localhost'` còn `DB_HOST=127.0.0.1` thì thử tạo cho cả `'127.0.0.1'` |
| Log có `ER_BAD_DB_ERROR` | Chưa tạo database | Chạy lại 3 file SQL |
| Lỗi `Role 'student' not found; run sql/03_seed_reference_data.sql` | Chưa chạy file seed 03 | Chạy `03_seed_reference_data.sql` |
| `Unknown column ...` trong log | Database tạo từ SQL cũ | `DROP DATABASE ielts_elearning;` rồi chạy lại 01→03 |
| `seed:admin` báo thiếu thông tin | Thiếu `ADMIN_EMAIL`/`ADMIN_PASSWORD` (≥ 12 ký tự) | Điền trong `.env` |
| Mọi request trả `401` sau một lúc | Access token hết hạn sau 15 phút | Đăng nhập lại, hoặc `POST /auth/refresh` |
| `429 RATE_LIMITED` khi chạy test nhiều lần | Giới hạn 20 lần/15 phút/IP | Đặt `AUTH_RATE_LIMIT_MAX=200` trong `.env` (chỉ khi dev) rồi khởi động lại |
| `422` với `"courseId": "5"` | ID gửi dạng chuỗi | Gửi số: `"courseId": 5` |
| `403` khi test như Admin nhưng token là của người khác | Dùng nhầm token | Gọi `GET /auth/me` để xem token đang là ai |
| Upload báo `422` "Send exactly one file in the multipart field "file"" | Sai tên field hoặc gửi nhiều tệp | Field tệp phải tên `file`; gửi đúng 1 tệp |
| Upload trong Postman báo không tìm thấy file | Postman chưa biết thư mục chứa tệp mẫu | Làm bước 3 của Cách B (Working directory hoặc Select file) |
| Tên tệp tiếng Việt bị lỗi font | Hiếm gặp | Server đã xử lý UTF-8; kiểm tra bằng `GET /files/:id` xem `originalName` |
| `EADDRINUSE` khi chạy `npm run dev` | Cổng 4000 đang bị dùng | Đổi `PORT` trong `.env` hoặc tắt tiến trình cũ |
| Windows: lệnh `curl` báo lỗi lạ | `curl` là bí danh trong PowerShell cũ | Dùng `curl.exe` hoặc `Invoke-RestMethod` |
| Audio không phát trong thẻ `<audio>` | Dùng endpoint `/download` (cần header) | Dùng `POST /files/:id/access-url` rồi gán `url` vào thẻ |
| URL có chữ ký báo 401 sau vài phút | Hết hạn (mặc định 5 phút) | Xin URL mới; đừng lưu URL lâu dài |

## 11. Dọn dữ liệu thử

```sql
DROP DATABASE ielts_elearning;
```
rồi chạy lại 3 file SQL và `npm run seed:admin`. Tệp đã tải lên nằm ở thư mục `UPLOAD_DIR` (mặc định `backend/storage/uploads`); xóa thư mục này khi làm sạch hoàn toàn.

## 12. Những thứ chưa thử được ở milestone này

Giao diện web. (Làm bài đã thử được ở Bước 12, kết quả/lịch sử ở Bước 13, dạng câu `matching`/`short_answer` ở Bước 14, `essay` và chấm tay ở Bước 15, Speaking và tệp ở Bước 16, thống kê ở Bước 17, thảo luận lớp ở Bước 18, import/export Excel ở Bước 19; Postman (nhóm 11-17) và smoke test đã phủ mật khẩu, làm bài, kết quả, chấm Writing, thống kê, thảo luận, import/export và import học viên; Speaking và các dạng câu mới chỉ có trong test tự động.) Đây là các milestone tiếp theo.
