# Hướng dẫn dùng và kiểm thử API (milestone hiện tại)

Tài liệu này đi từng bước: cài đặt, chạy server, thử API bằng 4 cách, JSON mẫu cho từng endpoint, bảng test case,
cách chạy test tự động, và xử lý lỗi thường gặp.

> **Phạm vi hiện tại:** đăng nhập/phân quyền, người dùng, khóa học, lớp, phân công giáo viên, ghi danh, bài học, tiến độ học, và tệp (upload/tải/phát audio).
> **Chưa có API:** ngân hàng câu hỏi (mới có dữ liệu demo trong DB), đề thi, làm bài, chấm điểm, thống kê, thảo luận, import/export Excel.
> Mục 9 hướng dẫn xem dữ liệu câu hỏi demo bằng SQL.

> **Về môi trường đã kiểm chứng:** mọi lệnh và bộ test dưới đây mình đã chạy thật trên Linux với Node 22 và MySQL 8.0.46.
> Các lệnh PowerShell cho Windows là cú pháp chuẩn nhưng **mình chưa chạy trên máy Windows**; nếu có lệnh nào lỗi, hãy báo lại.
> Postman collection đã được chạy tự động bằng Newman (công cụ dòng lệnh của Postman), chưa chạy qua giao diện Postman Desktop.

---

## 1. Chuẩn bị

| Cần có | Phiên bản | Kiểm tra |
|---|---|---|
| Node.js | **20.11 trở lên** (đã thử 22) | `node -v` |
| MySQL | **8.0 trở lên** (MariaDB chưa được kiểm chứng) | `mysql --version` |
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

### Cách B: Postman collection (tự chạy 80 request, 120 kiểm tra)

1. Postman → **Import** → chọn 2 file trong `docs/postman/`:
   - `ielts-api.postman_collection.json`
   - `ielts-local.postman_environment.json`
2. Góc phải trên chọn môi trường **IELTS local**. Bấm biểu tượng mắt (👁) → **Edit** môi trường, sửa:
   - `adminEmail`, `adminPassword`: đúng tài khoản Admin ở bước 4 (mặc định file ghi `DOI-MAT-KHAU-ADMIN-CUA-BAN` để nhắc bạn đổi).
   - Nếu server không chạy ở cổng 4000: sửa `baseUrl` và `origin`.
3. **Cho Postman đọc được các tệp mẫu để upload** (các request ở nhóm 6 và 1 request ở nhóm 7). Chọn một trong hai:
   - Postman → **Settings → General → Working directory** → chọn thư mục `docs/postman` (chứa thư mục `samples/`); hoặc
   - Mở từng request upload, ở dòng `file` bấm **Select file** và chọn lại tệp trong `docs/postman/samples/`.
4. Chuột phải vào collection → **Run collection** → **Run**. Chạy **toàn bộ theo thứ tự** (các request lưu ID/token cho request sau).
5. Kết quả mong đợi: **tất cả xanh, 0 failed**. Mỗi request có tab **Test Results** nói rõ kiểm tra gì.

Chạy bằng dòng lệnh (không cần mở Postman), từ thư mục `docs/postman`:
```bash
npx newman run ielts-api.postman_collection.json -e ielts-local.postman_environment.json \
  --env-var adminPassword="Mat-khau-admin-cua-ban-2026" --working-dir .
```
Kết quả mong đợi cuối báo cáo: `requests 80`, `assertions 120`, cột failed toàn `0`.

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

Mỗi lần chạy tạo dữ liệu mới với hậu tố ngẫu nhiên (`runId`) nên chạy lại nhiều lần không bị trùng.

### Cách C: Smoke test bằng một lệnh

Server đang chạy ở terminal khác, rồi:
```bash
cd backend
npm run smoke
```
Cần `ADMIN_EMAIL` và `ADMIN_PASSWORD` trong `.env` (đọc từ đó). Kết quả mong đợi: `Kết quả: 43 đạt, 0 lỗi.`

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

---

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

---

## 7. Chạy bộ test tự động

Tất cả chạy trong thư mục `backend/`.

| Lệnh | Cần MySQL? | Việc làm | Kết quả mong đợi (bản hiện tại) |
|---|---|---|---|
| `npm run check` | không | kiểm tra cú pháp mọi file | `Đã kiểm tra 86 file, 0 lỗi.` |
| `npm test` | không | test API với repository giả lập | `# tests 94`, `# pass 94`, `# fail 0` |
| `npm run test:integration` | **có** | test trên MySQL thật | `# tests 64`, `# pass 64`, `# fail 0` |
| `npm run smoke` | có + server đang chạy | chạy luồng thật qua HTTP | `43 đạt, 0 lỗi` |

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

Ngân hàng câu hỏi **chưa có endpoint**, nên xem trực tiếp trong MySQL:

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

Ngân hàng câu hỏi (tạo/sửa câu hỏi qua API), đề thi, làm bài có thời gian, nộp bài, chấm điểm tự động/thủ công, thống kê tổng quan, thảo luận lớp, import/export Excel, giao diện web. Đây là các milestone tiếp theo.
