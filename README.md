# IELTS E-learning — Project Handoff README

Tài liệu này dành cho cả thành viên phát triển và AI coding assistant được thành viên đó sử dụng. Hãy đọc `docs/PRD.md` trước khi chỉnh sửa code.

## 1. Tóm tắt dự án

Website học và thi thử IELTS với bốn vai trò: **Admin, Cán bộ quản lý, Giáo viên, Học viên**. Phạm vi gồm khóa học/lớp học, bài học và tài liệu, ngân hàng câu hỏi, luyện tập/thi thử bốn kỹ năng, tự chấm Listening/Reading, giáo viên chấm Writing/Speaking, lịch sử kết quả và theo dõi tiến độ.

## 1.1 Cách dùng bộ tài liệu này

- **Gửi Claude code backend:** mở repository/project folder, cung cấp quyền đọc các file này, yêu cầu Claude đọc `CLAUDE_PROMPT.md` và `docs/PRD.md` trước khi sửa code. Để Claude triển khai theo từng milestone và commit/diff rõ ràng nếu workflow nhóm có Git.
- **Bàn giao cho teammate làm frontend:** chia sẻ repository cùng `README.md`, `docs/PRD.md` và `docs/API_CONTRACT.md`; yêu cầu AI của teammate đọc cả ba file trước khi tạo page hoặc gọi API.
- **Trạng thái hiện tại (cập nhật 05/12/2026):** **backend đã hoàn thiện theo PRD v2.6**: SQL (3 file + 1 migration M9d), Auth (kể cả đổi/đặt lại mật khẩu), Users/RBAC, khóa học/lớp/ghi danh/bài học/tiến độ, file service, ngân hàng câu hỏi (8 dạng, gồm chọn nhiều đáp án), đề thi + snapshot, làm bài có thời gian, tự chấm, chấm tay Writing/Speaking theo rubric, thống kê, thảo luận lớp, import/export Excel (câu hỏi và học viên). **Frontend (React + Vite) đã có bản dựng** cho 4 vai trò nhưng 6 module (câu hỏi, đề thi, làm bài, chấm bài, thống kê, thảo luận) mặc định còn chạy bằng dữ liệu mô phỏng; chỗ FE gọi lệch backend được liệt kê ở `docs/FE_HANDOFF_ATTEMPT.md` mục 17. **Còn dở:** một số mục P2 (xem `docs/PRD.md`). Bảng trạng thái chi tiết và hướng dẫn chạy ở `backend/README.md`, `docs/HUONG_DAN_SU_DUNG_API.md`.

## 2. Công nghệ và kiến trúc

- Frontend: React + Vite + JavaScript.
- Backend: Node.js LTS + Express + JavaScript.
- Database: MySQL (dùng `utf8mb4`).
- Kết nối DB: `mysql2/promise`, connection pool, parameterized SQL.
- API: REST JSON, version prefix `/api/v1`.
- Kiến trúc: modular monolith; phân lớp route/controller/service/repository.
- File: metadata lưu ở MySQL; file nhị phân lưu local trong môi trường phát triển thông qua service có thể thay storage backend.

Không dùng microservices ở phiên bản đầu. Ưu tiên chạy được luồng end-to-end hơn là thêm công nghệ không cần thiết.

## 3. Tài liệu chính

- `docs/HUONG_DAN_SU_DUNG_API.md` — **hướng dẫn từng bước cài đặt, chạy, thử API (Swagger/Postman/curl), JSON mẫu và bảng test case**.
- `docs/postman/` — Postman collection (280 request, 411 kiểm tra tự động; phủ M1-M12 + M9d + đổi mật khẩu + import học viên; đã chạy bằng Newman, chạy lại nhiều lần được), environment và tệp mẫu để upload.
- `docs/PRD.md` — yêu cầu sản phẩm, vai trò, workflow, quy tắc nghiệp vụ, mô hình dữ liệu và tiêu chí nghiệm thu.
- `CLAUDE_PROMPT.md` — prompt gửi Claude cùng PRD để triển khai code.
- `docs/API_CONTRACT.md` — contract API dùng chung giữa FE và BE; cần được giữ đồng bộ với Swagger/OpenAPI của backend.
- `docs/FE_HANDOFF_ATTEMPT.md` — **dành cho FE:** checklist việc cần làm cho màn hình làm bài (M7), JSON mẫu thật, cách xử lý hết giờ/autosave, bảng mã lỗi.
- `sql/01_create_database.sql` — tạo database.
- `sql/02_schema.sql` — tạo bảng, khóa và index.
- `sql/03_seed_reference_data.sql` — seed roles, IELTS skills, topic/settings cơ bản.

## 4. Tạo database bằng MySQL

Dùng **MySQL 8.0+** (khuyến nghị; đã chạy thử trên 8.0.46). MariaDB 10.11 cũng đã chạy thử đạt 300/300 test (xem `backend/README.md`). Chạy các script theo đúng thứ tự, từ thư mục gốc repository:

Chạy ở thư mục gốc repository (mỗi lệnh hỏi mật khẩu root MySQL). Dùng `source` để chính `mysql` đọc file; cách này chạy được cả trên Windows PowerShell và giữ đúng ký tự tiếng Việt:

```
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/01_create_database.sql"
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/02_schema.sql"
mysql -u root -p --default-character-set=utf8mb4 -e "source sql/03_seed_reference_data.sql"
```

Hoặc mở từng file trong MySQL Workbench rồi chạy theo thứ tự `01` → `02` → `03`. Nếu đổi database name, cập nhật đồng thời script, `.env` và README.

### Kiểm tra nhanh

```sql
USE ielts_elearning;
SHOW TABLES;
SELECT code, name FROM roles ORDER BY role_id;
SELECT code, name FROM skills ORDER BY skill_id;
```

Các SQL script khởi tạo schema/reference data, không tự tạo tài khoản Admin có mật khẩu mặc định. Sau khi backend được triển khai, tạo Admin đầu tiên bằng CLI seed script đọc thông tin từ environment và hash mật khẩu.

## 5. Biến môi trường

Backend cần có `backend/.env` tạo từ `backend/.env.example`. Frontend dùng `frontend/.env` tạo từ `frontend/.env.example`.

Các cấu hình thường dùng:

- `PORT`: cổng API, mặc định có thể là `4000`.
- `CLIENT_ORIGIN`: origin của React dev server, thường `http://localhost:5173`.
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
- `JWT_ACCESS_SECRET` (tối thiểu 32 ký tự). Không có `JWT_REFRESH_SECRET`: refresh token là chuỗi ngẫu nhiên lưu dạng hash trong DB (xem `backend/README.md`).
- `COOKIE_SECURE`: `false` ở local HTTP, bật `true` khi chạy HTTPS production.
- `UPLOAD_DIR`, `MAX_UPLOAD_SIZE_MB`, `ALLOWED_FILE_TYPES`.

Không commit `.env` vào Git. Giá trị trong `.env.example` phải là placeholder, không phải secret dùng thật. Dùng secret ngẫu nhiên đủ dài cho JWT.

## 6. Cách chạy dự án

Các lệnh chính xác phải được giữ đồng bộ với `package.json` mà backend/frontend cung cấp. Mẫu cấu hình dự kiến:

### Backend

```bash
cd backend
npm install
cp .env.example .env
# Điền thông tin kết nối MySQL và secrets vào .env
npm run dev
```

Kiểm tra health endpoint (đường dẫn chính xác sẽ được xác nhận trong API docs), ví dụ:

```text
GET http://localhost:4000/api/v1/health
```

### Tạo Admin đầu tiên

```bash
cd backend
# Điền ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_FULL_NAME theo hướng dẫn trong .env.example
npm run seed:admin
```

Lệnh này cần hash mật khẩu trước khi ghi database. Không dùng một password mặc định cố định cho mọi môi trường.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Vite thường phục vụ trang ở `http://localhost:5173`. Frontend cần cấu hình API base URL thay vì hard-code nhiều địa chỉ trong code.

## 7. Cấu trúc thư mục dự kiến

```text
.
├── README.md
├── CLAUDE_PROMPT.md
├── docs/
│   ├── PRD.md
│   ├── API_CONTRACT.md
│   └── architecture.md
├── sql/
│   ├── 01_create_database.sql
│   ├── 02_schema.sql
│   └── 03_seed_reference_data.sql
├── backend/
│   ├── src/ (routes, controllers, services, repositories, middleware, validators)
│   ├── scripts/seedAdmin.js
│   ├── tests/
│   └── .env.example
└── frontend/
    ├── src/ (api, app, components, features, layouts, pages)
    └── .env.example
```

Nếu Claude tạo cấu trúc khác, cần cập nhật README để đúng với repository thực tế. Không giữ tài liệu nói có feature/command mà chưa được code.

## 8. Quy ước FE/BE để làm song song

1. Backend công bố API contract/OpenAPI và giữ naming nhất quán.
2. Frontend chỉ gọi API qua một API client chung; không viết fetch rải rác ở mỗi component.
3. Lỗi API sử dụng một envelope nhất quán và FE hiển thị message thân thiện.
4. Không tin role, user ID, điểm số hay deadline do client tự gửi mà chưa xác minh ở server.
5. Khi API thay đổi, cập nhật `docs/API_CONTRACT.md` và thông báo cho teammate; không tự đổi field name trong im lặng.
6. Các trang scaffold chưa triển khai logic phải được đánh dấu `TODO/placeholder` rõ ràng.

## 9. Bảo mật và quy tắc dữ liệu cần giữ

- Đăng ký công khai chỉ được tạo học viên.
- Teacher chỉ truy cập lớp được phân công; Student chỉ truy cập dữ liệu của bản thân và lớp đã ghi danh.
- Không trả answer key/rubric trước thời điểm cho phép.
- Server là nguồn chuẩn của deadline bài thi; frontend countdown chỉ để hiển thị.
- Upload/download luôn kiểm tra file type, size và authorization.
- Dùng prepared statements, validate input và không log secret/token/password.
- Không xóa cứng lịch sử thi đã nộp/chấm chỉ vì câu hỏi hoặc lớp được archive.
- Không dùng AI placeholder hoặc bảng đổi band chưa xác minh rồi trình bày như tính năng thật.

## 10. Kiểm thử trước khi merge

- Chạy test/unit/integration tests của backend.
- Thử Student gọi Admin API (phải bị từ chối).
- Thử Teacher của lớp A truy cập lớp B (phải bị từ chối).
- Kiểm tra autosave/submit có thể retry và không tạo attempt/result trùng.
- Kiểm tra deadline hết hạn và câu trả lời không bị sửa sau khi submit.
- Kiểm tra API học viên không trả đáp án/rubric riêng tư.
- Kiểm tra upload file quá dung lượng/không nằm trong allowlist.
- Chạy thử 3 SQL scripts trên database trống.
- Chạy thử frontend và xác nhận API base URL đúng.

## 11. Phân chia công việc gợi ý

**Người phụ trách BE/Database:** schema, SQL scripts, auth/RBAC, REST API, assessment engine, auto-grading, manual grading, file service, analytics, API docs/tests.

**Người phụ trách FE:** React layouts/pages/forms, state và route guard phía UI, timer hiển thị, answer autosave qua API client, dashboard, test/manual interactions. FE không được là nơi duy nhất thực hiện kiểm tra quyền hoặc deadline.

**Cả hai:** review API contract, chuẩn bị demo data, tích hợp theo từng module, regression test và chuẩn bị kịch bản bảo vệ.

## Tích hợp FE ↔ BE

FE mặc định gọi API thật của backend qua lớp adapter `frontend/src/api/real/`. Cách chạy, phạm vi đã kiểm chứng và danh sách việc còn thiếu: **`docs/FE_BE_INTEGRATION.md`**.
