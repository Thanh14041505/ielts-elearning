# Backend — IELTS E-learning API

Node.js + Express + MySQL, JavaScript thuần (CommonJS), kiến trúc modular monolith.
Đọc `../docs/PRD.md` trước khi sửa code. Comment trong code viết bằng tiếng Việt.

## Yêu cầu môi trường

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node.js | **20.11+ (LTS)**; đã chạy thử trên 22 | `engines` trong `package.json` |
| MySQL | **8.0+** (khuyến nghị) | Dùng JSON, CHECK constraint. Đã chạy thử trên 8.0.46 (300/300 test). **MariaDB 10.11 cũng đã chạy thử 300/300 test** (mã SQL được viết dùng chung được cả hai: `LOCK IN SHARE MODE`, `VALUES(col)`, không dùng `FOR UPDATE OF`/`CAST(... AS JSON)`); khi thêm câu SQL mới hãy giữ tính tương thích này. Script thử: `scripts/dev/with-mariadb.sh` |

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

## Nâng cấp DB có sẵn sau review

Nếu frontend nhận HTTP 500 và backend ghi `Unknown column 'u.date_of_birth'`, chạy migration D1 cho database mà backend đang kết nối. Từ thư mục `backend`, dùng tên ghi trong `DB_NAME` của `.env`. Dừng backend và sao lưu DB trước lệnh có `--apply`.

```powershell
npm run db:migrate:profile -- ielts_elearning
npm run db:migrate:profile -- ielts_elearning --apply
npm run dev
```

Lệnh đầu đọc schema để kiểm tra. Lệnh thứ hai dùng `sql/05_migration_post_review_user_profile.sql` để thêm đúng hai cột nullable. Sau khi script báo database sẵn sàng, đăng nhập lại bằng tài khoản hiện có. Xem [preflight và giới hạn D1](../docs/POST_REVIEW_ENHANCEMENTS.md#migration-d1).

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
| `npm run smoke` | Smoke test end-to-end trên **server đang chạy** (155 kiểm tra: tạo dữ liệu, học, tệp, ngân hàng câu hỏi, đề thi, **đổi/đặt lại mật khẩu, làm bài, chấm Writing, thống kê, thảo luận, import/export Excel, import học viên**, phép thử phân quyền). Cần `ADMIN_EMAIL`/`ADMIN_PASSWORD` trong `.env` |
| `npm run check` | Kiểm tra cú pháp mọi file `.js` |
| `npm run lint` | ESLint 9 (cấu hình `eslint.config.js`): bắt lỗi thật (biến không khai báo/thừa...), không áp phong cách |
| `npm run db:setup` | Dựng database từ `sql/01..03` **không cần CLI `mysql`** (tiện trên Windows). Từ chối nếu DB đã có bảng; `-- --with-test` dựng thêm `<DB_NAME>_test`; `-- --drop` xóa và dựng lại (chỉ DB có chữ `test`, trừ khi `ALLOW_DROP=1`) |
| `npm run db:migrate:profile -- <DB_NAME> [--apply]` | Kiểm tra schema hồ sơ trên DB được chỉ định. `--apply` chạy migration D1 khi cả hai cột còn thiếu. Dùng cùng kết nối với backend. |
| `npm run files:cleanup` | Dọn **tệp mồ côi** (không gắn vào bài học/nhóm câu hỏi/bài nộp, cũ hơn 7 ngày). Mặc định chỉ liệt kê (dry-run); `-- --apply` để xóa thật, `-- --days N` đổi ngưỡng |
| `REBUILD=1 bash scripts/dev/with-mysql.sh npm run test:integration` | Bật MySQL trong CÙNG lệnh, dựng lại DB từ `sql/01..03` rồi chạy lệnh con (dùng cho mọi lệnh cần MySQL thật; `REBUILD=1` bắt buộc sau mỗi lần sửa schema, phải đặt TRƯỚC `bash`) |
| `python3 scripts/dev/mutate.py "M9c:"` | **Kiểm tra đột biến**: cố ý phá từng kiểm soát rồi xem test có bắt không (`MODE=mem|db` để chọn nhóm; `--check` quét file còn dính đột biến sau khi bị ngắt giữa chừng). Xem đầu file để biết cách thêm đột biến |
| `npm run attempts:finalize` | Quét và **chốt** các lượt làm bài đã quá hạn mà không ai chạm tới (đặt cron / Task Scheduler mỗi 1–5 phút). Không bắt buộc cho tính đúng đắn (lượt quá hạn cũng được chốt ngay khi có request chạm tới) nhưng giúp trạng thái/thống kê không bị treo ở `in_progress`. Chạy thừa hoặc song song vẫn an toàn |
| `npm run seed:admin` | Tạo Admin đầu tiên |
| `npm run seed:demo-questions` | Nạp ngân hàng câu hỏi demo từ `demo-data/question_bank_demo.json` (thêm `-- --dry-run` để chỉ kiểm tra, `-- --audio-dir <thư mục>` để kèm file audio). Xem `demo-data/README.md` |
| `npm run seed:demo-classroom` | Dựng lớp demo hoàn chỉnh qua API của server ĐANG CHẠY: giáo viên, 3 học viên, khóa học + bài học, lớp, đề 4 kỹ năng đã publish và 1 bài làm mẫu chờ chấm. Cần `ADMIN_EMAIL`/`ADMIN_PASSWORD` (và `DEMO_PASSWORD`, bỏ trống thì sinh ngẫu nhiên và in một lần); chạy `seed:demo-questions` trước. Chạy lại không tạo trùng. |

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
  modules/       files/localStorage.js (adapter lưu tệp), questionBank/ (schema theo dạng câu hỏi, serializer, import demo), importExport/ (safeXlsx: đọc xlsx chống zip bomb; questionExcel: cột + phân tích + lỗi theo dòng; importPlan: quyết định import; excelBuilders: tệp mẫu/xuất + chống chèn công thức)
  utils/         errors, logger (che dữ liệu nhạy cảm), tokens, fileTypes, fileUrlToken, pagination, userDto
  docs/openapi.js  đặc tả OpenAPI (Swagger UI)
  container.js   nối repository -> service -> controller (composition root)
  app.js         dựng Express app (test dùng được, không cần DB)
  server.js      khởi động thật + tắt êm
scripts/         seedAdmin.js, dbSetup.js, cleanupOrphanFiles.js, finalizeExpiredAttempts.js, run-tests.js, check-syntax.js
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
- **Ngân hàng câu hỏi (quyền):** Admin toàn quyền; Manager chỉ đọc (kể cả đáp án); Teacher tạo mới, thấy mục đã publish của mọi người và mục của chính mình, **chỉ sửa mục do mình tạo**; Học viên bị chặn hoàn toàn (dữ liệu chứa đáp án).
  Phạm vi nhìn thấy được lọc ngay trong SQL. Không có DELETE: lưu trữ bằng `status: "archived"` để giữ lịch sử. `skillCode` và `type` của câu hỏi không đổi được; khi sửa `content`/`answerKey` thì bản gộp được kiểm tra lại.
  Câu `listening`/`reading` mới dùng được 5 dạng chấm tự động, câu `writing` dùng `essay` và câu `speaking` dùng `file_submission` (giáo viên chấm); nhóm chỉ nhận câu cùng kỹ năng; audio chỉ cho nhóm listening và phải là tệp của chính mình (Admin: bất kỳ).
- **Ngân hàng câu hỏi (nền):** JSON bên trong dùng camelCase; `content_json` chỉ chứa phần học viên được thấy, đáp án chỉ nằm trong `answer_key_json`; mọi schema `.strict()`.
  Mọi API trả câu hỏi cho học viên PHẢI đi qua `toStudentQuestion` (danh sách trắng field).
- **Đề thi (quyền):** giáo viên chỉ tạo/sửa/publish đề cho lớp mình dạy; Manager chỉ đọc; học viên chỉ thấy **thông tin** đề đã publish của lớp mình (hoặc đề công khai), qua serializer riêng (`modules/assessment/serializers.js`), không có câu hỏi/đáp án. `availability` do server tính.
- **Đề thi (snapshot):** publish chạy trong MỘT transaction: khóa độc quyền dòng đề + khóa chia sẻ câu hỏi nguồn, kiểm tra, rồi sao chép nội dung/đáp án/rubric/điểm/đoạn đọc vào `assessment_questions` bằng một câu `UPDATE ... JOIN`. Sửa cấu trúc đề nháp giữ khóa chia sẻ cùng dòng đề nên không chen vào giữa lúc publish. Đề đã publish chỉ đọc từ snapshot.
  Có test đồng thời trên MySQL thật (publish song song với thêm câu, hai publish cùng lúc, publish song song với sửa câu gốc). Chi tiết: `docs/ASSESSMENT_DESIGN.md`.
- **Làm bài (M7):** mọi mốc thời gian do server quyết định (`deadline = min(bắt đầu + thời lượng, closesAt)`); mỗi học viên tối đa một lượt `in_progress` mỗi đề (ràng buộc UNIQUE qua cột sinh `open_flag`, và `start` tuần tự hóa theo học viên bằng khóa dòng `users`);
  autosave là UPSERT, nộp/chốt idempotent. Mọi thao tác ghi trên một lượt khóa dòng `assessment_attempts` (`FOR UPDATE`) và nhận quyết định nghiệp vụ dưới dạng hàm (`guard`/`decide`) chạy **trong transaction**, nên nộp và autosave song song luôn nhất quán.
  Ân hạn `ATTEMPT_AUTOSAVE_GRACE_SECONDS` (mặc định 5s, đọc từ `.env`, **không** từ `system_settings`); hết hạn thì chốt `auto_submitted` với `submitted_at = deadline_at` (khi có request chạm tới hoặc bằng `npm run attempts:finalize`).
  Thứ tự trộn dẫn xuất từ `shuffle_seed` của lượt (`modules/attempt/ordering.js`), không lưu thứ tự riêng. Payload học viên đi qua `modules/attempt/attemptView.js` (danh sách trắng, đọc từ snapshot, không đáp án).
  Audio bài nghe: học viên có lượt làm của đề chứa audio được phát (`fileService.canAccess`). Đồng hồ giả (`clock`) dùng trong test; mọi mốc thời gian được cắt về giây vì cột `DATETIME` làm tròn mili-giây.
- **Chấm tay Writing (M9b):** câu `essay` (giáo viên chấm theo rubric 4 tiêu chí IELTS, 0-9 bước 0,5; điểm câu = trung bình / 9 × `points`, không làm tròn kiểu band). Hàng đợi `GET /grading/queue` (teacher: lớp mình; Admin/Manager: tất cả), `GET /answers/:id`, `PATCH /answers/:id/grade` (Admin + giáo viên của lớp; Manager chỉ xem). Chấm trong `gradingRepository.saveGrade` **cùng transaction** tính lại điểm lượt (`pending` → `partial` → `completed`, lượt thành `graded`).
  **Bài học đã trả giá:** sau khi khóa dòng, mọi lần đọc trong transaction phải là đọc có khóa (`FOR UPDATE`): MySQL REPEATABLE READ khiến đọc thường vẫn thấy "ảnh chụp" cũ và làm mất điểm khi hai giáo viên chấm song song (lỗi do test MySQL thật bắt được; xem `docs/ASSESSMENT_DESIGN.md`). Rubric do server gắn vào câu, được sao vào snapshot lúc publish; nhận xét/điểm tiêu chí chỉ hiện khi kết quả đã công bố.
- **Speaking (M9c):** câu `file_submission` (nộp tệp mp3/wav/mp4/webm, mặc định 1 tệp). Tải lên (`POST /files`, `purpose=submission`) và gắn vào câu (`PUT /attempts/:id/answers/:aqId/files/:fileId`) là **hai bước riêng** để tải tệp lớn không giữ khóa của lượt; gắn/gỡ theo đúng khuôn autosave (khóa dòng lượt, `guard` trong transaction, đọc có khóa). Lúc chốt, `finalize` **đếm tệp trong transaction chốt** rồi mới chấm (có tệp: chờ giáo viên; không: 0 điểm).
  **Quyền tải tệp** (`fileService.canAccess`): bài nộp tải được bởi người tải, giáo viên phụ trách lớp của đề (lọc theo `class_teachers` ngay trong SQL), Admin, Manager; tệp nhận xét của giáo viên thì học viên chỉ tải được khi kết quả đã công bố (dùng chính `resultReleaseState`). Cột sinh `submission_file_id` + `UNIQUE` ở `attempt_files` chặn dùng lại một tệp bài nộp cho nhiều câu. Thời lượng ghi âm chỉ là hướng dẫn (server không đo được); tệp không tự xóa (đã chốt), tệp đang dùng không xóa được (409 `FILE_IN_USE`).
- **Dạng câu hỏi (M9a):** `matching` (mỗi mục ghép là một câu riêng, danh sách tiêu đề cố định không trộn) và `short_answer` (như `fill_blank` nhưng không có ô trống) được thêm bằng cách **tái dùng** cơ chế đã có. Định nghĩa "dạng nào thuộc họ nào" nằm ở một nơi: `src/modules/questionBank/questionTypes.js` (họ *chọn đáp án* và họ *gõ chữ*); schema, kiểm tra câu trả lời lúc autosave, hàm chấm, trộn lựa chọn và màn hình kết quả đều đọc từ đó, nên thêm dạng mới sau này chỉ cần sửa ở đó.
- **Tự chấm và kết quả (M8):** hàm chấm thuần `modules/grading/autoGrade.js` (`normalized_exact`: NFC, bỏ khoảng trắng thừa, không phân biệt hoa/thường, giữ dấu câu/dấu tiếng Việt; đúng = trọn điểm, sai/bỏ trống = 0) chạy **trong transaction chốt lượt** (`attemptRepo.finalize(attemptId, decide, grade)`), nên không có lượt đã nộp mà thiếu điểm và nộp/quét song song chỉ chấm một lần.
  Công bố theo `releasePolicy` ở `modules/attempt/release.js` (hàm thuần, fail-closed; `after_close` không có `closesAt` thì không tự mở; `resultsReleased=true` mở sớm cho mọi chính sách). Chưa công bố thì `GET /attempts/:id/result` chỉ trả trạng thái. Kết quả đọc từ snapshot nên bất biến khi sửa câu gốc. Không quy đổi band.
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
| Ngân hàng câu hỏi: kỹ năng, chủ đề, nhóm câu hỏi (đoạn đọc/audio), câu hỏi 7 dạng (multiple_choice, true_false_not_given, fill_blank, matching, short_answer, essay, file_submission), lọc/tìm kiếm/phân trang, lưu trữ, quyền sở hữu | ✅ Xong (API + test) |
| Ngân hàng câu hỏi: trắc nghiệm nhiều đáp án `multiple_select` (chọn N đáp án, điểm một phần, không trừ điểm sai, chiếm N số câu) | ✅ Xong (M9d). **Đổi schema:** ENUM `question_type`; DB cũ chạy `sql/04_migration_m9d_multiple_select.sql` |
| Thống kê (M10): tổng quan Admin/Manager, thống kê lớp, dashboard học viên, tình trạng nộp bài tập | ✅ Xong (API + test hai tầng + kiểm tra đột biến). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 13** |
| Thảo luận lớp (M11): đăng bài/trả lời, sửa (tác giả), đóng/ẩn/mở lại (Admin + giáo viên của lớp), xóa mềm; văn bản thuần | ✅ Xong (API + test hai tầng + test đồng thời MySQL + kiểm tra đột biến). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 14** |
| Import/Export Excel (M12 phần 1): import câu hỏi (kiểm tra toàn bộ trước khi ghi, một transaction, chống zip bomb), tệp mẫu, xuất câu hỏi, xuất kết quả lớp | ✅ Xong (API + test hai tầng + test đồng thời MySQL + kiểm tra đột biến). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 15** |
| Đổi mật khẩu `POST /auth/change-password`, Admin đặt lại `POST /users/:id/reset-password` (AUTH-06) | ✅ Xong (thu hồi phiên cũ, mật khẩu tạm trả một lần) |
| Import học viên từ Excel (M12 phần 2): `POST /users/import`, tệp mẫu, ghi danh luôn, mật khẩu tạm một lần | ✅ Xong (chỉ Admin; tất cả-hoặc-không-gì; đồng thời an toàn) |
| Nhật ký đăng nhập `GET /users/:id/login-events` (AUTH-05, Admin) | ✅ Xong |
| Lệnh bảo trì: `db:setup`, `files:cleanup`, `lint` | ✅ Xong |
| Đề thi: tạo đề, section, chọn câu thủ công/tự động (seed), publish + **snapshot**, khóa cấu trúc, nhân bản, lưu trữ; học viên xem thông tin đề | ✅ Xong (API + test, kể cả test đồng thời trên MySQL) |
| Làm bài (M7): bắt đầu idempotent, deadline do server, autosave, nộp idempotent, tự chốt khi hết giờ (lazy + `npm run attempts:finalize`), trộn câu/lựa chọn theo seed, audio bài nghe | ✅ Xong (API + test, kể cả test đồng thời và kiểm tra đột biến trên MySQL thật). **FE: xem `docs/FE_HANDOFF_ATTEMPT.md`** |
| Tự chấm Listening/Reading (chấm trong transaction chốt, từ snapshot), kết quả theo `releasePolicy` (`GET /attempts/:id/result`), lịch sử `GET /me/attempts` | ✅ Xong (M8; API + test, gồm test đồng thời và kiểm tra đột biến trên MySQL thật). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 8** |
| Chấm tay Writing (`essay`): hàng đợi, xem bài, chấm theo rubric 4 tiêu chí IELTS, chấm lại, `graded`, công bố `after_grading` | ✅ Xong (M9b; API + test, gồm test đồng thời và kiểm tra đột biến trên MySQL thật). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 10-11** |
| Speaking (`file_submission`): nộp tệp ghi âm/video, chấm theo rubric Speaking, quyền tải tệp theo lớp, tệp nhận xét của giáo viên | ✅ Xong (M9c; API + test, gồm test đồng thời và kiểm tra đột biến trên MySQL thật). **FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 12** |
| Frontend scaffold | ⏳ Chưa làm |

Chưa có endpoint "giả": những gì chưa làm thì chưa có route và chưa nằm trong OpenAPI.

## Lưu ý đã biết

- `registration.enabled` trong `system_settings` mới được seed, **backend chưa đọc** nó; đăng ký công khai luôn bật.
- **Chưa quét virus/macro** trong tệp tải lên (chỉ kiểm tra loại tệp bằng nội dung). Chưa có hạn mức dung lượng theo người dùng, chỉ có giới hạn mỗi tệp + rate limit theo IP.
- Tệp lưu trên đĩa cục bộ: nhớ sao lưu `UPLOAD_DIR` cùng với database; không commit thư mục này (đã có trong `.gitignore`).
- ESLint đã có (`npm run lint`) nhưng chỉ bắt lỗi thật, không áp phong cách; `npm run check` kiểm tra cú pháp.
- **Nâng cấp lên M9c cần dựng lại DB** (cột sinh `submission_file_id` + khóa UNIQUE ở `attempt_files`), như các lần nâng cấp M6 → M7 trước đó.
- **Nâng cấp từ M6 lên M7 cần dựng lại DB** (chưa có migration): schema `assessment_attempts` có thêm cột `shuffle_seed`, `open_flag` và khóa `uq_attempt_one_open`. Chạy `DROP DATABASE ielts_elearning;` (và DB test) rồi chạy lại `sql/01..03`. Dữ liệu cũ sẽ mất: tạo lại Admin bằng `npm run seed:admin`.
- **Làm bài:** quyền ghi danh chỉ kiểm tra lúc *bắt đầu* (đang làm dở mà bị rút khỏi lớp vẫn làm nốt lượt đó). Hai autosave song song cho **cùng một câu** có thể đến không đúng thứ tự (FE phải gửi tuần tự theo câu, đã ghi trong tài liệu FE). Chưa có rate limit riêng cho API làm bài.
- Rate limit đếm trong bộ nhớ tiến trình (đủ cho một instance); nhiều instance cần store dùng chung (vd Redis).
