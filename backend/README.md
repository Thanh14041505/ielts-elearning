# Backend — IELTS E-learning API

Node.js + Express + MySQL, JavaScript thuần (CommonJS), kiến trúc modular monolith.
Đọc `../docs/PRD.md` trước khi sửa code. Comment trong code viết bằng tiếng Việt.

## Yêu cầu môi trường

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node.js | **20.11+ (LTS)**; đã chạy thử trên 22 | `engines` trong `package.json` |
| MySQL | **8.0+** | Dùng JSON, CHECK constraint, collation `utf8mb4_0900_ai_ci`. Đã chạy thử trên 8.0.46. **MariaDB không tương thích** (thiếu collation này) |

## Thử API nhanh

1. Làm theo phần cài đặt bên dưới, chạy `npm run dev`.
2. Mở **Swagger UI**: http://localhost:4000/api/v1/docs → `POST /auth/login` → copy `accessToken` → nút **Authorize** → dán token (không gõ chữ "Bearer").
3. Hoặc chạy `npm run smoke` ở terminal khác để chạy tự động cả luồng. Xem thêm `../docs/TRY_API.md`.

## Cài đặt từ đầu (thứ tự chính xác)

```bash
# 1. Tạo database (từ thư mục gốc repo)
mysql -u root -p < sql/01_create_database.sql
mysql -u root -p < sql/02_schema.sql
mysql -u root -p < sql/03_seed_reference_data.sql

# 2. (Khuyến nghị) tạo user MySQL riêng cho ứng dụng thay vì dùng root
#    CREATE USER 'ielts_app'@'localhost' IDENTIFIED BY '<mật khẩu mạnh>';
#    GRANT ALL ON ielts_elearning.* TO 'ielts_app'@'localhost';

# 3. Cài và cấu hình backend
cd backend
npm install
cp .env.example .env        # rồi sửa DB_*, JWT_ACCESS_SECRET, ADMIN_*
npm run seed:admin          # tạo Admin đầu tiên (xem bên dưới)
npm run dev                 # http://localhost:4000
```

Kiểm tra: `GET http://localhost:4000/api/v1/health` · Swagger UI: `http://localhost:4000/api/v1/docs`.

## Tạo Admin đầu tiên (an toàn)

Điền `ADMIN_EMAIL`, `ADMIN_PASSWORD` (≥ 12 ký tự), `ADMIN_FULL_NAME` trong `.env` rồi chạy `npm run seed:admin`.
Script hash mật khẩu bằng bcrypt trước khi ghi DB, chạy lại không tạo trùng. **Xóa `ADMIN_PASSWORD` khỏi `.env` sau khi xong.**
Không có mật khẩu mặc định nào trong code hoặc SQL.

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chạy với `--watch` |
| `npm start` | Chạy production |
| `npm test` | Unit/API test (không cần MySQL, dùng repository giả lập) |
| `npm run test:integration` | Test trên MySQL **thật**: repository + chạy lại bộ test API học tập với DB thật. Cần `DB_*` trỏ tới **database test riêng** (script từ chối nếu `DB_NAME` không chứa chữ "test") |
| `npm run smoke` | Smoke test end-to-end trên **server đang chạy** (26 bước: tạo dữ liệu, học, phép thử phân quyền). Cần `ADMIN_EMAIL`/`ADMIN_PASSWORD` trong `.env` |
| `npm run check` | Kiểm tra cú pháp mọi file `.js` (chưa có ESLint) |
| `npm run seed:admin` | Tạo Admin đầu tiên |
| `npm run seed:demo-questions` | Nạp ngân hàng câu hỏi demo từ `demo-data/question_bank_demo.json` (thêm `-- --dry-run` để chỉ kiểm tra, `-- --audio-dir <thư mục>` để kèm file audio). Xem `demo-data/README.md` |

Tạo database test: `sed 's/ielts_elearning/ielts_elearning_test/g' sql/0{1,2,3}_*.sql | mysql -u root -p`, rồi chạy
`DB_NAME=ielts_elearning_test npm run test:integration`.

## Cấu trúc

```text
src/
  config/        env.js (kiểm tra biến môi trường, fail-fast), db.js (pool, ép UTC)
  routes/v1/     chỉ khai báo URL + middleware
  controllers/   ánh xạ HTTP <-> service, không có logic nghiệp vụ
  services/      quy tắc nghiệp vụ, kiểm tra quyền theo tài nguyên
  repositories/  toàn bộ SQL (parameterized), ánh xạ snake_case -> camelCase
  middleware/    requestId, logger, authenticate, authorize, validate, rate limit, errorHandler
  validators/    schema Zod cho body/params/query
  modules/       files/localStorage.js (adapter lưu tệp), questionBank/ (schema theo dạng câu hỏi, serializer, import demo)
  utils/         errors, logger (che dữ liệu nhạy cảm), tokens, fileTypes, fileUrlToken, pagination, userDto
  docs/openapi.js  đặc tả OpenAPI (Swagger UI)
  container.js   nối repository -> service -> controller (composition root)
  app.js         dựng Express app (test dùng được, không cần DB)
  server.js      khởi động thật + tắt êm
scripts/         seedAdmin.js, run-tests.js, check-syntax.js
tests/           *.test.js (không cần DB) · integration/ (cần MySQL)
```

Luồng một request: `route -> validate -> authenticate -> authorize -> controller -> service -> repository`.

## Quyết định thiết kế đã chốt

- **Token:** access token là JWT HS256, sống 15 phút, gửi qua header `Authorization: Bearer`. Refresh token là chuỗi ngẫu nhiên (opaque),
  đặt trong cookie **HttpOnly**, `SameSite=Lax`, `Path=/api/v1/auth`; DB chỉ lưu **SHA-256 của token**. Vì vậy **không có `JWT_REFRESH_SECRET`**.
- **Xoay vòng refresh token:** mỗi lần refresh thu hồi token cũ và cấp token mới. Dùng lại token cũ (ngoài 10 giây ân hạn) bị coi là bị đánh cắp và thu hồi mọi phiên của user.
- **Đánh đổi:** access token stateless nên tài khoản vừa bị khóa còn dùng được token cũ tối đa 15 phút; refresh bị chặn ngay. Muốn chặn tức thì thì đổi `authenticate` sang tra DB mỗi request (tốn thêm 1 query).
- **Đăng ký công khai** luôn tạo Student; field lạ (`roleCode`, `role_id`...) bị từ chối 422 chứ không âm thầm bỏ qua.
- **Mã lỗi:** validate sai → `422 VALIDATION_ERROR`; JSON sai cú pháp → `400`; tài khoản bị khóa → `403 ACCOUNT_LOCKED`.
- **Thời gian:** DB và JS đều dùng UTC (`timezone: 'Z'` + `SET time_zone = '+00:00'`), có integration test kiểm tra.
- **bcrypt** (thư viện `bcryptjs`, thuần JS để khỏi cần build native), cost 12; mật khẩu giới hạn 72 byte vì bcrypt chỉ xét 72 byte đầu.
- **Phân quyền theo tài nguyên** nằm ở MỘT chỗ: `src/services/accessPolicy.js`. Mọi service học tập gọi `assertCan*` ở đó. Phạm vi danh sách (teacher/student) được lọc ngay trong SQL (`scopeClause` của repository), không lọc sau khi lấy dữ liệu.
- **Ghi danh** chạy trong transaction và khóa dòng lớp (`SELECT ... FOR UPDATE`) trước khi đếm sĩ số; có integration test song song 6 request vào lớp 2 chỗ. Đã kiểm tra đột biến: bỏ khóa thì test fail.
- **Tiến độ** upsert bằng một câu SQL nguyên tử: `completed` là trạng thái dính, `started_at`/`completed_at` chỉ ghi lần đầu.
- **Course vs Class:** chỉ Admin sửa khóa học/lớp; giáo viên chỉ quản lý *nội dung* (bài học, tài nguyên) của khóa học mà mình dạy ít nhất một lớp. Manager chỉ xem.
- **Chưa làm tự ghi danh** (học viên tự tham gia lớp): PRD không mô tả rõ nên ghi danh do Admin thực hiện.
- **File service:** tên lưu trên đĩa do hệ thống sinh (`files/YYYY/MM/<uuid>.<ext>`), tên client chỉ để hiển thị; `storage_key` được kiểm tra không thoát khỏi thư mục gốc.
  Loại tệp kiểm tra bằng **nội dung thật** (thư viện `file-type`, ghim `^21` để còn chạy được Node 20), không tin đuôi hay Content-Type client.
  `multer` ghi tệp xuống thư mục tạm (không giữ trong RAM) và mọi nhánh lỗi đều dọn tệp tạm; xác thực + vai trò + giới hạn tốc độ chạy TRƯỚC khi nhận byte đầu tiên.
  Thẻ `<audio>` không gửi được header Authorization nên có **URL có chữ ký sống ngắn** (khóa ký dẫn xuất riêng, kiểm tra lại quyền mỗi lần dùng).
  Lưu trữ nằm sau lớp `localStorage.js` (newKey/moveIn/remove/serve) để sau này thay bằng object storage mà không đụng logic nghiệp vụ.
- **Ngân hàng câu hỏi (nền):** JSON bên trong dùng camelCase; `content_json` chỉ chứa phần học viên được thấy, đáp án chỉ nằm trong `answer_key_json`; mọi schema `.strict()`.
  Mọi API trả câu hỏi cho học viên PHẢI đi qua `toStudentQuestion` (danh sách trắng field).
- **Health check** (`GET /api/v1/health`): chạy `SELECT 1` (timeout 3 giây) và kiểm tra thư mục upload ghi được; 200 nếu cả hai ổn, 503 nếu không. Không trả chi tiết lỗi.

## Trạng thái triển khai

| Module | Trạng thái |
|---|---|
| Nền tảng (config, lỗi, request ID, logging, health, Swagger, rate limit, helmet, CORS) | ✅ Xong |
| SQL: 27 bảng + seed tham chiếu | ✅ Xong, đã chạy thử trên MySQL 8.0.46 |
| Auth (register/login/refresh/logout/me) | ✅ Xong |
| Users + RBAC (Admin CRUD, khóa/mở, tự sửa hồ sơ, audit) | ✅ Xong |
| Courses, classes, giáo viên được phân công, ghi danh (kiểm tra sĩ số an toàn khi đồng thời) | ✅ Xong (M3) |
| Bài học, tài nguyên (link ngoài), tiến độ học, `/me/progress`, tiến độ cả lớp | ✅ Xong (M3) |
| Test "Teacher lớp A không truy cập được lớp B" | ✅ Có (`tests/learning.test.js`, chạy cả trên repository giả lập và MySQL thật) |
| File service: upload (kiểm tra nội dung thật), tải, Range, URL có chữ ký, xóa, danh sách | ✅ Xong |
| Tài nguyên bài học là tệp tải lên | ✅ Xong (cùng file service) |
| Ngân hàng câu hỏi: schema DB + validate 3 dạng (multiple_choice, true_false_not_given, fill_blank) + serializer chống lộ đáp án + import demo | ✅ Xong phần nền, **chưa có endpoint CRUD** |
| Ngân hàng câu hỏi: 4 dạng còn lại (matching, short_answer, essay, file_submission) | ⏳ Chưa có schema (cần chốt cấu trúc đáp án, xem `docs/QUESTION_BANK_DESIGN.md`) |
| Thống kê, thảo luận, import/export XLSX | ⏳ Chưa làm |
| API ngân hàng câu hỏi, đề thi/snapshot, attempt, chấm điểm | ⏳ Chưa làm |
| Frontend scaffold | ⏳ Chưa làm |

Chưa có endpoint "giả": những gì chưa làm thì chưa có route và chưa nằm trong OpenAPI.

## Lưu ý đã biết

- `registration.enabled` trong `system_settings` mới được seed, **backend chưa đọc** nó; đăng ký công khai luôn bật.
- **Chưa quét virus/macro** trong tệp tải lên (chỉ kiểm tra loại tệp bằng nội dung). Chưa có hạn mức dung lượng theo người dùng, chỉ có giới hạn mỗi tệp + rate limit theo IP.
- Tệp lưu trên đĩa cục bộ: nhớ sao lưu `UPLOAD_DIR` cùng với database; không commit thư mục này (đã có trong `.gitignore`).
- Chưa có ESLint; `npm run check` chỉ bắt lỗi cú pháp.
- Rate limit đếm trong bộ nhớ tiến trình (đủ cho một instance); nhiều instance cần store dùng chung (vd Redis).
