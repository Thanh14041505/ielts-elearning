# Bổ sung sau buổi review

Baseline `6f2e25558a5832f2068c66d04b30d87051a0a77b`. Đối chiếu PRD bổ sung với code tại baseline.

| REQ | Hiện trạng | Phần triển khai |
|---|---|---|
| 01 | Import Students theo email và họ tên gộp đã có | Thêm lựa chọn INPUT, kiểm tra tên/cột tiếng Việt và mã học viên |
| 02 | Hồ sơ thiếu ngày và nơi sinh | Hai cột nullable, Admin sửa hồ sơ Student, chính chủ xem |
| 03 | Import có dry-run, transaction, ghi danh và cấp mật khẩu | Dùng mã ổn định cho học viên thiếu email, hiển thị đúng tóm tắt dry-run |
| 04 | Login bằng email | Thêm login bằng username của Student |
| 05 | Đổi/reset mật khẩu đã có | Username đọc-only, hướng dẫn đổi mật khẩu tạm |
| 06 | Có Excel kết quả legacy và mật khẩu một lần | Thêm OUTPUT theo INPUT, dữ liệu hồ sơ từ DB |
| 07 | Chưa có phiếu | Preview và in mock test đã công bố của lớp |
| 08 | Queue đã có class scope, FE gộp theo lượt | Kiểm tra cùng lớp, khác lớp, đề public và trạng thái hiển thị |
| 09 | Có assessment snapshot, làm bài, rubric, release | Chạy regression đủ luồng và quyền |
| 10 | Có lesson/class progress | Hiển thị nhãn tham gia học dựa trên progress |
| 11 | Có phân công, ghi danh, sĩ số | Kiểm tra luồng quản lý và import vào lớp |
| 12 | Có seed, smoke, FE adapter suite | Dùng DB test riêng và kiểm tra luồng demo |
| 13 | Đề cương nằm ngoài repo | Bổ sung dàn ý và bằng chứng kỹ thuật |
| 14 | Có tài liệu nghiệp vụ trong repo, gói báo cáo ở ngoài repo | Bổ sung luồng và ma trận quyền liên quan |
| 15 | Có test, OpenAPI và schema baseline | Bổ sung contract, schema delta và kết quả kiểm thử |

## Migration D1

Bản release đọc hai cột mới ngay khi tải người dùng. Với DB cũ, sao lưu schema và dữ liệu trước, xác nhận tên DB và chạy preflight trên đúng kết nối sẽ thực hiện migration. Dùng cửa sổ bảo trì phù hợp vì ALTER có thể chờ khóa bảng và MySQL commit DDL riêng.

Trên Windows hoặc môi trường thiếu CLI MySQL, chạy từ thư mục `backend`. Thay tên ví dụ bằng `DB_NAME` trong `.env`. Lệnh đầu chỉ đọc, lệnh thứ hai áp dụng sau khi đã sao lưu.

```powershell
npm run db:migrate:profile -- ielts_elearning
npm run db:migrate:profile -- ielts_elearning --apply
```

Nếu chạy bằng MySQL CLI hoặc Workbench, dùng preflight tương đương dưới đây.

```sql
SELECT DATABASE();

SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLLATION_NAME
FROM information_schema.columns
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'users'
  AND COLUMN_NAME IN ('date_of_birth', 'place_of_birth')
ORDER BY COLUMN_NAME;

SELECT COUNT(*) AS reserved_email_count
FROM users
WHERE email LIKE '%@accounts.invalid';
```

| Kết quả | Hành động |
|---|---|
| Cả hai cột chưa có và đúng database đích | Áp dụng một lần thay đổi qua lệnh dưới đây |
| Đã có đủ `date`, `varchar(200)`, nullable, default null và collation kế thừa | Bỏ qua ALTER |
| Thiếu một cột, định nghĩa lệch hoặc sai tên database | Dừng và đối chiếu với bản sao lưu; giữ dữ liệu hiện có |
| Có email thuộc namespace dành riêng trước khi rollout D2 | Xác minh nguồn dữ liệu với nhóm, chốt namespace trước khi triển khai login/import |

```bash
mysql --host=<db-host> --user=<migration-user> --password \
  --database=<verified-database> < sql/05_migration_post_review_user_profile.sql
```

Chạy lại truy vấn cột để xác nhận kết quả rồi triển khai backend, frontend và chạy smoke. Khi fresh setup, `sql/02_schema.sql` đã có hai cột, dùng `npm run db:setup` cho DB mới riêng. Nếu việc phát hành bị gián đoạn sau ALTER, ứng dụng cũ vẫn đọc được bảng mở rộng. Quy trình phục hồi khi có lỗi giữ lại các giá trị hồ sơ đã nhập, ưu tiên bản sao lưu và sửa theo hướng tiến.

Đã chạy trên MySQL 8.4.13 riêng của workspace. Bản sao nâng cấp lấy từ schema baseline và dữ liệu giả do smoke tạo. Giá trị cũ của 6 người dùng và checksum của 2 ghi danh, 3 lượt làm bài khớp trước/sau. Hai trường mới của 6 tài khoản đều NULL. Schema diff gồm đúng hai dòng dưới đây. Preflight nhận đúng ba trường hợp: vắng cả hai → chạy, có đủ → bỏ qua, có một → dừng. Fresh setup qua script dự án cũng có 27 bảng, 262 cột và 50 FK. Preflight miền nội bộ không có va chạm trên DB baseline kiểm thử.

| Chỉ số | Trước | Sau |
|---|---:|---:|
| Bảng | 27 | 27 |
| Cột | 260 | 262 |
| Khóa ngoại | 50 | 50 |

```sql
ALTER TABLE users
  ADD COLUMN date_of_birth DATE NULL DEFAULT NULL,
  ADD COLUMN place_of_birth VARCHAR(200) NULL DEFAULT NULL;
```

## Nghiệm thu theo REQ

| REQ và AC | Thành phần và hành vi xác nhận | Bằng chứng và giới hạn |
|---|---|---|
| 01 · A01–A02 | `studentExcel.js`, `safeXlsx.js`, `excelBuilders.js`, `ExcelImportCard.jsx` nhận INPUT tiếng Việt và giữ mẫu Students | `studentImport.test.js` kiểm tra template, NFC, ngày Excel, header thiếu/trùng/lạ, formula, macro, max rows/bytes, mã trùng; Chromium tải mẫu và dry-run |
| 02 · A06–A08 | `userRepository`, `studentProfileValidators`, `userService`, DTO, `UsersPage` và `ProfilePage` dùng ngày/nơi sinh nullable | MIG-01 fresh/upgrade/partial; `assessments.test.js` và `studentImport.test.js` chạy trên MySQL; kiểm chứng giữ ngày lịch và quyền đọc/sửa |
| 03 · A02–A03 | `studentImportRepository` dùng transaction cũ và ánh xạ mã ổn định ra email nội bộ. Existing chỉ ghi danh theo chính sách | Ca INPUT mới trùng họ tên, không email, re-import, song song cùng mã và tranh chấp sĩ số trên MySQL; Chromium nhập 3 người |
| 04 · A04 | `authValidators`, `authService`, `studentIdentity`, `authApi` và `LoginPage` hỗ trợ hai dạng login | Email 4 vai trò qua baseline, smoke và adapter; kiểm tra username sai/khóa/staff, XOR, giới hạn ID, namespace reserved, đăng nhập thật trên trình duyệt |
| 05 · A05 | Username dựa trên ID và chỉ đọc; `ProfilePage` dùng AUTH-06, nhắc đổi mật khẩu tạm; Admin tiếp tục AUTH reset riêng | API test mất quyền PATCH username, mật khẩu cũ fail, refresh cũ bị thu hồi; Chromium đổi và đăng nhập lại. D3 chờ duyệt |
| 06 · A01, A06 | `importExportService` và workbook builders trả OUTPUT có hồ sơ chuẩn và mật khẩu lần cấp, giữ Kết quả legacy. FE tải Blob hợp lệ | Test header/no-store, lịch sử, import lại và Excel mở được; Chrome tải OUTPUT. Tên tách gắn nhãn INPUT |
| 07 · P01–P02 | `GET /assessments/:id/exam-tickets`, repo ghi danh, `ExamTicketsPage` lấy active roster của đề mock đã publish. Chọn người trên trang hiện tại | Test quyền, pagination, nháp/public/lưu trữ, người rút/khác lớp; Chromium tạo 3 trang A4 và trích chữ Việt từ PDF. P03 kiểm tra in từ trình duyệt; tải PDF trực tiếp chờ duyệt |
| 08 · G01–G03 | Chẩn đoán baseline MySQL. `GradingQueuePage` lọc lớp/đề, 20 lượt/trang, tách lỗi tải dữ liệu khỏi danh sách trống và giải thích phạm vi phân công | `essayGrading.test.js` kiểm tra Admin/Manager/Teacher/Student, public, scope và phân trang. Chromium chấm, kiểm tra tab và Teacher khác lớp. Chưa tái hiện lỗi với fixture; dữ liệu buổi review chưa được cung cấp |
| 09 · T01–T08 | Dùng assessment snapshot, attempt, rubric, release policy và kiểm tra điểm hiện có | `assessmentStructure`, `attempts`, `results`, `essayGrading`, `speakingGrading`, tích hợp MySQL concurrency, smoke; trình duyệt chọn đáp án, autosave/reload, viết essay, nộp, chấm và xem kết quả. Speaking kiểm tra qua suite, không thu âm trong phiên Chromium |
| 10 · L01–L03 | `progressService`, `ClassDetailPage` hiển thị tham gia học theo bài đã xuất bản, lần ghi progress gần nhất theo giờ Việt Nam | `learning.test.js` và smoke cho progress/chính chủ/scope/cùng khóa nhiều lớp; Chromium đánh dấu bài và đọc báo cáo. Lỗi progress 500 cũ chưa tái hiện |
| 11 · C01–C02 | Dùng `classService`, `enrollmentService`, UI phân công/ghi danh hiện có; INPUT dùng cùng quy tắc capacity | `learning.test.js`, `studentImport.test.js` (ghi danh song song và kích hoạt lại), smoke; Chrome thấy import gắn đúng lớp |
| 12 · REG-01, E2E-01 | Dùng `seed:admin`, `seed:demo-questions`, `seed:demo-classroom`, smoke và sáu script adapter | Mỗi bộ dùng DB test riêng. Kịch bản trình duyệt đọc API thật, kiểm tra từ nhập Excel đến xuất kết quả |
| 13 | Đề cương và bằng chứng ở phần dưới | Bản đề cương ngoài repo chờ nhóm tích hợp |
| 14 | Luồng và ma trận quyền ở phần dưới, API contract bổ sung và Swagger | Use case/design package ngoài repo chờ nhóm cập nhật theo các hành vi đã kiểm chứng |
| 15 · MIG-01, SQL-FREEZE | Schema delta D1, API contract, OpenAPI, test mới trong suite hiện có | Cập nhật ERD full/core và DBML gốc khi có source của nhóm. Hai cột và quan hệ liên quan ghi ở phần dưới |

## Đề cương báo cáo và thiết kế

1. **Bài toán và mục tiêu** mô tả tổ chức học/thi thử cho lớp IELTS, giảm thao tác cấp tài khoản và nộp/chấm bài.
2. **Yêu cầu và tác nhân** liệt kê Admin, Manager, Teacher, Student; đánh dấu luồng đã nghiệm thu, PDF MVP và quyết định còn mở.
3. **Thiết kế** mô tả Express theo route/controller/service/repository, React adapter, MySQL và storage. Chèn ERD D1, use case và sequence nhập Excel, login, nộp và chấm.
4. **Cài đặt** ghi validator, khóa user → class khi import, assessment snapshot, release policy, hồ sơ optional và phiếu đọc scoped.
5. **Kiểm thử** dẫn số liệu baseline, migration, unit/integration, smoke, adapter và Chromium. Dùng dữ liệu giả, che phần thông tin xác thực khi trình chiếu.
6. **Kết luận** đánh giá mức hoàn thành theo REQ và đề xuất các quyết định D3/D4b nếu hội đồng yêu cầu.

| Use case | Admin | Manager | Teacher | Student |
|---|---|---|---|---|
| Import/OUTPUT, sửa ngày/nơi sinh Student | Thực hiện | — | — | Xem hồ sơ của mình |
| Username và đổi mật khẩu | Tự đổi qua AUTH-06 | Tự đổi qua AUTH-06 | Tự đổi qua AUTH-06 | Đăng nhập email/username, tự đổi qua AUTH-06 |
| Phân công và ghi danh | Thực hiện | Đọc | Đọc lớp được giao | Đọc lớp mình tham gia |
| Tham gia học | Xem lớp | Xem lớp | Xem lớp được giao | Cập nhật và xem tiến độ của mình |
| Làm và chấm bài | Chấm | Đọc | Chấm lớp được giao | Làm và xem kết quả của mình theo release |
| Phiếu mock test đã công bố | Chọn người trong roster active và in | — | — | — |

ERD cơ sở bổ sung thuộc tính trong `users`. Quan hệ FK tới role, lớp, ghi danh, bài thi và lượt làm lấy theo schema hiện tại.

```mermaid
erDiagram
  ROLES ||--o{ USERS : role_id
  USERS ||--o{ CLASS_ENROLLMENTS : student_id
  USERS ||--o{ ASSESSMENT_ATTEMPTS : student_id
  USERS {
    bigint user_id PK
    tinyint role_id FK
    varchar email UK
    date date_of_birth "NULL DEFAULT NULL"
    varchar place_of_birth "VARCHAR(200) NULL DEFAULT NULL"
  }
```

Khi cập nhật các gói báo cáo ngoài repo, thêm hai field vào ERD full/core và DBML. Với sequence/DFD/BPMN, bổ sung nhánh dry-run và commit → OUTPUT, login bằng username và đọc dữ liệu phiếu có scope. Dùng ma trận quyền trên để cập nhật use case catalog. Giữ D3, PDF download và attendance theo buổi ở phần đề xuất.

## Quyết định cần nhóm duyệt nếu mở rộng

- **D3**. Yêu cầu buộc đổi mật khẩu trước mọi nghiệp vụ cần trạng thái bền vững và kiểm tra cả API lẫn refresh. Phương án đang chạy là hướng dẫn đổi mật khẩu bằng AUTH-06. Nếu hội đồng yêu cầu cưỡng chế, nhóm cần duyệt riêng trường trạng thái, reset và chính sách cho phiên cũ.
- **D4b**. Phương án hiện tại là preview và In / Lưu PDF cho mock test đã publish của lớp. Nếu cần tải PDF trực tiếp, có thể dùng projection hiện tại và render với font Unicode mà không thêm DDL. Số báo danh chính thức, mật khẩu thi riêng và địa điểm thi cần chốt nghiệp vụ, nguồn dữ liệu và vòng đời trước.
- **D4a**. Đã triển khai báo cáo tham gia học từ progress. Nếu cần điểm danh từng buổi, cần phê duyệt mô hình buổi học và bản ghi điểm danh, quyền xác nhận, thời gian và dữ liệu lịch sử.

## Kết quả chạy kiểm thử

| Lệnh hoặc kiểm tra | Baseline | Sau thay đổi |
|---|---:|---:|
| `npm test` | 305 đạt | 311 đạt, 1 bỏ qua theo điều kiện DB |
| `npm run test:integration` trên MySQL 8.4.13 | 305 đạt | 312 đạt, gồm ca concurrent INPUT |
| `npm run smoke` trên server thật | 155 đạt | 160 đạt, thêm 5 kiểm tra INPUT và username |
| 6 script `tools/e2e-fe-be` qua Vite-node vào backend MySQL thật | — | 99 đạt (42 + 13 + 13 + 9 + 15 + 7) |
| Chromium headless, FE React và backend MySQL thật | — | 7 mốc đã qua, gồm in PDF và đọc lại bảng điểm Excel |
| `npm run check`, `npm run lint`, `frontend npm run build` | Đạt | Đạt |

Chromium dùng DB demo riêng và seed của repo, đăng nhập với Admin, học viên nhập từ INPUT, Teacher được phân công và Teacher ngoài lớp. Đã thử XLSX thật ở cả đầu vào/đầu ra, xác minh PDF 3 trang A4 bằng trích văn bản tiếng Việt. Kiểm tra role Manager, rubric Speaking, file và release policy mở rộng nằm trong suite API/MySQL và adapter. Vite báo cảnh báo có sẵn về import tĩnh/động của `api/client.js` trong adapter chấm bài và vẫn build thành công.

Dùng `TMPDIR` thuộc workspace trên Cloud để test duyệt thư mục vật lý. Khi chạy lại test tích hợp và adapter `REAL=1`, chỉ trỏ vào DB test dành riêng vì fixture reset dữ liệu nghiệp vụ. Smoke ghi thêm dữ liệu demo. Lệnh chạy từng bộ nằm trong README và [hướng dẫn demo](HUONG_DAN_CHAY_VA_DEMO.md#demo-sau-buổi-review).

## Danh sách tệp

Tệp thay đổi so với baseline theo trạng thái Git.

```text
M	backend/scripts/seedAdmin.js
M	backend/scripts/smoke-api.js
M	backend/src/app.js
M	backend/src/controllers/assessmentController.js
M	backend/src/controllers/authController.js
M	backend/src/controllers/importExportController.js
M	backend/src/controllers/userController.js
M	backend/src/docs/openapi.js
M	backend/src/modules/importExport/excelBuilders.js
M	backend/src/modules/importExport/questionExcel.js
M	backend/src/modules/importExport/safeXlsx.js
M	backend/src/modules/importExport/studentExcel.js
M	backend/src/repositories/enrollmentRepository.js
M	backend/src/repositories/studentImportRepository.js
M	backend/src/repositories/userRepository.js
M	backend/src/routes/v1/assessmentRoutes.js
M	backend/src/routes/v1/importExportRoutes.js
M	backend/src/services/analyticsService.js
M	backend/src/services/assessmentService.js
M	backend/src/services/authService.js
M	backend/src/services/importExportService.js
M	backend/src/services/progressService.js
M	backend/src/services/userService.js
M	backend/src/utils/dto.js
A	backend/src/utils/studentIdentity.js
M	backend/src/utils/userDto.js
M	backend/src/validators/authValidators.js
M	backend/src/validators/commonValidators.js
M	backend/src/validators/importExportValidators.js
A	backend/src/validators/studentProfileValidators.js
M	backend/src/validators/userValidators.js
M	backend/tests/assessments.test.js
M	backend/tests/helpers/memoryRepos.js
M	backend/tests/studentImport.test.js
M	docs/API_CONTRACT.md
M	docs/FE_BE_INTEGRATION.md
M	docs/HUONG_DAN_CHAY_VA_DEMO.md
A	docs/POST_REVIEW_ENHANCEMENTS.md
M	frontend/src/App.jsx
M	frontend/src/api/services.js
M	frontend/src/auth/AuthContext.jsx
M	frontend/src/components/format.js
M	frontend/src/layouts/AppLayout.jsx
M	frontend/src/pages/LoginPage.jsx
M	frontend/src/pages/ProfilePage.jsx
M	frontend/src/pages/admin/UsersPage.jsx
M	frontend/src/pages/assessments/AssessmentBuilderPage.jsx
A	frontend/src/pages/assessments/ExamTicketsPage.jsx
M	frontend/src/pages/classes/ClassAnalyticsPage.jsx
M	frontend/src/pages/classes/ClassDetailPage.jsx
M	frontend/src/pages/grading/GradingQueuePage.jsx
M	frontend/src/pages/imports/ExcelImportCard.jsx
M	frontend/src/styles.css
M	sql/02_schema.sql
A	sql/05_migration_post_review_user_profile.sql
```
