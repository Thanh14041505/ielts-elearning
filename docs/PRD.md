# PRODUCT REQUIREMENTS DOCUMENT (PRD) v2.0
## Hệ thống E-learning hỗ trợ học và thi thử IELTS

| Thuộc tính | Nội dung |
|---|---|
| Tên đề tài | Xây dựng hệ thống E-learning hỗ trợ học và thi thử IELTS |
| Phiên bản | **2.6** (**M9d: trắc nghiệm chọn nhiều đáp án `multiple_select` xong, kèm Postman nhóm 18; có ĐỔI SCHEMA nhẹ: ENUM `question_type`, xem `sql/04_migration_m9d_multiple_select.sql`**); v2.5 (làm tiếp từ v2.3 ngày 05/12/2026: **hoàn thành đổi/đặt lại mật khẩu AUTH-06, import học viên M12 phần 2, nhật ký đăng nhập, smoke M7-M12, dọn tệp mồ côi, `db:setup`, ESLint**; v2.4 đối chiếu code và ghi nhận **frontend đã có bản dựng** cùng các chỗ FE lệch BE; bản 2.3 sau **M12 phần 1: Import/Export Excel**; bản 2.2 sau M11, 2.1 sau M10; bản 2.0 viết lại gọn để bàn giao sau M9c). Bản gốc v1.0: `docs/archive/PRD_v1.0_goc.md`. Bản chi tiết theo từng milestone M7-M9c (tham khảo, không cần đọc): `docs/archive/PRD_v1.5_chi_tiet_theo_milestone.md` |
| Nền tảng | Web: React + JavaScript (FE), Node.js + Express + JavaScript (BE), MySQL 8.0+ |
| Nhóm | 2 sinh viên: **người dùng (BE + Database)**, **đồng đội (phần lớn FE)** |
| Trạng thái | **Backend lõi đã xong:** tài khoản/phân quyền, khóa học/lớp/bài học, tệp, ngân hàng câu hỏi (8 dạng, gồm chọn nhiều đáp án), đề thi + snapshot, **làm bài có thời gian, tự chấm, chấm tay Writing/Speaking theo rubric, nộp tệp ghi âm/video, kết quả theo chính sách công bố** (M1-M9c). **Thống kê (M10): tổng quan, thống kê lớp, dashboard học viên, tình trạng nộp bài tập.** **Thảo luận lớp (M11). Import câu hỏi từ Excel, tệp mẫu, xuất câu hỏi, xuất kết quả lớp (M12 phần 1).** **Frontend (M13): đã có bản dựng React/Vite với đủ trang theo 4 vai trò, nhưng 6 module (câu hỏi, đề thi, làm bài, chấm bài, thống kê, thảo luận) mặc định còn chạy bằng dữ liệu mô phỏng; khi bật API thật một số lời gọi chưa khớp backend (mục 15.1).** **Đổi/đặt lại mật khẩu (AUTH-06), import học viên từ Excel (M12 phần 2), nhật ký đăng nhập (AUTH-05) đã xong (v2.5).** **Chưa làm:** nối API thật cho 6 module FE kể trên (việc của FE, mục 15.1), một số mục P2 (mục 12 R7) |

Ký hiệu: ✅ xong (có test) · 🟡 làm một phần · ⏳ chưa làm. Ưu tiên: **P0** demo luồng chính · **P1** nên có · **P2** mở rộng.

---

## 0. ĐỌC NHANH (dành cho phiên làm việc mới)

> **Tiết kiệm token:** chỉ cần đọc **mục 0** (khoảng 1/6 tài liệu) để bắt đầu; các mục còn lại đọc **khi cần** (mục 11 quyết định đã chốt, mục 12-13 khi làm việc tương ứng, mục 14 khi gặp lỗi môi trường). Đừng đọc cả zip: dùng bảng 0.3 để chọn đúng file.

### 0.1 Việc tiếp theo, theo thứ tự đề xuất

| # | Việc | Vì sao | Cỡ | Cần người dùng chốt? |
|---|---|---|---|---|
| 1 | ✅ **Postman + smoke cho M7-M12, M9d và AUTH-06: ĐÃ XONG** (Postman 280 request / 411 kiểm tra; smoke 139) | Xem mục 12 R1 | M | Không |
| 2 | ✅ **Đổi / đặt lại mật khẩu (AUTH-06): ĐÃ XONG** | Xem mục 12 R2 và `docs/FE_HANDOFF_ATTEMPT.md` mục 16 | S | Đã chốt (13.1) |
| 3 | ✅ **M10 Thống kê: ĐÃ XONG** (tổng quan, lớp, dashboard học viên, tình trạng nộp bài tập) | Xem mục 12 R3 và `docs/FE_HANDOFF_ATTEMPT.md` mục 13 | M | Đã chốt (13.2) |
| 4 | ✅ **M12 Import/Export Excel: ĐÃ XONG** (phần 1: câu hỏi, mẫu, xuất; phần 2: **import học viên**) | Xem mục 12 R4 và `docs/FE_HANDOFF_ATTEMPT.md` mục 15-16 | L | Đã chốt (13.3) |
| 5 | ✅ **M11 Thảo luận lớp: ĐÃ XONG** | Xem mục 12 R5 và `docs/FE_HANDOFF_ATTEMPT.md` mục 14 | S-M | Đã chốt (13.4) |
| 6 | 🟡 **M13 Frontend: ĐÃ CÓ BẢN DỰNG. Việc còn lại là ĐỐI SOÁT và NỐI API THẬT** cho 6 module FE (sửa adapter trong `frontend/src/api/services.js` theo bảng 15.1, rồi tắt từng cờ `VITE_USE_MOCK_*`) | FE được viết theo hợp đồng đề xuất lúc BE chưa xong nên một số route/body lệch BE thật; **nên làm trước buổi demo/bảo vệ** | M | Không |
| 7 | 🟡 **M14 Hoàn thiện**: đã có ESLint, `db:setup`, `files:cleanup`; còn lại kiểm chứng Windows/Postman Desktop, rà audit log, rate limit dùng chung, dữ liệu demo, kịch bản bảo vệ (mục 12 R7) | Chất lượng bàn giao | S-M | Không |
| 8 | ✅ **M9d Trắc nghiệm chọn nhiều đáp án: ĐÃ XONG** | Xem mục 12 R8 và `docs/FE_HANDOFF_ATTEMPT.md` mục 18 | M | Đã chốt (13.5) |

Thứ tự là **đề xuất**; người dùng có thể đổi. Mỗi việc kết thúc bằng: test hai tầng + kiểm tra đột biến + (với API mới) OpenAPI + `API_CONTRACT.md` + hướng dẫn chạy tay + zip (xem mục 10).

### 0.2 Bắt đầu phiên mới trong 6 bước
1. Giải nén zip, `cd backend && npm install`.
2. `npm run check && npm run lint && npm test` (không cần MySQL/`.env`): phải ra **300/300**.
3. Cài MySQL 8 nếu cần test thật (`apt-get update && apt-get install -y mysql-server`), rồi `REBUILD=1 bash scripts/dev/with-mysql.sh npm run test:integration`: phải ra **286/286**.
4. Đọc tài liệu theo bảng 0.3 (không cần đọc hết).
5. Chốt các điểm ở mục 13 với người dùng **trước khi code** việc tương ứng (đã có đề xuất mặc định, chỉ cần xác nhận hoặc đổi).
6. Làm theo quy ước mục 14 (comment tiếng Việt giải thích **ý đồ**, hướng dẫn từng bước, JSON mẫu, bảng test, zip đầy đủ).

### 0.3 Tài liệu trong zip: đọc cái nào khi nào
| File | Đọc khi |
|---|---|
| `docs/PRD.md` (này) | Luôn đọc đầu tiên |
| `docs/API_CONTRACT.md` | Mục 0 + các khối "Quyết định ..." (M7, M8, M9b, M9c): toàn bộ quy tắc API đã chốt, đánh dấu **[FE]** việc của giao diện |
| `docs/ASSESSMENT_DESIGN.md` | Thiết kế đề thi, làm bài, chấm điểm, **bài học đồng thời (REPEATABLE READ)**, quyền tệp |
| `docs/QUESTION_BANK_DESIGN.md` | Cấu trúc 8 dạng câu hỏi, rubric |
| `docs/FE_HANDOFF_ATTEMPT.md` | Việc giao diện cần làm (học viên làm bài/kết quả; giáo viên chấm; Speaking): checklist + JSON mẫu thật |
| `docs/HUONG_DAN_SU_DUNG_API.md` | Chạy tay từng bước (Bước 1-16) và bảng test case |
| `backend/README.md` | Kiến trúc, lệnh, biến môi trường, quyết định kỹ thuật |
| `docs/SQL_REVIEW.md`, `docs/architecture.md`, `docs/TRY_API.md` | Khi đụng schema / kiến trúc / thử nhanh |
| `frontend/README.md`, `frontend/src/api/services.js` | Khi nối FE với BE: `services.js` là nơi DUY NHẤT biết đường dẫn API và các cờ mock. **README FE hiện đã cũ** (còn ghi nhiều module "chờ API" dù BE đã xong; còn trỏ tới `docs/FE_PROPOSAL_QUESTIONS.md` là file **không có trong zip**) |

---

## 1. Mục tiêu và phạm vi

Ứng dụng web học và thi thử IELTS cho bốn vai trò: **Admin, Cán bộ quản lý (Manager), Giáo viên (Teacher), Học viên (Student)**; bốn kỹ năng. Listening/Reading chấm tự động; Writing chấm bởi giáo viên theo rubric; Speaking nộp tệp ghi âm/video để giáo viên chấm. Lưu lịch sử làm bài, tiến độ, thống kê.

**Ngoài phạm vi MVP:** AI chấm điểm; thanh toán, lớp học video trực tiếp, mobile native; cam kết band IELTS chính thức; quên mật khẩu qua email (chưa có dịch vụ email). **Không quy đổi band** (chưa có bảng quy đổi đã xác minh): hiển thị điểm thô và tỉ lệ đúng; điểm Writing/Speaking gọi là "điểm giáo viên chấm" (thang 0-9 theo rubric).

---

## 2. Trạng thái theo module

| Module | TT | Ghi chú |
|---|---|---|
| Nền tảng (config fail-fast, lỗi chuẩn, request ID, log che dữ liệu nhạy cảm, health, Swagger, rate limit, Helmet, CORS) | ✅ | |
| Auth (register Student, login, refresh xoay vòng, logout, me) + Users/RBAC + audit | ✅ | **Thiếu đổi/đặt lại mật khẩu** (mục 0.1 #2) |
| Khóa học, lớp, phân công giáo viên, ghi danh (sĩ số an toàn đồng thời), bài học, tài nguyên, tiến độ bài học | ✅ | Tiến độ/thống kê theo bài thi: xem dòng M10 |
| File service (upload kiểm tra nội dung thật, tải, Range, URL có chữ ký, xóa) + quyền theo quan hệ (bài học, audio đề thi, bài nộp, tệp nhận xét) | ✅ | |
| Ngân hàng câu hỏi: kỹ năng, chủ đề, nhóm câu hỏi (đoạn đọc/audio), **8 dạng câu** | ✅ | `multiple_choice`, `true_false_not_given`, `fill_blank`, `matching`, `short_answer`, `essay`, `file_submission` |
| Đề thi: tạo, section, chọn câu thủ công + tự động (seed), publish + **snapshot**, khóa cấu trúc, nhân bản, lưu trữ | ✅ | Chưa có API sắp xếp lại thứ tự section/câu |
| **Làm bài** (M7): bắt đầu idempotent, deadline server, autosave, nộp idempotent, tự chốt khi hết giờ, trộn câu/lựa chọn theo seed | ✅ | Lệnh quét `npm run attempts:finalize` |
| **Tự chấm + kết quả** (M8): chấm trong transaction chốt, công bố theo `releasePolicy`, `GET /attempts/:id/result`, `GET /me/attempts` | ✅ | |
| **Chấm tay Writing** (M9b): hàng đợi, xem bài, rubric 4 tiêu chí IELTS, chấm lại, `graded` | ✅ | |
| **Speaking** (M9c): nộp tệp ghi âm/video, rubric Speaking, **quyền tải tệp theo lớp**, tệp nhận xét | ✅ | |
| **Trắc nghiệm chọn nhiều đáp án (M9d, `multiple_select`)** | ✅ | Câu trả lời là mảng, chọn tối đa N (quá N bị 422); **điểm một phần** points/N, không trừ điểm sai; `isCorrect` chỉ khi trọn điểm; chiếm N số hiển thị (`number`..`numberEnd`); không trộn lựa chọn; import/export Excel (`answer = B|D`); schema đổi ENUM, DB cũ dùng migration 04 |
| **Thống kê (M10):** `GET /analytics/overview`, `GET /classes/:id/analytics`, `GET /me/dashboard` | ✅ | Lượt tốt nhất, lượt chờ chấm không tính, học viên chỉ thấy lượt đã công bố; chỉ điểm thô và %, không band |
| **Thảo luận lớp (M11):** `GET/POST /classes/:id/discussions`, `GET/PATCH/DELETE /discussions/:id`, trả lời + kiểm duyệt | ✅ | Văn bản thuần, không tệp; sửa chỉ tác giả; kiểm duyệt Admin + giáo viên lớp; xóa mềm; Manager chỉ đọc |
| **Import/Export Excel (M12 phần 1):** `POST /questions/import` (+ `dryRun`), `GET /questions/import/template`, `GET /questions/export`, `GET /imports`, `GET /imports/:id`, `GET /classes/:id/results/export` | ✅ | Kiểm tra toàn bộ trước khi ghi, một transaction, lỗi theo dòng/cột, import lại không tạo trùng, chống zip bomb, không thực thi công thức, xuất chống chèn công thức |
| **Import học viên từ Excel (M12 phần 2)**: `POST /users/import` (+ `dryRun`, `responseFormat: xlsx`), `GET /users/import/template` | ✅ | Chỉ Admin; tất cả-hoặc-không-gì; mật khẩu tạm một lần (không vào DB thô/job/audit); email có sẵn chỉ được ghi danh, không đổi mật khẩu; khóa user rồi lớp; tối đa 500 dòng |
| **Đổi/đặt lại mật khẩu (AUTH-06)** + **nhật ký đăng nhập (AUTH-05)**: `POST /auth/change-password`, `POST /users/:id/reset-password`, `GET /users/:id/login-events` | ✅ | Đổi mật khẩu thu hồi mọi phiên cũ và cấp phiên mới; sai mật khẩu hiện tại trả **422** (không phải 401); Admin không tự đặt lại cho chính mình |
| **Frontend React/Vite (M13)** | 🟡 | Đã có: API client dùng chung (token trong bộ nhớ, tự refresh khi 401 dùng chung một lần refresh, lỗi theo envelope), `AuthContext`, route guard theo vai trò, menu theo vai trò, trang cho Admin/Manager/Teacher/Student (người dùng, khóa học, lớp, bài học, ngân hàng câu hỏi + import, đề thi, làm bài, chấm bài, thảo luận, thống kê, tiến độ, kết quả). **Đã kiểm chứng chạy API thật** (theo README FE): đăng nhập/đăng ký, hồ sơ, người dùng, khóa học, bài học + tài nguyên, lớp, tiến độ. **Còn mô phỏng mặc định** (6 cờ `VITE_USE_MOCK_*` = true): câu hỏi, đề thi, làm bài, chấm bài, thống kê, thảo luận; bật cờ thật sẽ gặp các chỗ lệch ở mục 15.1. Chưa có UI upload tệp |
| Hoàn thiện (M14) | 🟡 | **Đã có:** ESLint (`npm run lint`), `npm run db:setup`, `npm run files:cleanup`. **Còn lại:** kiểm chứng Windows/Postman Desktop, rà audit log, rate limit dùng chung, dữ liệu demo, kịch bản bảo vệ |
| Postman + smoke test | ✅ | **Smoke: 139 kiểm tra** (M1-M12 + M9d + AUTH-06, chạy thật trên server + MySQL). **Postman: 280 request / 411 kiểm tra, 19 nhóm (0-18)** phủ M1-M12, M9d, đổi mật khẩu và import học viên; Newman chạy sạch và chạy lại được trên cùng DB. **Chưa có:** Speaking trong Postman (cần tệp ghi âm), kiểm chứng bằng Postman Desktop |

**Số liệu (v2.6, đo ngày 06/12/2026):** 100 thao tác API / 75 đường dẫn (cập nhật 08/12/2026: thêm `PUT /assessments/:id/structure`, `GET /assessments/:id/results`, `PUT /grading/attempts/:id/overall-feedback`; trước đó 97/72) (Swagger `/api/v1/docs`; M9d không thêm endpoint, chỉ thêm dạng câu) · 27 bảng (**đổi ENUM `question_type` ở `questions` và `assessment_questions`** để thêm `multiple_select`) · `npm run check` **164** file · `npm run lint` sạch · `npm test` **284/284** (bản giả lập) · `npm run test:integration` **286/286** (MySQL thật, DB dựng mới) · `npm run smoke` **139/139** (server + MySQL thật) · Postman/Newman **280 request / 411 kiểm tra, 0 lỗi** (chạy lần 2 trên cùng DB vẫn sạch) · `npm audit` 0 lỗ hổng · kiểm tra đột biến: M7 20/20, M8 20/20, M9a 9/9, M9b 19/21, M9c 20/20, M10 12/12 (+3/3 SQL), **M11 16/17 bị bắt trực tiếp (1 tương đương do chặn Manager ở cả route lẫn service) + 6/6 đột biến SQL; M12 phần 1: 37/37 đột biến bản giả lập + 10/10 SQL (+1 kép); AUTH-06: 11/11; **M9d: 15/15 đột biến bị bắt (lần đầu 3 cái sống sót và đã xử lý: thêm chặn "chọn quá N" ở bước chấm, thêm ca gửi mảng vào câu điền từ, thay một mutant vô nghĩa)**; M12 phần 2: 11/11 đột biến bản giả lập bị bắt; trên MySQL thật, đột biến "đếm sĩ số bằng đọc ảnh chụp cũ" (**chính lỗi thật đã gặp, xem mục 6**) bị bắt 2/2 lần chạy; đột biến "bỏ khóa dòng lớp" là *tương đương* (đếm có khóa tự gây deadlock rồi báo 409 nên lớp vẫn không vượt sĩ số: phòng thủ nhiều lớp)** (2 còn lại của M9b là đột biến *tương đương* do phòng thủ nhiều lớp).

**Ghi chú đo:** số thao tác/đường dẫn lấy từ `require('./src/docs/openapi')` (đếm get/post/put/patch/delete); các số test là kết quả chạy thật trong phiên làm v2.5, không phải số chép lại từ tài liệu cũ.

---

## 3. Người dùng và ma trận quyền (đã triển khai, kiểm chứng bằng test)

| Chức năng | Admin | Manager | Teacher | Student |
|---|---|---|---|---|
| Người dùng, vai trò, khóa/mở tài khoản | toàn quyền | ✗ | ✗ (tự sửa fullName/phone) | ✗ (tự sửa fullName/phone) |
| Khóa học, lớp, phân công GV, ghi danh | toàn quyền | xem tất cả | xem lớp/khóa **được phân công** | xem lớp **đang ghi danh**, khóa đã publish |
| Bài học, tài nguyên, tiến độ | toàn quyền | xem | tạo/sửa trong khóa học có **dạy một lớp** | xem bài **đã publish**; ghi tiến độ của mình |
| Tệp | toàn quyền | xem | tải lên (tài liệu, audio, nhận xét, import); tải bài nộp **của lớp mình dạy** | tải lên **bài nộp**; tải tệp của mình, audio đề đang làm, tệp nhận xét **khi đã công bố** |
| Ngân hàng câu hỏi (chứa đáp án) | toàn quyền | **chỉ xem** | tạo; thấy mục đã publish của mọi người + của mình; **chỉ sửa mục của mình** | **không vào** (403) |
| Đề thi | toàn quyền, kể cả đề công khai | **chỉ xem** | tạo/sửa/publish đề **cho lớp mình dạy** | xem **thông tin** đề đã publish của lớp mình (hoặc công khai), **không có câu hỏi/đáp án** |
| Làm bài, nộp bài, gắn tệp Speaking | ✗ | ✗ | ✗ | ✅ (chỉ lượt của chính mình; người khác 404) |
| Kết quả, lịch sử làm bài | ✗ | ✗ | ✗ | ✅ khi **đã công bố** |
| Hàng đợi chấm, xem bài để chấm | ✅ tất cả | ✅ **chỉ xem** | ✅ chỉ **lớp mình phụ trách** | ✗ |
| Chấm / chấm lại, đính kèm tệp nhận xét | ✅ (kể cả đề công khai) | ✗ (403) | ✅ chỉ lớp mình phụ trách | ✗ |
| Thảo luận lớp | đọc, viết, kiểm duyệt ✅ | chỉ đọc ✅ | lớp mình: đọc, viết, kiểm duyệt ✅ | lớp ghi danh: đọc, viết, sửa/xóa bài của mình ✅ |
| Thống kê | toàn hệ thống ✅ | toàn hệ thống ✅ | **lớp mình** ✅ | **của bản thân** ✅ (chỉ lượt đã công bố) |

**Quy tắc bảo mật đã chốt:** mọi endpoint kiểm tra quyền ở **server** (vai trò + tài nguyên/phân công); UI ẩn nút không phải là phân quyền. Tài nguyên ngoài phạm vi: **403**; không tồn tại: **404**; nháp/lưu trữ đối với học viên và **lượt/tệp của người khác** (học viên): **404** (không lộ sự tồn tại).

---

## 4. Yêu cầu chức năng: tình trạng theo ID (chi tiết nguồn: `docs/archive/PRD_v1.0_goc.md`)

**✅ Đã xong (có test):** AUTH-01..04 · COURSE/CLASS/LESSON-01..04 · QB-01..04, QB-06 (8 dạng câu) · ASSESS-01..06 · ATTEMPT-01..06 · GRADE-01..05 · FILE-01..05 · PROGRESS-01..02 (lịch sử làm bài `/me/attempts`, điểm, trạng thái nộp/chấm) · **COMM-01/02 (M11 thảo luận lớp)** · **QB-05, IO-01 (ngân hàng câu hỏi), IO-02 (M12 phần 1)** · **PROGRESS-03..05 và LESSON-05 (M10: điểm/bài thi, thống kê lớp, tình trạng nộp bài tập; hạn nộp = `closesAt` của đề `assignment`)**.
**✅ Thêm ở v2.5:** AUTH-05 (API xem `login_events`, Admin) · **AUTH-06** (đổi/đặt lại mật khẩu) · **IO-01 phần import học viên**.
**⏳ Chưa làm:** AI-01..03 chỉ tài liệu hóa (P2) · GRADE-06 quy đổi band (**không làm** khi chưa có bảng đã xác minh) .

---

## 5. Bất biến quan trọng (đã cài đặt, có test; **không được làm hỏng**)

Phân quyền ở server · đăng ký công khai chỉ tạo Student · **đáp án/giải thích/rubric/nhận xét riêng tư**: payload học viên đi qua danh sách trắng field và đọc từ **snapshot**, chưa công bố thì chỉ trả trạng thái (test quét khóa **và** giá trị) · **deadline do server**, nộp idempotent · **snapshot đề**: sửa/lưu trữ câu gốc không đổi đề, bài đang làm, điểm, kết quả · điểm do giáo viên nhập (không AI), không quy đổi band · không xóa cứng dữ liệu có lịch sử · quyền tải tệp kiểm tra khi cấp URL **và** khi dùng URL (bài nộp Speaking chỉ chính học viên, giáo viên phụ trách lớp, Admin, Manager) · import không thực thi công thức Excel ⏳ (M12).

---

## 6. Kiến trúc và quyết định kỹ thuật đã chốt

- **Modular monolith**, REST JSON `/api/v1`. Node.js ≥ 20.11 (đã thử 22), Express 4, `mysql2/promise` (pool, tham số hóa), Zod 4, JavaScript CommonJS (không TypeScript).
- **Phân lớp:** `routes → validators → middleware (authenticate/authorize/validate) → controllers (chỉ ánh xạ HTTP) → services (nghiệp vụ, quyền theo tài nguyên) → repositories (toàn bộ SQL)`. Nối dây ở `src/container.js`. Hàm **thuần** (chấm, rubric, trộn, deadline, công bố) nằm ở `src/modules/*` để test bằng dữ liệu giả.
- **Test hai tầng:** repository **giả lập trong bộ nhớ** (`tests/helpers/memoryRepos.js`, nhanh, không cần MySQL) **và MySQL thật** (`TEST_DB=1`); cùng bộ test API chạy trên cả hai. **Bản giả lập xử lý tuần tự nên KHÔNG bắt được lỗi đồng thời/cách ly: mọi thay đổi ghi nhiều bước phải có test đồng thời trên MySQL thật.**
- **Đồng thời:** thao tác ghi trên một lượt khóa dòng `assessment_attempts` (`FOR UPDATE`) và chạy quyết định nghiệp vụ (`guard`/`decide`) **trong transaction**. **Quy tắc REPEATABLE READ:** sau khi khóa, mọi lần đọc tiếp theo phải là đọc có khóa (hoặc lệnh khóa là câu đầu tiên của transaction), nếu không sẽ đọc "ảnh chụp" cũ và ghi đè mất thay đổi của transaction khác (đã gặp thật ở `gradingRepository.saveGrade`, xem `docs/ASSESSMENT_DESIGN.md`). **Bài học lặp lại ở import học viên (đã gặp thật, ngày 05/12/2026):** một câu truy vấn có `JOIN` bảng không khóa (vd `JOIN roles ... FOR UPDATE OF u`) cũng là *đọc không khóa* và chốt ảnh chụp REPEATABLE READ; `COUNT(*)` thường sau khi chờ khóa lớp đọc ảnh chụp cũ nên hai import đồng thời cùng thấy "còn chỗ" và lớp vượt sĩ số (test race 1 vòng đôi khi vẫn pass; bản giải nén sạch làm lộ lỗi, nên ca race giờ lặp 8 vòng). Cách sửa: đếm bằng đọc có khóa (`SELECT ... FOR UPDATE`). Khi viết thao tác ghi nhiều bước mới, **mọi lần đọc sau khi khóa phải là đọc có khóa**, và test đồng thời phải lặp nhiều vòng.
- **Nguồn sự thật duy nhất về dạng câu hỏi:** `modules/questionBank/questionTypes.js` (họ *chọn đáp án*, *gõ chữ*, *chấm tay*, *tệp*; dạng nào dùng cho kỹ năng nào; dạng nào trộn lựa chọn). Thêm dạng mới: sửa ở đó + schema, test sẽ bắt chỗ còn lại.
- **Token:** JWT HS256 15 phút (stateless: tài khoản vừa khóa dùng được token cũ tối đa 15 phút, refresh bị chặn ngay). Refresh cookie `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`.
- **Thời gian:** DB và JS đều UTC; API nhận/trả ISO 8601 (**thời điểm gửi lên phải có múi giờ**); `DATETIME` chỉ đến giây (mọi mốc lưu đều cắt về giây vì MySQL làm tròn mili-giây).
- **Mã lỗi:** validate sai `422 VALIDATION_ERROR` (`details: [{in, field, message}]`); `400` JSON hỏng; `401 UNAUTHENTICATED`; `403 FORBIDDEN`/`ACCOUNT_LOCKED`; `404`; `409` với `CONFLICT`, `ALREADY_ENROLLED`, `CLASS_FULL`, `CLASS_CAPACITY_TOO_LOW`, `POSITION_TAKEN`, `QUESTION_ALREADY_ADDED`, `ASSESSMENT_NOT_DRAFT|PUBLISHED|ARCHIVED`, `ASSESSMENT_NOT_OPEN|CLOSED`, `ATTEMPT_LIMIT_REACHED|CLOSED|NOT_SUBMITTED`, `NOT_GRADABLE`, `RUBRIC_MISSING`, `FILE_IN_USE|LIMIT_REACHED|ALREADY_USED`, `FEEDBACK_FILE_LIMIT`; `413 FILE_TOO_LARGE`; `415 FILE_TYPE_NOT_ALLOWED`; `429 RATE_LIMITED`; `500 INTERNAL_ERROR` (không lộ chi tiết). Envelope: `{ data }`, `{ data, pagination }`, `{ error: {code, message, details}, requestId }`.
- **JSON:** API camelCase (kể cả JSON trong `content_json`/`answer_key_json`); ID luôn là số.
- **Snapshot đề:** `assessmentRepository#publish` (khóa độc quyền đề + khóa chia sẻ câu nguồn trong 1 transaction). **Tạo đề tự động:** `seededRandom`, seed lưu trong `selection_criteria_json`.
- **Lưu trữ tệp:** adapter `modules/files/localStorage.js` (đổi sang object storage chỉ cần adapter mới); tệp phát cho `<audio>` qua URL có chữ ký sống ngắn (`POST /files/:id/access-url`), khóa ký dẫn xuất riêng khỏi `JWT_ACCESS_SECRET`.
- **Cấu hình mới đáng nhớ:** `ATTEMPT_AUTOSAVE_GRACE_SECONDS` (mặc định 5, đọc từ `.env`, **không** từ `system_settings`); `MAX_UPLOAD_SIZE_MB`; lệnh `npm run attempts:finalize` (quét chốt lượt quá hạn, nên đặt cron 1-5 phút).
- **Rate limit:** theo IP, trong bộ nhớ tiến trình (1 instance); chưa có rate limit riêng cho API làm bài.

---

## 7. Mô hình dữ liệu (27 bảng)

**Identity** `roles, users, refresh_tokens, login_events` · **Học tập** `courses, classes, class_teachers, class_enrollments, lessons, lesson_resources, lesson_progress, files` · **Ngân hàng** `skills, topics, question_groups, questions` · **Đề** `assessments, assessment_sections, assessment_questions` · **Làm bài** `assessment_attempts, attempt_answers, attempt_files` (đều đã dùng) · **Chưa dùng** `discussion_threads, discussion_replies, import_jobs` · **Khác** `audit_logs, system_settings`.

Điểm cần nhớ (chi tiết `sql/02_schema.sql`, `docs/SQL_REVIEW.md`):
- Mã vai trò chữ thường; collation `utf8mb4_unicode_ci`; mọi `DATETIME` lưu UTC.
- `assessment_questions` chứa **snapshot**: `content/answer_key/rubric/group_snapshot_json`, `explanation_snapshot`, `question_type`, `points`.
- `assessment_attempts`: `status (in_progress|submitted|auto_submitted|graded)`, `grading_status (not_required|pending|partial|completed)`, `objective_score/teacher_score/total_score/max_score`, `graded_by/at`, **`shuffle_seed`** (seed trộn, sinh một lần), **`open_flag`** (cột sinh) + `UNIQUE (assessment_id, student_id, open_flag)` = tối đa một lượt `in_progress` mỗi học viên mỗi đề; `UNIQUE (assessment_id, student_id, attempt_no)`.
- `attempt_answers`: `UNIQUE (attempt_id, assessment_question_id)` (autosave = upsert); `answer_json` là `{ "value": ... }`; câu `file_submission` để trống `answer_json` (câu trả lời là tệp).
- `attempt_files.kind` = `submission|feedback`; **`submission_file_id`** (cột sinh) + `UNIQUE` = một tệp bài nộp chỉ thuộc một câu trả lời (tệp nhận xét dùng chung được).
- `questions.answer_key_json` là **SQL NULL** (không phải JSON `null`) với câu chấm tay; `questions.rubric_json` do server gắn.
- **Migration:** chưa có hệ thống migration tổng quát; đổi schema = sửa `sql/02_schema.sql` + dựng lại DB (`npm run db:setup -- --drop` hoặc `DROP DATABASE`). **Ngoại lệ có sẵn:** `sql/04_migration_m9d_multiple_select.sql` cho DB đã có dữ liệu (chỉ mở rộng ENUM, chạy lặp được; đã thử trên DB dựng từ schema cũ, dữ liệu cũ còn nguyên). Mọi thay đổi schema khác vẫn phải cập nhật repository, bản giả lập, test.

---

## 8. API đã triển khai (chi tiết: Swagger `/api/v1/docs`, `docs/API_CONTRACT.md`)

| Nhóm | Endpoint |
|---|---|
| Health, docs | `GET /health`, `GET /openapi.json`, `/docs` |
| Auth | `POST /auth/register|login|refresh|logout`, `GET /auth/me` |
| Users | `GET/POST /users`, `GET/PATCH /users/:id`, `PATCH /users/:id/status` |
| Học tập | `/courses`, `/courses/:id/lessons`, `/lessons/:id` (+ `/resources`, `/progress`), `/classes` (+ `/teachers`, `/enrollments`, `/progress`), `/me/progress`, `/me/classes/:id/progress` |
| Tệp | `POST/GET /files`, `GET/DELETE /files/:id`, `GET /files/:id/download`, `POST /files/:id/access-url`, `GET /files/:id/content?token=` |
| Ngân hàng câu hỏi | `GET /skills`, `GET/POST /topics`, `GET/POST /question-groups`, `GET/PATCH /question-groups/:id`, `GET/POST /questions`, `GET/PATCH /questions/:id` |
| Đề thi | `GET/POST /assessments`, `GET/PATCH /assessments/:id`, `POST .../sections`, `PATCH/DELETE .../sections/:sectionId`, `POST .../sections/:sectionId/questions`, `DELETE .../questions/:assessmentQuestionId`, `POST .../generate|publish|duplicate` |
| Làm bài (học viên) | `POST /assessments/:id/attempts`, `GET /attempts/:id`, `PUT /attempts/:id/answers/:aqId`, `PUT|DELETE /attempts/:id/answers/:aqId/files/:fileId`, `POST /attempts/:id/submit`, `GET /attempts/:id/result`, `GET /me/attempts` |
| Chấm tay (staff) | `GET /grading/queue`, `GET /answers/:id`, `PATCH /answers/:id/grade`, `PUT|DELETE /answers/:id/feedback-files/:fileId` |
| Import/Export Excel (M12) | `POST /questions/import`, `GET /questions/import/template`, `GET /questions/export`, `GET /imports`, `GET /imports/:jobId`, `GET /classes/:id/results/export` |
| Thảo luận lớp (M11) | `GET/POST /classes/:id/discussions`, `GET/PATCH/DELETE /discussions/:id`, `POST /discussions/:id/replies`, `PATCH/DELETE /discussions/:id/replies/:replyId` |
| Thống kê (M10) | `GET /analytics/overview` (Admin/Manager), `GET /classes/:id/analytics` (Admin/Manager/giáo viên của lớp), `GET /me/dashboard` (học viên) |

**Thêm ở v2.5:** `POST /auth/change-password`, `POST /users/:id/reset-password`, `GET /users/:id/login-events`, `POST /users/import`, `GET /users/import/template`.

**Chưa có:** API sắp xếp lại section/câu (P2), cờ "bắt đổi mật khẩu lần đầu" (cần đổi schema).

---

## 9. Yêu cầu phi chức năng (đã đạt; chi tiết ở `backend/README.md`)

Bảo mật (bcrypt cost 12, SQL tham số hóa, Zod ở server, Helmet, CORS allowlist, rate limit auth/upload, log che dữ liệu nhạy cảm, kiểm tra nội dung thật của tệp) · độ tin cậy (transaction + test đồng thời trên MySQL thật) · hiệu năng (phân trang ≤ 100, pool, index) · bảo trì (comment tiếng Việt giải thích ý đồ) · tích hợp (OpenAPI + `API_CONTRACT.md` + `FE_HANDOFF_ATTEMPT.md`).

---

## 10. Kiểm thử và quy trình chất lượng (giữ nguyên cho các việc sau)

| Lệnh (trong `backend/`) | Cần MySQL | Kết quả hiện tại |
|---|---|---|
| `npm run check` | không | 164 file, 0 lỗi |
| `npm run lint` | không | sạch (ESLint 9, chỉ lỗi thật) |
| `npm test` | không | **300/300** |
| `REBUILD=1 bash scripts/dev/with-mysql.sh npm run test:integration` | có (script tự bật MySQL, dựng DB) | **300/300** |
| `npm run smoke` | có + server chạy | **139/139** (phủ M1-M12 + M9d + mật khẩu) |
| Postman (Newman) | có + server chạy | **280 request / 411 kiểm tra** (nhóm 0-18), 0 lỗi, chạy lại được |
| `python3 scripts/dev/mutate.py "M9c:"` | tùy nhóm (`MODE=mem|db`) | kiểm tra đột biến |

**Quy trình đã dùng (nên tiếp tục):** (1) mọi test API chạy trên cả bản giả lập lẫn MySQL thật; (2) **kiểm tra đột biến**: cố ý phá từng kiểm soát bảo mật/nghiệp vụ rồi xem test có bắt không (đã phát hiện nhiều chỗ test yếu, và đột biến "sống sót" luôn dẫn tới một test mới hoặc kết luận "tương đương do phòng thủ nhiều lớp"); (3) **test đồng thời trên MySQL thật cho mọi thao tác ghi nhiều bước** (đã bắt được lỗi mất điểm ở chấm tay mà bản giả lập không thể thấy; kỹ thuật "làm chậm một câu INSERT" để mở rộng cửa sổ đua); (4) quét khóa **và** giá trị trong mọi payload học viên; (5) chạy lại các khối JSON trong hướng dẫn để chắc tài liệu đúng; (6) kiểm tra lại từ zip giải nén vào thư mục trống; (7) rà số liệu cũ trong tài liệu trước khi đóng gói; (8) test "sai" phải kiểm tra **đúng chỗ sai** (field + thông báo), không chỉ mã trạng thái.

---

## 11. Quyết định thiết kế đã chốt (tránh quyết định lại)

**Làm bài (M7):** deadline `min(bắt đầu + thời lượng, closesAt)`; đề không có `timeLimitMinutes` thì tổng thời lượng section (nếu section nào cũng có), không thì theo `closesAt`, không có nữa thì không giới hạn. Thời lượng từng section chỉ để hiển thị. Mỗi học viên một lượt `in_progress`/đề; bắt đầu lại trả lượt đó (201 mới, 200 lặp); chỉ lượt đã chốt tính vào `maxAttempts`. Trộn theo seed lưu trong lượt: chỉ trong từng section, câu cùng nhóm liền nhau, chỉ trộn lựa chọn của `multiple_choice`. Lượt của người khác: 404.

**Kết quả (M8):** `after_submit` = ngay khi chốt; `after_grading` = khi chấm xong; `after_close` = từ đúng `closesAt` (không có `closesAt` thì không tự công bố); `manual` = khi `resultsReleased`; `resultsReleased=true` mở sớm cho mọi chính sách; lượt đang làm không bao giờ được công bố. Chấm `normalized_exact` (NFC, bỏ khoảng trắng thừa, không phân biệt hoa/thường, giữ dấu câu và dấu tiếng Việt); đúng = trọn điểm, sai/bỏ trống = 0.

**Dạng câu (M9):** `matching` = mỗi mục một câu, danh sách tiêu đề cố định (không trộn), dùng lại tiêu đề được; `short_answer` = như `fill_blank` không có ô trống; `essay` = gõ trong bài, `minWords` chỉ là hướng dẫn (không chặn nộp), tối đa 20.000 ký tự; `file_submission` = nộp mp3/wav/mp4/webm, mặc định 1 tệp (tối đa 3), thời lượng chỉ là hướng dẫn (server không đo được). Essay/`file_submission` không có `answerKey`, `points` mặc định 9, rubric 4 tiêu chí do server gắn (Writing: Task Achievement/Response, Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy; Speaking: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation), thang 0-9 bước 0,5. **Không cho đặt điểm riêng từng câu trong đề** (muốn khác thì nhân bản câu hỏi).

**Chấm tay:** Admin + giáo viên của lớp chấm; Manager chỉ xem; đề công khai chỉ Admin chấm. Bài bỏ trống = 0 điểm ngay, không vào hàng đợi. Lượt `pending → partial → completed`, khi xong hết thì `status = graded`. Chấm lại được (ghi người chấm + thời điểm; audit ghi điểm trước/sau, không ghi nội dung); không có kiểm tra phiên bản (lần lưu sau thắng). Tệp nhận xét: tối đa 3/câu, học viên tải được **chỉ khi kết quả đã công bố**. Tệp ghi âm **giữ như các tệp khác (không tự xóa)**, dọn dẹp để giai đoạn sau.

**Thống kê (M10):** chỉ tính lượt đã chấm xong (`not_required|completed`); mỗi (học viên, đề) lấy **lượt tốt nhất theo %** (hòa thì lượt mới hơn); lượt chờ chấm không vào trung bình, chỉ đếm riêng; học viên chỉ thấy lượt **đã công bố** (dùng chung `resultReleaseState` với M8) và lượt chưa tính chỉ báo bằng số lượng; % theo kỹ năng = tổng điểm / tổng điểm tối đa (câu bỏ trống tính 0); thống kê lớp gộp trên lượt tốt nhất, tổng quan hệ thống gộp trên mọi lượt đã chấm xong; lớp chỉ gồm học viên còn ghi danh và đề đang `published`; hạn bài tập = `closesAt` của đề `assignment`; tổng quan có cửa sổ 30 ngày.

**Import/Export Excel (M12 phần 1):** luồng 2 bước (tải tệp `purpose=import` rồi `POST /questions/import {fileId, status?, dryRun?}`); kiểm tra TOÀN BỘ trước khi ghi, một transaction, có lỗi thì không lưu gì (422 `IMPORT_FAILED`, lỗi theo sheet/dòng thật/cột, tối đa 200 lỗi trả về); 5 dạng tự chấm (essay/file_submission nhập tay); sheet `Questions` + `Groups` tùy chọn; cùng `externalId` thì CẬP NHẬT (chủ sở hữu/Admin, `skillCode`/`type` không đổi, không đổi `status`), mới thì `published` mặc định (chưa có API xuất bản hàng loạt); thứ tự trong nhóm = thứ tự dòng; 5 MB/2000 dòng; công thức không thực thi; chống zip bomb bằng tự giải nén có trần; xuất chống chèn công thức (tiền tố `'`, import gỡ lại); xuất câu hỏi Admin/Manager/giáo viên trong phạm vi nhìn thấy, tối đa 5000; xuất kết quả lớp Admin/Manager/giáo viên của lớp (điểm thô/%, không band); không đổi schema.

**Thảo luận lớp (M11):** đọc = ai xem được lớp; viết = Admin/giáo viên của lớp/học viên ghi danh (Manager chỉ đọc); **chỉ tác giả sửa nội dung bài** (khi `open`), trả lời không có chức năng sửa; kiểm duyệt (đóng/ẩn/mở lại bài, ẩn/hiện trả lời) = Admin + giáo viên của lớp; xóa mềm = tác giả hoặc moderator, tác giả không tự khôi phục; người ngoài lớp và học viên với nội dung đã ẩn nhận 404; bài `closed`/`hidden` không nhận trả lời; lớp `archived` đóng băng ghi; văn bản thuần, không tệp, không lọc HTML (FE escape); không đổi schema.

**Khác:** giáo viên dùng chung ngân hàng câu hỏi (chưa cấp quyền theo người); chưa có tự ghi danh (Admin ghi danh; học viên từng rút được kích hoạt lại cùng bản ghi); đề công khai chỉ Admin tạo, loại `practice`, không thuộc lớp; sửa đề đã publish chỉ qua nhân bản (sau publish chỉ đổi tiêu đề/mô tả/hướng dẫn/`opensAt`/`closesAt`/`releasePolicy`/`resultsReleased`/`maxAttempts` chỉ tăng); `skillCode` và `type` của câu không đổi sau khi tạo; tài nguyên bài học chỉ nhận URL `http/https`, nội dung bài học là văn bản thuần (FE phải sanitize nếu render HTML/Markdown).

---

## 12. Roadmap chi tiết các việc còn lại

### R1. Postman + smoke cho M7-M12: ✅ ĐÃ XONG
Thêm vào `docs/postman` (collection + environment, **biến ID không có dấu nháy trong body**, chạy Newman với `--working-dir docs/postman`) và `scripts/smoke-api.js`: (a) tạo đề Reading đủ 5 dạng tự chấm, publish; (b) học viên: bắt đầu (201 rồi 200), autosave, nộp, `result` (đúng điểm, đúng đáp án), `me/attempts`; (c) đề `manual`/`after_close`: chưa công bố chỉ có trạng thái; (d) Writing: tạo essay, nộp, hàng đợi, chấm, kết quả; (e) Speaking: upload + gắn tệp, nghe qua `access-url` (giáo viên lớp 200, học viên khác 403), chấm, tệp nhận xét; (f) các lỗi chính (409 `ATTEMPT_LIMIT_REACHED`, `ATTEMPT_CLOSED`, 422 rubric...). Đồng thời cập nhật số liệu trong `HUONG_DAN`/README. Không cần quyết định.
**Đã làm (v2.5):** (a) `scripts/smoke-api.js` mục 9-15: 139 kiểm tra chạy thật trên server + MySQL. (b) **Postman nhóm 11-18** (116 request mới; nhóm 18 là M9d): mật khẩu và nhật ký đăng nhập (dùng học viên riêng để không ảnh hưởng nhóm khác), làm bài + tự chấm, chấm Writing, thống kê, thảo luận, import/export câu hỏi, import học viên; kèm 3 tệp mẫu `docs/postman/samples/` (`questions-import.xlsx`, `students-import.xlsx`, `students-invalid.xlsx`). Đã sửa 1 test cũ lỗi thời (essay đã được hỗ trợ từ M9b). Newman: **260 request / 382 kiểm tra, 0 lỗi**, chạy lần 2 trên cùng DB vẫn sạch. **Chưa làm:** Speaking trong Postman (cần tệp ghi âm thật; đã có test tự động), kiểm chứng bằng Postman Desktop. Đặc tả gốc bên dưới giữ để tham khảo.


### R2. AUTH-06 Đổi mật khẩu / đặt lại mật khẩu (P0 chức năng): ✅ ĐÃ XONG
**Đã làm:** `POST /auth/change-password` (mật khẩu hiện tại; mật khẩu mới theo quy tắc đăng ký và khác cũ; thu hồi MỌI refresh token rồi cấp phiên mới cho thiết bị đang đổi; sai mật khẩu hiện tại trả **422** để FE không nhầm với phiên hết hạn), `POST /users/:id/reset-password` (Admin; mật khẩu tạm 14 ký tự do server sinh, trả **một lần**, `no-store`; không cho chính mình), `utils/passwords.js` (`crypto.randomInt`), `userRepository.updatePasswordHash`, audit `user.change_password|reset_password` (không mật khẩu), OpenAPI, `tests/passwordManagement.test.js` (12, hai tầng), kiểm tra đột biến 11/11, smoke mục 9, `API_CONTRACT.md` (khối Mật khẩu), `HUONG_DAN` Bước 20 + bảng 6.17, `FE_HANDOFF_ATTEMPT.md` mục 16. Quên mật khẩu qua email: ngoài phạm vi.
**Giới hạn đã biết:** chưa có cờ "bắt đổi mật khẩu khi đăng nhập lần đầu" (cần cột mới trong `users`, tức đổi schema); access token cũ của thiết bị khác còn dùng được tối đa 15 phút.

### R3. M10 Thống kê (P1): ✅ ĐÃ XONG
**Đã làm:** `src/modules/analytics/aggregate.js · discussion/discussionView.js · importExport/{safeXlsx,questionExcel,importPlan,excelBuilders}.js` (hàm thuần), `analyticsRepository` (MySQL, chỉ đọc) + bản giả lập, `analyticsService`, controller, route, OpenAPI, `tests/analytics.test.js` (10 test, chạy cả hai tầng; đã thêm vào `run-integration-tests.js`), kiểm tra đột biến, hướng dẫn Bước 17 + bảng test 6.14, `API_CONTRACT.md` (khối quyết định M10), `FE_HANDOFF_ATTEMPT.md` mục 13. Không đổi schema. **Đặc tả ban đầu (giữ để tham khảo):**
`GET /analytics/overview` (Admin/Manager), `GET /classes/:id/analytics` (Admin/Manager/giáo viên của lớp), `GET /me/dashboard` (học viên); tình trạng nộp bài tập (LESSON-05). Chỉ dùng dữ liệu thật; điểm thô/%, **không band**; chỉ tính lượt **đã chấm xong** (`grading_status` ∈ `not_required|completed`); học viên chỉ thấy lượt **đã công bố**. Rà soát index.

### R4. M12 Import/Export Excel (P1): ✅ ĐÃ XONG (phần 1 và phần 2)
**Đã làm (phần 1):** `modules/importExport/` (`safeXlsx` đọc xlsx chống zip bomb, `questionExcel` cột + phân tích + lỗi theo dòng, `importPlan` quyết định import thuần, `excelBuilders` tệp mẫu/xuất + chống chèn công thức), `qbRepo.importQuestionBatch` (một transaction, khóa theo thứ tự mã) + `exportQuestions`, `importJobRepository`, `importExportService`, controller, route, validator, OpenAPI, `storage.read`, `analyticsService.classResultsExport`; `tests/importExport.test.js` (15, hai tầng), `tests/importExportUnit.test.js` (15, hàm thuần), `tests/integration/import.integration.js` (9, đồng thời MySQL); kiểm tra đột biến; `HUONG_DAN` Bước 19 + bảng 6.16; `API_CONTRACT.md` (khối quyết định M12); `FE_HANDOFF_ATTEMPT.md` mục 15. **Phần 2 (v2.5): import học viên:** `modules/importExport/studentExcel.js` (cột `email, fullName, phone, classCode`, bộ phân tích, hàm quyết định thuần `decideStudentImport`), `excelBuilders` (tệp mẫu + tệp KẾT QUẢ có mật khẩu tạm), `studentImportRepository` (MySQL: khóa dòng user theo email rồi dòng lớp theo id, cùng quy tắc sĩ số như ghi danh thủ công) + bản giả lập, `importExportService.importStudents` (chạy thử trước khi băm mật khẩu; mật khẩu tạm bcrypt cost tối đa 8), route `POST /users/import` + `GET /users/import/template` (chỉ Admin), `tests/studentImport.test.js` (15, hai tầng, gồm hai ca đồng thời), đột biến 11/11 + 1/1 SQL, smoke mục 14, `HUONG_DAN` Bước 21 + bảng 6.18, `FE_HANDOFF_ATTEMPT.md` mục 16. **Quyết định tự chốt (theo đề xuất 13.3, xem để duyệt):** chỉ Admin được import học viên; tối đa **500** dòng (thấp hơn 2000 của câu hỏi vì mỗi tài khoản mới phải băm mật khẩu); email đã có (học viên đang hoạt động) chỉ được ghi danh, KHÔNG bị đổi mật khẩu/hồ sơ; email của tài khoản không phải học viên hoặc đang khóa là lỗi; trả mật khẩu tạm ở response (JSON mặc định hoặc tệp xlsx), không lưu ở đâu. **Đặc tả ban đầu (giữ để tham khảo):**
Import câu hỏi và danh sách học viên (`.xlsx`): validate **toàn bộ trước khi ghi**, báo lỗi theo dòng, một transaction, ghi `import_jobs`; **không thực thi công thức**; giới hạn kích thước/số dòng; export chống chèn công thức (tiền tố `'` cho ô bắt đầu `=`, `+`, `-`, `@`); template được tài liệu hóa. Dữ liệu demo `backend/demo-data/question_bank_demo.json` làm mẫu.

### R5. M11 Thảo luận lớp (P1): ✅ ĐÃ XONG
**Đã làm:** `discussionRepository` (MySQL, ghi trả lời bằng một câu `INSERT ... SELECT` nguyên tử) + bản giả lập, `discussionService`, `modules/discussion/discussionView.js`, controller, route, validator, OpenAPI, `tests/discussions.test.js` (9 test, hai tầng) + `tests/integration/discussions.integration.js` (4 test đồng thời MySQL), kiểm tra đột biến, hướng dẫn Bước 18 + bảng test 6.15, `API_CONTRACT.md` (khối quyết định M11), `FE_HANDOFF_ATTEMPT.md` mục 14. Không đổi schema. **Đặc tả ban đầu (giữ để tham khảo):**
`GET/POST /classes/:id/discussions`, `GET /discussions/:id`, `POST /discussions/:id/replies`; kiểm tra thành viên lớp; kiểm duyệt (`status`).

### R6. M13 Frontend: 🟡 ĐÃ CÓ BẢN DỰNG, CẦN ĐỐI SOÁT VÀ NỐI API THẬT
**Đã có (frontend/):** React 18 + Vite (JavaScript); `src/api/client.js` (API client duy nhất: `credentials: "include"`, token chỉ ở bộ nhớ, tự refresh khi 401 và các request đồng thời dùng chung một lần refresh, lỗi ném `ApiError` theo envelope); `src/api/services.js` (hàm gọi từng endpoint, chọn mock hay thật theo cờ); `src/api/mock/*` (API mô phỏng lưu localStorage); `src/auth/` (`AuthContext`, `RequireAuth`, `roles.js`); trang theo vai trò (xem Phụ lục B); `.env.example`, `frontend/README.md`.

**Việc còn lại:**
1. Đối soát từng lời gọi của FE với `API_CONTRACT.md`/OpenAPI, sửa **chỉ trong `services.js`** theo bảng 15.1.
2. Bật từng cờ thật theo thứ tự đề xuất: questions → assessments → attempts → discussions → analytics → grading (chấm bài lệch nhiều nhất vì BE chấm theo `answerId`, FE đang chấm theo `attemptId` + `assessmentQuestionId`). Kiểm tra từng module bằng Network tab trước khi bật module tiếp theo.
3. Làm UI upload tệp (hiện chưa có) vì import Excel, bài nộp Speaking và tệp nhận xét đều cần `POST /files`.
4. Cập nhật `frontend/README.md` (đang cũ) và bổ sung/gỡ tham chiếu tới `docs/FE_PROPOSAL_QUESTIONS.md` (không có trong zip).
5. Không trộn dữ liệu thật và mock cho các thực thể liên quan nhau (ví dụ lớp thật nhưng đề mock tham chiếu `classId` giả).

### R7. M14 Hoàn thiện: 🟡 MỘT PHẦN
**Đã làm (v2.5):** ESLint 9 (`npm run lint`, `eslint.config.js`: chỉ lỗi thật, sạch), `npm run db:setup` (dựng DB không cần CLI `mysql`; từ chối ghi đè DB đã có bảng; `--with-test`; `--drop` chỉ cho DB có chữ `test` trừ khi `ALLOW_DROP=1`), `npm run files:cleanup` (tệp mồ côi cũ hơn 7 ngày, dry-run mặc định, `--apply`), API xem `login_events`. Có `tests/maintenance.test.js` (4, hai tầng); `db:setup` đã thử trên MySQL thật (từ chối ghi đè, `--drop`, `--with-test`).
**Còn lại:** kiểm chứng trên Windows + Postman Desktop; rà audit log phủ thao tác nhạy cảm; store rate limit dùng chung nếu chạy nhiều instance; đọc `registration.enabled` ở backend (cần thêm API/cách đổi); dữ liệu demo bổ sung; kịch bản bảo vệ. **P2 chưa làm:** API sắp xếp lại section/câu trong đề nháp, điểm mở rộng AI (chỉ tài liệu hóa).

### R8. M9d Trắc nghiệm chọn nhiều đáp án: ✅ ĐÃ XONG
**Đã làm (v2.6):** dạng `multiple_select` (`questionTypes.js` họ `MULTI_SELECT_TYPES`; `questionSchemas.js`: `content.selectCount` N 2-5 < số lựa chọn, `answerKey.answers` đúng N giá trị khác nhau; `autoGrade.js`: điểm một phần points/N, không trừ điểm sai, chọn quá N = 0; `attemptService.normalizeAnswer`: câu trả lời là mảng, chuẩn hóa theo thứ tự lựa chọn, chặn quá N/trùng/lạ/sai kiểu, và mảng gửi vào dạng khác nay là 422 thay vì lỗi 500; `attemptView`/`resultView`: `number`+`numberEnd` chiếm N số, `correctAnswers`, `selectedCorrectCount`; serializer `selectCount`; Excel import/export `answer = B|D`, điểm mặc định = N; điểm mặc định khi tạo câu = N; schema SQL ENUM + `sql/04_migration_m9d_multiple_select.sql`; OpenAPI; `tests/multipleSelect.test.js` (10, hai tầng); đột biến 15/15; smoke mục 15; Postman nhóm 18 (20 request); `API_CONTRACT.md` khối M9d; `QUESTION_BANK_DESIGN.md`; `HUONG_DAN` Bước 23 + bảng 6.20; `FE_HANDOFF_ATTEMPT.md` mục 18.
**Quyết định tự chốt theo thiết kế đã ghi (mục 13.2/QUESTION_BANK_DESIGN), xin duyệt:** tên dạng `multiple_select`; điểm mặc định = N (mỗi đáp án đúng 1 điểm như IELTS), `points` tùy chỉnh thì mỗi đáp án đúng = points/N; selectCount 2-5 và 3-10 lựa chọn; KHÔNG trộn lựa chọn (nhãn A-E được tham chiếu trong đề); `isCorrect` chỉ khi trọn điểm; `totalQuestions` vẫn đếm theo câu trong đề (chỉ số hiển thị chiếm N); cột Excel không thêm `selectCount` mà suy ra từ số nhãn trong `answer`.
**Chưa làm cho M9d:** giao diện FE (mục 18 của FE_HANDOFF); trộn thứ tự lựa chọn cho dạng này (cố ý không làm).

## 13. Điểm cần người dùng chốt TRƯỚC khi code (đã có đề xuất mặc định: chỉ cần xác nhận hoặc đổi)

### 13.1 Cho R2 (đổi mật khẩu): ✅ ĐÃ TRIỂN KHAI đúng các đề xuất dưới đây
1. Học viên/giáo viên **tự đổi** mật khẩu bằng mật khẩu cũ? **Đề xuất: có.** 2. Admin đặt lại mật khẩu cho người khác, trả mật khẩu tạm một lần? **Đề xuất: có.** 3. Sau khi đổi, thu hồi mọi phiên (refresh token) khác? **Đề xuất: có.** 4. Quên mật khẩu qua email? **Đề xuất: không (chưa có email).**

### 13.2 Cho R3 (thống kê): ✅ ĐÃ CHỐT và triển khai đúng các đề xuất dưới đây
1. Điểm của một học viên ở một đề khi có nhiều lượt: lấy **lượt tốt nhất** hay **mới nhất**? **Đề xuất: tốt nhất theo %, hiển thị thêm số lượt và lượt mới nhất.** 2. Lượt còn câu chờ chấm: **không tính** vào trung bình (hiển thị riêng số bài chờ chấm). **Đề xuất: có.** 3. Số liệu cần có ở tổng quan Admin/Manager: số người dùng theo vai trò, lớp đang hoạt động, lượt nộp 30 ngày gần nhất, số bài chờ chấm, % trung bình theo kỹ năng. **Đề xuất: như vậy.** 4. Hạn nộp bài tập (LESSON-05): dùng `closesAt` của đề `assignment`. **Đề xuất: có.**

### 13.3 Cho R4 (import/export): ✅ ĐÃ CHỐT; phần 1 (câu hỏi, xuất) đã triển khai đúng các đề xuất dưới đây, phần 2 (import học viên, mục 2) còn lại
1. Cột mẫu import câu hỏi: `externalId, skillCode, type, difficulty, topic, groupExternalId, prompt, options (A|B|C...), answer, acceptedAnswers (phân tách ;), maxWords, explanation, points`; hỗ trợ **5 dạng tự chấm** trước, essay/`file_submission` nhập tay. **Đề xuất: như vậy.** 2. Import học viên: cột `email, fullName, phone, classCode` (ghi danh luôn); mật khẩu tạm sinh ngẫu nhiên, trả **một lần** trong file kết quả tải về (cần R2 để người dùng tự đổi). **Đề xuất: như vậy.** 3. Giới hạn: 5 MB, 2000 dòng. **Đề xuất: như vậy.** 4. Export: câu hỏi và kết quả lớp (điểm thô/%).

### 13.4 Cho R5 (thảo luận): ✅ ĐÃ CHỐT và triển khai đúng các đề xuất dưới đây
1. Ai hiển thị/ẩn bài: giáo viên của lớp + Admin (ẩn, không xóa cứng); học viên sửa/xóa mềm bài của mình. **Đề xuất: có.** 2. Văn bản thuần, tối đa vài nghìn ký tự, **không đính kèm tệp** ở MVP. **Đề xuất: có.**

### 13.5 Khác (chưa có quyết định; giữ hiện trạng nếu không đổi)
Cấp quyền ngân hàng câu hỏi **theo từng người** hay giữ "mọi giáo viên"? (hiện: mọi giáo viên) · Có cần học viên **tự ghi danh** (mã lớp/duyệt) không? (hiện: chỉ Admin ghi danh) · Có cần API **sắp xếp lại** thứ tự câu/section trong đề nháp không? (hiện: thứ tự thêm) · Chính sách lưu trữ/xóa tệp ghi âm lâu dài? (hiện: giữ, không tự xóa).

---

## 14. Quy ước làm việc và mẹo môi trường

**Người dùng:** viết và đọc **tiếng Việt**; yêu cầu **comment trong code bằng tiếng Việt** và tài liệu tiếng Việt (prompt tiếng Anh được, không cần dịch). Có thể dùng Windows. Cần **file zip đầy đủ** để tự chạy; luôn có hướng dẫn từng bước, JSON mẫu, bảng test case. **Mọi code và việc làm phải được ghi chú giải thích đầy đủ ý đồ** (vì sao làm vậy, không chỉ làm gì) để người dùng đọc lại sau này vẫn hiểu. Người dùng phụ trách **BE + DB**; cái gì dính FE phải **ghi rõ để đồng đội FE biết** (đánh dấu **[FE]** trong `API_CONTRACT.md`, cập nhật `docs/FE_HANDOFF_ATTEMPT.md`).

**Mẹo môi trường (đã gặp, dễ mất thời gian):**
- Thư mục làm việc có thể bị dọn giữa các lượt: khôi phục từ zip. MySQL phải cài lại bằng `apt-get update && apt-get install -y mysql-server`.
- **Tiến trình nền bị dừng giữa các lệnh:** luôn dùng `bash scripts/dev/with-mysql.sh <lệnh>` (bật MySQL trong cùng lệnh). **`REBUILD=1` phải đặt trước `bash`** (đặt sau chỉ tác dụng với lệnh con, DB không dựng lại: lỗi đã từng gặp). **Sau mỗi lần sửa `sql/02_schema.sql` phải `REBUILD=1`.**
- **Một lệnh công cụ tối đa ~300 giây:** chia nhỏ (test MySQL đầy đủ ~80 giây; mỗi đột biến cần MySQL ~40-70 giây nên chạy ≤ 3 đột biến mỗi lệnh). Lệnh bị ngắt giữa chừng có thể để file nguồn dính đột biến: chạy `python3 scripts/dev/mutate.py --check`.
- `/bin/sh` là dash: không có `{a,b}`, `<( )`; dùng `bash`. Kết quả công cụ hiển thị **nhân đôi dấu `\`**; kiểm tra bằng độ dài/mã ký tự khi nghi ngờ. Khi đọc tệp có tiếng Việt bằng `cut`/`head -c` có thể cắt giữa ký tự: dùng Python hoặc công cụ xem tệp.
- `node --test --test-name-pattern` **không chạy subtest ổn định**: chạy nguyên file. `fetch` không tự viết hoa `patch`.
- Test MySQL thật: `TEST_DB=1` + `DB_*` trỏ DB có chữ "test" (script `with-mysql.sh` đặt sẵn, kể cả `JWT_ACCESS_SECRET`). `reset()` giữ các bảng tham chiếu.
- Postman: biến ID không có dấu nháy trong body; khi chạy nhiều lần đặt `AUTH_RATE_LIMIT_MAX=200` (mặc định 20/15 phút/IP, cố ý).
- Chưa có migration: sửa schema nghĩa là sửa `sql/`, repository, **bản giả lập (`memoryRepos.js`)**, test, và nhắc người dùng dựng lại DB. Bản giả lập từng thiếu hàm/viết cứng danh sách dạng câu so với bản MySQL: luôn lấy danh sách từ `questionTypes.js`, và chạy test API trên **cả hai tầng**.

---

## 15. Giới hạn đã biết và nợ kỹ thuật

### 15.1 Frontend lệch backend (phát hiện khi đối chiếu `services.js` với OpenAPI, ngày 05/12/2026)

Các adapter "thật" của 6 module FE được viết theo hợp đồng **đề xuất** lúc BE chưa làm xong; BE sau đó chọn đường dẫn/body hơi khác. Kết luận dưới đây rút ra từ **đọc code** (chưa chạy FE nối BE thật), nên cần xác nhận lại bằng Network tab khi sửa.

| FE gọi (chế độ thật) | BE thật | Việc cần sửa ở FE |
|---|---|---|
| `GET /me/assessments` (danh sách đề cho học viên) | Không có. Dùng `GET /assessments` (học viên chỉ thấy thông tin đề đã publish của lớp mình) kết hợp `GET /me/attempts` | Sửa `attemptsApi.available` |
| `GET /grading/attempts/:attemptId` | Không có. Luồng BE: `GET /grading/queue` rồi `GET /answers/:answerId` | Đổi mô hình chấm sang theo `answerId` |
| `PATCH /attempts/:id/answers/:aqId/grade` | `PATCH /answers/:answerId/grade` (`answerId` của bảng `attempt_answers`) | Đổi id và đường dẫn |
| `POST /grading/attempts/:id/finish` | Không có endpoint riêng; lượt tự chuyển `graded` khi mọi câu chấm tay đã chấm | Bỏ nút hoặc chỉ làm tải lại |
| `GET /assessments/:id/results` | Không có. Gần nhất: `GET /classes/:id/analytics` và `GET /classes/:id/results/export` | Dựng trang kết quả theo lớp từ analytics |
| `GET /discussions?classId=` | `GET /classes/:classId/discussions` | Đổi đường dẫn |
| `PATCH /discussion-replies/:id` | `PATCH /discussions/:threadId/replies/:replyId` | Thêm `threadId` |
| `POST /questions/import` body `{ rows, ... }` | Body **strict** `{ fileId, status?, dryRun? }`: phải upload `.xlsx` trước bằng `POST /files` với `purpose: "import"` | FE hiện đọc file ở trình duyệt rồi gửi từng dòng; cần đổi sang upload tệp |
| `GET /analytics/overview` | Có | Chưa đối chiếu hình dạng JSON trả về |

Khớp (không cần sửa): `start`, `get`, `saveAnswer`, `submit`, `result`, `mine` của luồng làm bài; `/questions` và `/assessments` (CRUD, publish) về đường dẫn (tên field chưa đối chiếu từng cái).

### 15.2 Các giới hạn khác

- **README gốc và `frontend/README.md` đã cũ** so với code (ghi "chưa làm" cho phần đã có). PRD này và `docs/API_CONTRACT.md` mới là nguồn đúng.
- **Zip có kèm `backend/.env`** (mật khẩu DB, `JWT_ACCESS_SECRET`, `ADMIN_PASSWORD` đã điền). File nằm trong `.gitignore` nhưng vẫn bị nén vào zip: khi chia sẻ zip phải loại `.env` và `storage/`; nếu từng chia sẻ thì đổi secret và mật khẩu.

- **Postman:** chưa phủ Speaking; chưa chạy thử trên **Postman Desktop** và **Windows**.
- **Mật khẩu tạm:** chưa có cờ buộc đổi ở lần đăng nhập đầu (cần đổi schema); mật khẩu tạm từ import dùng bcrypt cost tối đa 8 (đủ vì ~80 bit ngẫu nhiên).
- **Tệp:** bài nộp Speaking là dữ liệu riêng tư (giọng nói/hình ảnh): mọi thay đổi quyền tải phải thêm test cả hai chiều. Chưa quét virus; không có hạn mức dung lượng theo người dùng; tệp lưu cục bộ cần sao lưu cùng DB; tệp tải lên mà chưa gắn vào đâu vẫn nằm trong kho (chưa có lệnh dọn); `maxDurationSeconds` chỉ để hiển thị (server không đo được độ dài).
- **Làm bài/chấm:** quyền ghi danh chỉ kiểm tra lúc bắt đầu lượt; hai autosave song song cho cùng một câu có thể đến không đúng thứ tự (FE gửi tuần tự theo câu); lượt quá hạn chưa ai chạm tới vẫn hiện `in_progress` trong `GET /me/attempts` cho tới khi mở lại hoặc lệnh quét chạy; chấm lại không có kiểm tra phiên bản; gắn tệp bị từ chối có thể để lại một dòng câu trả lời rỗng (vô hại, chấm 0 như bỏ trống); chưa có nhận xét tổng cho cả lượt.
- **Thống kê (M10):** tính trực tiếp trên mỗi request (không cache); thống kê lớp nạp mọi lượt của lớp vào bộ nhớ rồi tính (ổn cho quy mô đồ án, nên cân nhắc SQL tổng hợp/cache nếu lớp có hàng chục nghìn lượt); chưa có biểu đồ theo thời gian (xu hướng điểm); tổng quan hệ thống và dashboard học viên có tính cả lượt của đề công khai (không thuộc lớp), còn thống kê lớp chỉ gồm đề của lớp đó; bài tập (`assignments`) chỉ có ở đề thuộc lớp.
- **Thảo luận (M11):** trả lời không sửa được (bảng không có cột thời điểm sửa); DB không phân biệt "tác giả xóa" với "moderator ẩn" (chỉ truy được qua audit `details.by`); chưa có thông báo, tìm kiếm, ghim bài, hay rate limit riêng cho đăng bài (spam chỉ bị chặn bởi rate limit chung); học viên đã `completed` vẫn viết được vì dùng chung quy tắc xem lớp.
- **Import/Export (M12):** đọc/xử lý xlsx chạy đồng bộ trong request (tệp ≤ 5 MB, ≤ 2000 dòng nên vài trăm ms; chưa có hàng đợi nền); tệp `.xlsx` import vẫn nằm trong kho tệp sau khi dùng (đã có lệnh dọn `npm run files:cleanup`; chạy định kỳ); import một câu/nhóm của chính mình bằng `externalId` đã có luôn là cập nhật nên không có "xóa" qua Excel; nhóm tạo thủ công không có `externalId` nên không tham chiếu được từ Excel; audio của nhóm Listening không gắn được qua Excel; chưa có Excel cho tiêu đề `matching` dùng chung giữa nhiều câu (mỗi câu một dòng, lặp danh sách `options`); chưa có rate limit riêng cho import (chỉ rate limit upload/chung); `IMPORT_CONFLICT` buộc người dùng thử lại (không tự retry).
- `registration.enabled` trong `system_settings` mới được seed, backend chưa đọc. ESLint đã có (`npm run lint`); chưa có migration.
- Khóa chia sẻ trên câu nguồn khi publish (`FOR SHARE OF q`) chưa có test riêng (snapshot vẫn nhất quán nhờ sao chép bằng một câu SQL).
- Rate limit trong bộ nhớ tiến trình. Access token stateless: tài khoản bị khóa dùng được token cũ tối đa 15 phút.

## 16. Rủi ro chính

| Rủi ro | Giảm thiểu |
|---|---|
| Còn nhiều việc cho nhóm 2 người | Đã có lát cắt dọc chạy được (làm bài → chấm → kết quả); ưu tiên theo mục 0.1; FE bắt đầu song song nhờ `FE_HANDOFF_ATTEMPT.md` |
| Lộ đáp án/điểm/nhận xét/tệp riêng tư | Serializer học viên + test quét khóa/giá trị + kiểm tra đột biến + test quyền tệp hai chiều |
| Lỗi đồng thời chỉ có trên MySQL thật; bản giả lập lệch SQL | Test đồng thời trên MySQL thật; chạy cùng test API trên cả hai tầng; danh sách dạng câu lấy từ `questionTypes.js` |
| FE và BE lệch contract (**đã xảy ra thật**, mục 15.1); điểm band bị hiểu nhầm | `API_CONTRACT.md` + OpenAPI là nguồn sự thật; sửa adapter ở `services.js` rồi bật cờ thật từng module; không quy đổi band |
| Lộ secret qua file zip chia sẻ | Loại `.env`, `storage/` khỏi zip; đổi secret nếu đã lộ |

---

## Phụ lục A. Định dạng 8 dạng câu hỏi (chi tiết: `docs/QUESTION_BANK_DESIGN.md`)

| Dạng | Kỹ năng | `content` (học viên thấy) | `answerKey` (chỉ staff) | Chấm |
|---|---|---|---|---|
| `multiple_choice` | listening/reading | `{ prompt, responseType:"single_choice", options:[{value,text}] (2-8) }` | `{ answer, acceptedAnswers, gradingMethod:"normalized_exact" }` | tự động |
| `true_false_not_given` | listening/reading | như trên, đúng 3 lựa chọn (TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN) | như trên | tự động |
| `fill_blank` | listening/reading | `{ prompt (có ______), responseType:"text", maxWords (1-10), placeholder? }` | như trên + `maxWords` | tự động |
| `short_answer` | listening/reading | như `fill_blank`, câu hỏi đứng riêng (không có ô trống) | như `fill_blank` | tự động |
| `matching` | listening/reading | `{ prompt, responseType:"single_choice", options (2-20, không trộn) }`, mỗi mục ghép là một câu | như trắc nghiệm | tự động |
| `essay` | writing | `{ prompt, responseType:"long_text", minWords (1-2000), maxWords?, placeholder? }` | **không có** (SQL NULL); rubric Writing do server gắn | giáo viên |
| `file_submission` | speaking | `{ prompt, responseType:"file", maxFiles (1-3, mặc định 1), allowedExtensions (mặc định mp3/wav/mp4/webm), maxDurationSeconds? }` | **không có**; rubric Speaking do server gắn | giáo viên |
| `multiple_select` | listening/reading | `{ prompt, responseType:"multi_choice", options (3-10, không trộn), selectCount (N, 2-5, < số lựa chọn) }` | `{ answers:[đúng N giá trị khác nhau], gradingMethod }` (không có `answer`/`acceptedAnswers`) | tự động, **điểm một phần** points/N, không trừ điểm sai |

Mọi schema `.strict()`: field lạ bị từ chối (chặn lẫn đáp án vào phần học viên thấy). Dữ liệu demo: `backend/demo-data/question_bank_demo.json` (20 câu, 2 nhóm).

## Phụ lục B. Cấu trúc repository

```text
ielts-elearning/
├── README.md, CLAUDE_PROMPT.md (có prompt ngắn cho phiên mới ở đầu file), .gitignore
├── docs/  PRD.md (này), API_CONTRACT.md, ASSESSMENT_DESIGN.md, QUESTION_BANK_DESIGN.md, FE_HANDOFF_ATTEMPT.md,
│          HUONG_DAN_SU_DUNG_API.md, TRY_API.md, SQL_REVIEW.md, architecture.md, postman/, archive/ (PRD v1.0 gốc, PRD v1.5 chi tiết)
├── sql/   01_create_database.sql, 02_schema.sql, 03_seed_reference_data.sql
└── backend/
    ├── src/ config, routes/v1, controllers, services, repositories, middleware, validators, utils, docs/openapi.js, container.js, app.js, server.js
    │        modules/ files/localStorage.js · questionBank/{questionTypes,questionSchemas,serializers,demoImport}.js · assessment/serializers.js
    │                 attempt/{ordering,attemptView,resultView,release}.js · grading/{autoGrade,rubrics}.js · analytics/aggregate.js
    ├── scripts/ seedAdmin.js, seedDemoQuestionBank.js, finalizeExpiredAttempts.js, cleanupOrphanFiles.js, dbSetup.js, smoke-api.js, run-tests.js, run-integration-tests.js, check-syntax.js,
    │            dev/with-mysql.sh (bật MySQL + dựng DB + chạy lệnh), dev/mutate.py (kiểm tra đột biến)
    ├── tests/ *.test.js (chạy được không cần DB; vài file cũng chạy trên MySQL thật), integration/*.integration.js, helpers/ (memoryRepos, testApp, world, attemptKit), fixtures/
    └── demo-data/ question_bank_demo.json, README.md
```

```text
frontend/                       # React 18 + Vite (JavaScript)
├── .env.example                # VITE_API_BASE_URL + 6 cờ VITE_USE_MOCK_* (mặc định true)
└── src/
    ├── main.jsx, App.jsx       # BrowserRouter + AuthProvider + route theo vai trò
    ├── api/  client.js (API client duy nhất), services.js (nơi duy nhất biết đường dẫn + cờ mock), mock/* (API mô phỏng, localStorage)
    ├── auth/ AuthContext, RequireAuth, roles.js
    └── pages/ admin, courses, classes, lessons, questions (+ import), assessments, attempts,
               grading, discussions, analytics, student (MyTests, MyResults, MyProgress), Home/Login/Register/Profile
```
