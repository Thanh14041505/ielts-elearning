# PRODUCT REQUIREMENTS DOCUMENT (PRD) v1.1

## Hệ thống E-learning hỗ trợ học và thi thử IELTS

| Thuộc tính | Nội dung |
|---|---|
| Tên đề tài | Xây dựng hệ thống E-learning hỗ trợ học và thi thử IELTS |
| Phiên bản | **1.5** (cập nhật sau khi hoàn thành M9c - Speaking `file_submission`, quyền tải tệp theo lớp, tệp nhận xét; 1.4 sau M9b; 1.3 sau M8; 1.2 sau M7; 1.1 sau M1-M6). Bản gốc: `docs/archive/PRD_v1.0_goc.md` |
| Nền tảng | Web: React + JavaScript (FE), Node.js + Express + JavaScript (BE), MySQL 8.0+ |
| Nhóm | 2 sinh viên: **người dùng (BE + Database)**, **đồng đội (phần lớn FE)** |
| Trạng thái | **Sau M9c: làm bài (ATTEMPT-01..06), tự chấm + kết quả (GRADE-01, GRADE-04), chấm tay Writing và Speaking theo rubric (GRADE-02..05), nộp tệp ghi âm/video, quyền tải tệp theo lớp và tệp nhận xét đã xong.** Chưa làm: chọn nhiều đáp án (M9d), thống kê, thảo luận, import/export Excel, frontend. **Việc dành cho FE: `docs/FE_HANDOFF_ATTEMPT.md` (học viên: mục 3-10 và 12; giáo viên chấm: mục 11-12)** |

Ký hiệu trạng thái: ✅ xong (có test) · 🟡 làm một phần · ⏳ chưa làm. Mức ưu tiên: **P0** demo luồng chính · **P1** nên có · **P2** mở rộng.

> **Cách dùng tài liệu này trong phiên làm việc mới:** đọc theo thứ tự (1) tài liệu này, (2) `docs/ASSESSMENT_DESIGN.md`, (3) `docs/API_CONTRACT.md` mục 0 (quyết định đã chốt), (4) `backend/README.md`. Mọi chi tiết còn lại nằm trong zip; **không cần đọc hết**. Mục 12 là việc cần làm tiếp, mục 13 là các điểm cần người dùng chốt trước khi code, mục 14 là quy ước và mẹo môi trường.

---

## 1. Mục tiêu và phạm vi (rút gọn so với v1.0)

Ứng dụng web học và thi thử IELTS cho bốn vai trò: **Admin, Cán bộ quản lý (Manager), Giáo viên (Teacher), Học viên (Student)**. Hỗ trợ bốn kỹ năng. Listening/Reading chấm tự động; Writing chấm bởi giáo viên; Speaking nộp video/tệp để giáo viên đánh giá. Lưu lịch sử làm bài, tiến độ, thống kê.

**Ngoài phạm vi MVP:** AI chấm điểm chính thức; thanh toán, lớp học video trực tiếp, mobile native; cam kết band IELTS chính thức. **Không quy đổi band** khi chưa có bảng quy đổi đã xác minh và có phiên bản; hiển thị điểm thô và tỉ lệ đúng.

---

## 2. Tổng quan trạng thái theo module

| Module | Trạng thái | Bằng chứng / ghi chú |
|---|---|---|
| Nền tảng (config fail-fast, lỗi chuẩn, request ID, log che dữ liệu nhạy cảm, health, Swagger, rate limit, Helmet, CORS) | ✅ | |
| SQL: 27 bảng + seed tham chiếu (MySQL 8.0.46) | ✅ | `sql/01..03`; **có thể phải thêm cột/bảng khi làm attempt** |
| Auth (register Student, login, refresh xoay vòng, logout, me) + Users/RBAC + audit | ✅ | |
| Khóa học, lớp, phân công giáo viên, ghi danh (sĩ số an toàn đồng thời), bài học, tài nguyên | ✅ | |
| Tiến độ bài học (`/me/progress`, `/classes/:id/progress`) | ✅ (theo bài học) | Chưa có tiến độ theo bài thi |
| File service (upload kiểm tra nội dung thật, tải, Range, URL có chữ ký, xóa, quyền theo bài học) | ✅ | |
| Ngân hàng câu hỏi: kỹ năng, chủ đề, nhóm câu hỏi (đoạn đọc/audio), câu hỏi **6 dạng** | ✅ | `multiple_choice`, `true_false_not_given`, `fill_blank`, `matching`, `short_answer` (M9a), **`essay` (M9b, Writing, giáo viên chấm theo rubric)**. Định nghĩa họ dạng câu hỏi tập trung ở `modules/questionBank/questionTypes.js` |
| Dạng còn lại: trắc nghiệm nhiều đáp án (M9d) | ⏳ | Cấu trúc đã chốt (mục 13.2); chưa cài |
| **Đề thi**: tạo, section, chọn câu thủ công + tự động (seed), publish + **snapshot**, khóa cấu trúc, nhân bản, lưu trữ; học viên chỉ xem thông tin đề | ✅ | Có test đồng thời trên MySQL thật |
| **Làm bài (attempt)**: bắt đầu idempotent, deadline server, autosave, nộp idempotent, tự chốt khi hết giờ, trộn câu/lựa chọn theo seed, audio bài nghe | ✅ | M7. Test đồng thời + kiểm tra đột biến trên MySQL thật. FE: `docs/FE_HANDOFF_ATTEMPT.md` |
| **Tự chấm Listening/Reading + công bố kết quả theo `releasePolicy` + lịch sử** | ✅ | M8. Test đồng thời + kiểm tra đột biến trên MySQL thật. FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 8 |
| **Chấm tay Writing** (`essay`): hàng đợi, xem bài, chấm theo rubric 4 tiêu chí IELTS, chấm lại, `graded`, công bố `after_grading` | ✅ | M9b. Test đồng thời + kiểm tra đột biến trên MySQL thật. FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 10-11 |
| **Speaking** (`file_submission`): nộp tệp ghi âm/video, rubric Speaking, quyền tải tệp theo lớp, tệp nhận xét của giáo viên | ✅ | M9c. Test đồng thời + kiểm tra đột biến trên MySQL thật. FE: `docs/FE_HANDOFF_ATTEMPT.md` mục 12 |
| Trắc nghiệm nhiều đáp án (chọn 2/3) | ⏳ | **Bước tiếp theo: M9d** (tùy chọn, 13.2 đã chốt) |
| Thống kê (overview, lớp, học viên) | ⏳ | M10 |
| Thảo luận lớp | ⏳ | M11 (bảng đã có) |
| Import/Export Excel (.xlsx) | ⏳ | M12 (bảng `import_jobs` đã có, chưa dùng) |
| Frontend (React/Vite scaffold, đồng đội làm giao diện) | ⏳ | M13 |
| Tài liệu, Postman, smoke test, hướng dẫn chạy | ✅ | `docs/HUONG_DAN_SU_DUNG_API.md` |

**Số liệu hiện tại (sau M9c):** 77 thao tác API / 56 đường dẫn (Swagger tại `/api/v1/docs`; M9c thêm gắn/gỡ tệp bài nộp và tệp nhận xét); 27 bảng (M9c thêm cột sinh + khóa UNIQUE vào `attempt_files`: **phải dựng lại DB khi nâng cấp từ M9b**); kiểm tra cú pháp 127 file; test đơn vị 194; test trên MySQL thật 182 (gồm test API làm bài/kết quả/dạng câu/chấm tay/Speaking chạy lại trên DB thật + 25 test đồng thời/ràng buộc); kiểm tra đột biến: M7 20/20, M8 20/20, M9a 9/9, M9b 19/21 (2 tương đương), M9c 20/20 bị bắt. **Smoke (78) và Postman (164 request / 246 kiểm tra) chưa được mở rộng cho M7-M9c** (còn là việc tồn đọng, xem mục 15); `npm audit` chạy lại sau M9c: 0 lỗ hổng (không thêm thư viện).

---

## 3. Người dùng và ma trận quyền (đã triển khai, kiểm chứng bằng test)

| Chức năng | Admin | Manager | Teacher | Student |
|---|---|---|---|---|
| Người dùng, vai trò, khóa/mở tài khoản | toàn quyền | ✗ | ✗ (tự sửa fullName/phone) | ✗ (tự sửa fullName/phone) |
| Khóa học, lớp, phân công GV, ghi danh | toàn quyền | xem tất cả | xem lớp/khóa **được phân công** | xem lớp **đang ghi danh**, khóa đã publish |
| Bài học, tài nguyên | toàn quyền | xem | tạo/sửa trong khóa học có **dạy một lớp** | xem bài **đã publish**; ghi tiến độ của mình |
| Tệp | toàn quyền | xem | tải lên (tài liệu, audio, nhận xét, import); tải theo quan hệ | tải lên **bài nộp**; tải theo quan hệ |
| Ngân hàng câu hỏi (chứa **đáp án**) | toàn quyền | **chỉ xem** (kể cả đáp án) | tạo; thấy mục **đã publish của mọi người + của mình**; **chỉ sửa mục của mình** | **không vào** (403) |
| Đề thi | toàn quyền, kể cả đề công khai | **chỉ xem** | tạo/sửa/publish đề **cho lớp mình dạy**; đề công khai chỉ xem khi đã publish | chỉ xem **thông tin** đề đã publish của lớp mình (hoặc công khai), **không có câu hỏi/đáp án** |
| Làm bài, nộp bài | ✗ | ✗ | ✗ | ⏳ M7 |
| Chấm Writing/Speaking | điều phối | theo dõi | chấm bài **lớp mình dạy** | xem feedback đã công bố ⏳ |
| Thống kê | toàn hệ thống | toàn hệ thống | lớp mình dạy | của bản thân ⏳ |

**Quy tắc bảo mật đã chốt:** mọi endpoint kiểm tra quyền ở **server** (vai trò + tài nguyên/phân công); UI ẩn nút không phải là phân quyền. Truy cập tài nguyên ngoài phạm vi: **403**; không tồn tại: **404**; riêng nháp/lưu trữ đối với học viên: **404** (không tiết lộ sự tồn tại).

---

## 4. Yêu cầu chức năng và trạng thái

### 4.1 Tài khoản, xác thực
| ID | Yêu cầu | Ưu tiên | TT | Ghi chú triển khai |
|---|---|---|---|---|
| AUTH-01 | Đăng nhập/đăng xuất | P0 | ✅ | Access token JWT 15 phút (Bearer); refresh token opaque trong cookie HttpOnly, DB lưu SHA-256, **xoay vòng + phát hiện dùng lại** |
| AUTH-02 | Chỉ Student tự đăng ký; vai trò cao do Admin cấp | P0 | ✅ | Field lạ (`roleCode`, `role_id`) bị 422 |
| AUTH-03 | Admin tạo/sửa/khóa/mở khóa, gán vai trò | P0 | ✅ | Admin không tự đổi vai trò/khóa chính mình; khóa thu hồi refresh token |
| AUTH-04 | Kiểm tra vai trò và phạm vi dữ liệu | P0 | ✅ | `accessPolicy`, scope trong SQL |
| AUTH-05 | Ghi nhận đăng nhập thành công/thất bại | P1 | ✅ | Bảng `login_events` có ghi; **chưa có API xem** |

### 4.2 Khóa học, lớp, bài học
| ID | Yêu cầu | Ưu tiên | TT |
|---|---|---|---|
| COURSE-01, CLASS-01..05 | Khóa học, lớp (tách biệt), phân công nhiều giáo viên, ghi danh, giáo viên chỉ lớp mình, Manager xem tất cả | P0/P1 | ✅ |
| LESSON-01..04 | Bài học, tài nguyên (link + tệp), học viên xem bài đã publish, trạng thái học + vị trí video | P0/P1 | ✅ |
| LESSON-05 | Giao bài tập có hạn nộp; xem tình trạng nộp | P1 | ⏳ (phụ thuộc M7/M10: dùng đề loại `assignment`) |

### 4.3 Ngân hàng câu hỏi
| ID | Yêu cầu | Ưu tiên | TT | Ghi chú |
|---|---|---|---|---|
| QB-01 | Tạo/xem/sửa/lưu trữ câu hỏi (kỹ năng, chủ đề, độ khó, người tạo, nháp/publish) | P0 | ✅ | Lưu trữ bằng `status: archived`, không xóa cứng |
| QB-02 | Các dạng: trắc nghiệm 4 đáp án, điền đáp án, T/F/NG, ghép nối, trả lời ngắn, essay/tải tệp | P0 | 🟡 | **7/7 dạng**. Trắc nghiệm hiện 2-8 lựa chọn |
| QB-03 | Nhóm câu hỏi dùng chung đoạn đọc/hướng dẫn; Listening có audio | P0 | ✅ | Audio chỉ cho nhóm listening, tệp của chính mình |
| QB-04 | Đáp án chuẩn, đáp án chấp nhận, giải thích, rubric tách khỏi dữ liệu học viên | P0 | 🟡 | Đáp án + giải thích ✅ (serializer danh sách trắng). **Rubric: cột có, chưa có schema/API** (cần cho Writing) |
| QB-05 | Import/export Excel, báo lỗi theo dòng | P1 | ⏳ | M12 |
| QB-06 | Lọc theo kỹ năng, chủ đề, độ khó, dạng, trạng thái | P1 | ✅ | Tìm trong đề bài không phân biệt hoa/thường |

### 4.4 Đề thi
| ID | Yêu cầu | Ưu tiên | TT | Ghi chú |
|---|---|---|---|---|
| ASSESS-01 | Hoạt động loại luyện tập / bài tập / thi thử | P0 | ✅ | `practice | assignment | mock_test` |
| ASSESS-02 | Section với kỹ năng, hướng dẫn, thứ tự, thời lượng tùy chọn; full test nhiều kỹ năng | P0 | ✅ | **Chưa có API sắp xếp lại** section/câu (thứ tự theo thứ tự thêm) |
| ASSESS-03 | Chọn câu thủ công hoặc tự động theo tiêu chí | P0 | ✅ | Tự động có `seed` tái lập; theo câu hoặc theo nhóm |
| ASSESS-04 | Publish đóng băng nội dung/đáp án/rubric/điểm | P0 | ✅ | Snapshot trong 1 transaction; kiểm chứng bằng test đột biến và test đồng thời |
| ASSESS-05 | Thời gian, mở/đóng, số lần làm, chính sách công bố đáp án | P0 | 🟡 | Thời gian, mở/đóng, số lượt, trộn: **có hiệu lực từ M7**. `releasePolicy`/`resultsReleased`: đã lưu và bảo vệ, **có hiệu lực khi làm M8** |
| ASSESS-06 | Chỉ học viên đúng lớp/khóa làm được; luyện tập công khai do Admin | P0 | ✅ | Xem thông tin đề ✅; chặn bắt đầu làm bài ✅ (M7: đúng lớp/đề công khai, cửa sổ mở/đóng, số lượt) |

### 4.5 Làm bài có thời gian (✅ M7, P0)
| ID | Yêu cầu | TT |
|---|---|---|
| ATTEMPT-01 | Học viên bắt đầu lượt làm; **server** tạo thời điểm bắt đầu và deadline | ✅ `deadline = min(bắt đầu + thời lượng, closesAt)` |
| ATTEMPT-02 | Autosave câu trả lời qua API, an toàn khi retry | ✅ upsert; kiểm tra theo dạng câu |
| ATTEMPT-03 | Từ chối hoặc xử lý nhất quán dữ liệu gửi sau deadline; không tin đồng hồ trình duyệt | ✅ ân hạn 5s, sau đó 409 `ATTEMPT_CLOSED` |
| ATTEMPT-04 | Khi nộp hoặc hết giờ: lưu, chốt trạng thái, khóa chỉnh sửa | ✅ `submitted` / `auto_submitted` (lazy + `npm run attempts:finalize`) |
| ATTEMPT-05 | Bắt đầu/nộp **idempotent**, chống tạo bản ghi trùng khi client retry | ✅ UNIQUE ở DB + khóa dòng; test đồng thời |
| ATTEMPT-06 | Endpoint cho học viên **không** trả đáp án/rubric trước thời điểm công bố | ✅ `attemptView` (danh sách trắng + snapshot); test quét khóa và giá trị |

### 4.6 Chấm điểm và kết quả (✅ M8 tự chấm; ✅ M9b chấm tay Writing; ✅ M9c Speaking)
| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| GRADE-01 | Tự chấm Listening/Reading (`normalized_exact`: bỏ khoảng trắng thừa, không phân biệt hoa/thường, `acceptedAnswers`, giới hạn số từ) | P0 ✅ M8 (chấm trong transaction chốt, từ snapshot) |
| GRADE-02 | Writing/Speaking vào hàng đợi chấm; giáo viên nhập điểm, nhận xét, đính kèm tệp | P0 ✅ M9b (Writing: hàng đợi, điểm theo rubric, nhận xét bằng chữ) + M9c (Speaking: hàng đợi theo số tệp, tệp nhận xét tối đa 3 tệp/câu) |
| GRADE-03 | Chỉ giáo viên có quyền trong lớp mới chấm; lưu người chấm và thời điểm | P0 ✅ M9b (Admin + giáo viên của lớp; Manager chỉ xem; ghi `graded_by`/`graded_at` + audit) |
| GRADE-04 | Học viên chỉ xem kết quả/đáp án theo `releasePolicy` + trạng thái chấm | P0 ✅ M8 (chưa công bố: chỉ trạng thái; có test quét khóa/giá trị) |
| GRADE-05 | Rubric theo tiêu chí cho Writing/Speaking | P1 ✅ M9b (Writing: 4 tiêu chí IELTS) + M9c (Speaking: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation); 0-9 bước 0,5, lưu trong snapshot |
| GRADE-06 | Quy đổi band: chỉ khi có bảng đã xác minh, có phiên bản, gắn nhãn "ước tính" | P1 (chưa có bảng nên **không làm**) |

### 4.7 Tệp
| ID | Yêu cầu | TT |
|---|---|---|
| FILE-01..05 | Upload theo mục đích/quyền; metadata ở MySQL, nhị phân qua adapter lưu trữ; kiểm tra kích thước + đuôi + **nội dung thật (magic bytes)** + quyền; tải qua endpoint có kiểm quyền; hỗ trợ Word/PowerPoint/PDF/Excel/mp3/wav/mp4/webm | ✅ |

Quan hệ truy cập tệp hiện có: người tải lên, Admin, Manager, `public`, và **tệp gắn vào bài học đã publish** (cho học viên đã ghi danh / giáo viên dạy khóa học). **Mặc định từ chối.** Các quan hệ **chưa có (phải thêm ở M7/M9):** audio của đề thi cho học viên đang có lượt làm; tệp nộp bài (`submission`) cho giáo viên của lớp; tệp nhận xét cho học viên khi được công bố.

### 4.8 Tiến độ, báo cáo, giao tiếp, import/export, AI
| ID | Yêu cầu | Ưu tiên | TT |
|---|---|---|---|
| PROGRESS-01 | Lưu hoàn thành bài học và lịch sử làm bài | P0 | 🟡 (bài học ✅, lịch sử làm bài ⏳) |
| PROGRESS-02 | Lưu điểm, thời gian làm, trạng thái nộp, chờ chấm/đã chấm | P0 | ⏳ |
| PROGRESS-03 | Manager xem số học viên, bài đã làm, tỷ lệ hoàn thành, tổng quan điểm theo khóa/lớp | P1 | 🟡 (tiến độ bài học ✅; điểm ⏳) |
| PROGRESS-04 | Giáo viên xem tiến độ, bài chưa nộp, hàng đợi chấm | P1 | 🟡 (tiến độ ✅; còn lại ⏳) |
| PROGRESS-05 | Học viên: dashboard cá nhân, lịch sử, feedback đã công bố | P1 | 🟡 (`/me/progress` ✅; còn lại ⏳) |
| COMM-01/02 | Thảo luận trong lớp; kiểm tra thành viên lớp | P1 | ⏳ |
| IO-01/02 | Import/export `.xlsx`; validate trước khi ghi, báo lỗi theo dòng, không tạo dữ liệu dở dang | P1 | ⏳ |
| AI-01..03 | Điểm mở rộng cho AI; thống kê dựa trên dữ liệu thật; không giả lập AI | P2 | ⏳ (thuộc về thống kê M10) |

---

## 5. Quy tắc nghiệp vụ quan trọng và trạng thái

1. **Phân quyền phía server** ✅. 2. **Đăng ký công khai chỉ tạo Student** ✅.
3. **Đáp án riêng tư** ✅ cho ngân hàng và đề thi (serializer danh sách trắng, test quét khóa/giá trị). ✅ đã giữ khi làm bài (M7) và ở kết quả (M8: chưa công bố thì không có điểm/đáp án/giải thích).
4. **Deadline do server** ✅ M7. **Nộp bài idempotent** ✅ M7.
5. **Đóng băng đề** ✅ (snapshot lúc publish; sửa/lưu trữ câu gốc không đổi đề).
6. **Điểm Writing/Speaking do giáo viên nhập; không giả lập AI** ✅ M9b (Writing) và M9c (Speaking): điểm theo rubric do giáo viên nhập; không có điểm tự động.
7. **Không xóa cứng dữ liệu có lịch sử** ✅: khóa học, lớp, câu hỏi, nhóm, đề, user, tệp dùng `status`/lưu trữ. Chỉ xóa thật: bản ghi nháp (section/câu của đề nháp), tài nguyên bài học, phân công giáo viên, tệp chưa dùng (xóa mềm trong DB).
8. **Ghi danh** ✅ (học viên chỉ làm hoạt động của lớp đang học, trừ luyện tập công khai do Admin).
9. **Import không thực thi công thức Excel** ⏳ M12.
10. **Tệp dùng khóa do hệ thống sinh; không tin đường dẫn/tên client** ✅.
11. **Không hard-code bảng quy đổi band** ✅ (chưa có).

---

## 6. Kiến trúc và quyết định kỹ thuật đã chốt

- **Modular monolith**, REST JSON `/api/v1`. Node.js ≥ 20.11 (đã thử 22), Express 4, `mysql2/promise` (pool, tham số hóa), Zod 4, JavaScript CommonJS (không TypeScript).
- **Phân lớp:** `routes → validators → middleware (authenticate/authorize/validate) → controllers (chỉ ánh xạ HTTP) → services (nghiệp vụ, quyền theo tài nguyên) → repositories (toàn bộ SQL)`. Nối dây ở `src/container.js`. Quyền theo tài nguyên tập trung ở `services/accessPolicy.js` và trong từng service.
- **Test hai tầng:** repository **giả lập trong bộ nhớ** (`tests/helpers/memoryRepos.js`, chạy nhanh, không cần MySQL) **và MySQL thật** (`TEST_DB=1`); cùng một bộ test API chạy trên cả hai để chứng minh bản giả lập khớp SQL.
- **Token:** JWT HS256 15 phút (stateless: tài khoản vừa bị khóa dùng được token cũ tối đa 15 phút, refresh bị chặn ngay). Refresh opaque, cookie `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`.
- **Thời gian:** DB và JS đều UTC (`timezone: 'Z'`, `SET time_zone='+00:00'`); API nhận/trả ISO 8601; **thời điểm gửi lên phải có múi giờ**; ngày (`DATE`) trả chuỗi `YYYY-MM-DD`.
- **Mã lỗi:** validate sai `422 VALIDATION_ERROR` (`details: [{in, field, message}]`); JSON hỏng `400`; `401 UNAUTHENTICATED`; `403 FORBIDDEN`/`ACCOUNT_LOCKED`; `404`; `409` với mã `CONFLICT`, `ALREADY_ENROLLED`, `CLASS_FULL`, `CLASS_CAPACITY_TOO_LOW`, `POSITION_TAKEN`, `QUESTION_ALREADY_ADDED`, `ASSESSMENT_NOT_DRAFT`, `ASSESSMENT_PUBLISHED`, `ASSESSMENT_ARCHIVED`, `FILE_IN_USE`; `413 FILE_TOO_LARGE`; `415 FILE_TYPE_NOT_ALLOWED`; `429 RATE_LIMITED`; `500 INTERNAL_ERROR` (không lộ chi tiết). Envelope: `{ data }`, `{ data, pagination }`, `{ error: {code, message, details}, requestId }`.
- **Quy ước JSON:** API **camelCase**; JSON bên trong `content_json`/`answer_key_json` cũng camelCase (`responseType`, `maxWords`, `acceptedAnswers`, `gradingMethod`). ID luôn là **số**, không phải chuỗi.
- **Hai mặt nhìn dữ liệu:** staff (có đáp án) và học viên (danh sách trắng field). Mọi API trả câu hỏi cho học viên **phải** đi qua `modules/questionBank/serializers.js` (`toStudentQuestion`, `toStudentGroup`).
- **Snapshot đề:** `repositories/assessmentRepository.js#publish`. Khóa độc quyền dòng đề + khóa chia sẻ câu nguồn; sửa cấu trúc nháp giữ khóa chia sẻ cùng dòng (`inDraftTx`).
- **Tạo đề tự động:** `seededRandom` (mulberry32), seed lưu trong `selection_criteria_json`.
- **Lưu trữ tệp:** adapter `modules/files/localStorage.js` (đổi sang object storage sau này chỉ cần adapter mới). `file-type@^21` (ghim để chạy Node 20), `multer@^2.5.0`.
- **Tệp phát cho `<audio>`:** URL có chữ ký sống ngắn (`POST /files/:id/access-url`), khóa ký **dẫn xuất riêng** khỏi `JWT_ACCESS_SECRET`, quyền kiểm tra lại mỗi lần dùng.
- **Rate limit:** theo IP, **lưu trong bộ nhớ tiến trình** (đủ cho 1 instance; nhiều instance cần store dùng chung).

---

## 7. Mô hình dữ liệu (27 bảng) và khác biệt so với v1.0

Nhóm bảng: **Identity** `roles, users, refresh_tokens, login_events` · **Học tập** `courses, classes, class_teachers, class_enrollments, lessons, lesson_resources, lesson_progress, files` · **Ngân hàng** `skills, topics, question_groups, questions` · **Đề** `assessments, assessment_sections, assessment_questions` · **Làm bài** `assessment_attempts, attempt_answers` (dùng từ M7), `attempt_files` (chưa dùng, M9) · **Khác** `discussion_threads, discussion_replies` (chưa dùng), `import_jobs` (chưa dùng), `audit_logs`, `system_settings`.

Khác biệt chính so với đề xuất ban đầu (đã gộp có chọn lọc từ bản schema do ChatGPT soạn; xem `docs/SQL_REVIEW.md`):
- Mã vai trò **chữ thường** (`admin|manager|teacher|student`); collation `utf8mb4_unicode_ci`; email 254 ký tự; `users.status`: `active|locked|archived`.
- `class_enrollments.status`: `active|withdrawn|completed` (không có `pending`: chưa có luồng tự ghi danh).
- `files`: thêm `access_level (private|class|public)`, `purpose`, `status`, `sha256`, `extension`, `storage_driver`.
- `questions`: thêm `external_id` (UNIQUE, để import lặp lại không trùng), `group_position`; `question_groups.external_id`; `topics.slug`; `system_settings.value_json` (JSON có kiểu).
- `assessments`: thêm `selection_criteria_json`, `randomize_questions`, `shuffle_options`, `is_public_practice`, `release_policy`, `results_released`. `assessment_questions`: snapshot gồm `content/answer_key/rubric/group_snapshot_json`, `explanation_snapshot`, `question_type`, `points`.
- `assessment_attempts`: có sẵn `status (in_progress|submitted|auto_submitted|graded)`, `started_at`, `deadline_at`, `submitted_at`, `time_spent_seconds`, `objective_score`, `teacher_score`, `total_score`, `max_score`, `grading_status (not_required|pending|partial|completed)`, `overall_feedback`, `graded_by/at`; **UNIQUE (assessment_id, student_id, attempt_no)** để chống tạo trùng. `attempt_answers`: UNIQUE `(attempt_id, assessment_question_id)` (autosave dùng upsert), có `answer_json`, `auto_score`, `manual_score`, `final_score`, `feedback`, `rubric_scores_json`, `grading_status`. `attempt_files.kind`: `submission|feedback`. **M7 đã thêm vào `assessment_attempts`:** `shuffle_seed INT UNSIGNED NOT NULL` (seed trộn câu/lựa chọn, sinh một lần lúc bắt đầu) và cột sinh `open_flag` + `UNIQUE (assessment_id, student_id, open_flag)` để DB đảm bảo tối đa một lượt `in_progress` mỗi học viên mỗi đề. **Nâng cấp từ M6 phải `DROP DATABASE` rồi chạy lại 3 file SQL** (dự án chưa dùng migration).
- Toàn bộ `DATETIME` lưu UTC (không dùng `TIMESTAMP`).

---

## 8. API đã triển khai (tóm tắt; chi tiết ở Swagger và `docs/API_CONTRACT.md`)

| Nhóm | Endpoint |
|---|---|
| Health, docs | `GET /health`, `GET /openapi.json`, `/docs` |
| Auth | `POST /auth/register|login|refresh|logout`, `GET /auth/me` |
| Users | `GET/POST /users`, `GET/PATCH /users/:id`, `PATCH /users/:id/status` |
| Học tập | `/courses`, `/classes` (+ `/teachers`, `/enrollments`, `/progress`), `/courses/:id/lessons`, `/lessons/:id` (+ `/resources`, `/progress`), `/me/progress`, `/me/classes/:id/progress` |
| Tệp | `POST/GET /files`, `GET/DELETE /files/:id`, `GET /files/:id/download`, `POST /files/:id/access-url`, `GET /files/:id/content?token=` |
| Ngân hàng câu hỏi | `GET /skills`, `GET/POST /topics`, `GET/POST /question-groups`, `GET/PATCH /question-groups/:id`, `GET/POST /questions`, `GET/PATCH /questions/:id` |
| Làm bài (M7, chỉ học viên) | `POST /assessments/:id/attempts`, `GET /attempts/:id`, `PUT /attempts/:id/answers/:assessmentQuestionId`, `POST /attempts/:id/submit` |
| Đề thi | `GET/POST /assessments`, `GET/PATCH /assessments/:id`, `POST /assessments/:id/sections`, `PATCH/DELETE .../sections/:sectionId`, `POST .../sections/:sectionId/questions`, `DELETE .../questions/:assessmentQuestionId`, `POST .../generate`, `POST .../publish`, `POST .../duplicate` |

**Chưa có (theo `API_CONTRACT.md` mục 6-8):** `GET /attempts/:id/result`, `GET /me/attempts`, `GET /grading/queue`, `PATCH /answers/:id/grade`, `GET /analytics/overview`, thảo luận, `/questions/import|export`.

---

## 9. Yêu cầu phi chức năng và trạng thái

- **Bảo mật** ✅: bcrypt (cost 12, mật khẩu ≤ 72 byte), SQL tham số hóa, Zod ở server cho body/params/query, Helmet, CORS allowlist, rate limit auth và upload, `.env.example` chỉ có placeholder, log che mật khẩu/token/đáp án, audit không chứa nội dung câu hỏi/đáp án, URL chỉ http/https cho tài nguyên.
- **Độ tin cậy** 🟡: transaction cho ghi danh (khóa sĩ số), xoay vòng refresh token, publish + snapshot, lưu nhóm câu hỏi; có test đồng thời. **Tự nộp khi hết giờ ✅ M7** (lazy + lệnh quét).
- **Hiệu năng** ✅: phân trang (tối đa 100), connection pool, index theo truy vấn phổ biến.
- **Bảo trì** ✅: mỗi module rõ trách nhiệm, comment tiếng Việt cho quy tắc không hiển nhiên.
- **Khả năng tích hợp** ✅: OpenAPI + Postman collection + `docs/API_CONTRACT.md`; FE đọc base URL từ biến môi trường (⏳ khi có FE).

---

## 10. Kiểm thử và chất lượng (đã áp dụng cho M1-M6; **giữ nguyên quy trình cho các milestone sau**)

| Lệnh (trong `backend/`) | Cần MySQL | Kết quả hiện tại |
|---|---|---|
| `npm run check` | không | 99 file, 0 lỗi |
| `npm test` | không (repo giả lập) | 124/124 |
| `npm run test:integration` | có (DB test riêng; script từ chối nếu `DB_NAME` không chứa "test") | 98/98 (gồm test đồng thời) |
| `npm run smoke` | có + server đang chạy | 78/78 |
| Postman/Newman (`docs/postman`) | có + server đang chạy | 164 request, 246 kiểm tra, 0 lỗi |

**Quy trình kiểm chứng đã dùng (nên tiếp tục):** (1) mọi test API chạy trên cả bản giả lập lẫn MySQL thật; (2) **kiểm tra đột biến** thủ công: cố ý phá từng kiểm soát bảo mật/nghiệp vụ rồi xem test có bắt không (đã phát hiện nhiều lỗ hổng test); (3) chạy 2 lần liên tiếp để chắc test lặp lại được; (4) chạy lại đúng các khối JSON trong hướng dẫn để chắc tài liệu đúng; (5) kiểm tra lại từ file zip giải nén vào thư mục trống; (6) rà số liệu cũ trong tài liệu trước khi đóng gói.

---

## 11. Quyết định thiết kế đã chốt cần nhớ (tránh quyết định lại)

- Giáo viên có quyền ngân hàng chung (tất cả giáo viên); PRD nhắc "nếu Admin cấp" nhưng **chưa có cơ chế cấp theo người**.
- **Chưa có tự ghi danh** của học viên; Admin ghi danh. Học viên từng rút được kích hoạt lại cùng bản ghi.
- Đề công khai chỉ Admin tạo, loại `practice`, không thuộc lớp.
- Sửa đề đã publish chỉ qua nhân bản; sau publish chỉ đổi được tiêu đề/mô tả/hướng dẫn/`opensAt`/`closesAt`/`releasePolicy`/`resultsReleased`/`maxAttempts` (chỉ tăng).
- Câu hỏi: `skillCode` và `type` không đổi sau khi tạo; dạng chấm tự động chỉ cho `listening`/`reading`; nhóm chỉ nhận câu cùng kỹ năng; vị trí trong nhóm không trùng (câu lưu trữ nhả vị trí).
- Điểm: không quy đổi band; hiển thị điểm thô/tỉ lệ đúng.
- Tài nguyên bài học chỉ nhận URL `http/https`; nội dung bài học là văn bản thuần (FE phải sanitize nếu render HTML/Markdown).

---

## 12. Roadmap: việc cần làm tiếp (theo thứ tự đề xuất)

Mỗi milestone kết thúc bằng: test hai tầng + đột biến + smoke/Postman mở rộng + OpenAPI + cập nhật `API_CONTRACT.md`/hướng dẫn + zip.

### M7. Làm bài có thời gian (P0) ✅ **ĐÃ XONG** (giữ lại để tham chiếu; thiết kế đã chốt nằm ở `docs/API_CONTRACT.md` "Quyết định Làm bài")
- `POST /assessments/:id/attempts`: bắt đầu (idempotent: trả lại lượt `in_progress` hiện có). Kiểm tra: đề `published`, học viên đúng lớp/công khai, **đang trong cửa sổ mở**, chưa vượt `maxAttempts`. Tạo lượt với `started_at`, `deadline_at` **do server tính**. Trả nội dung câu hỏi qua `toStudentQuestion`/`toStudentGroup` **từ snapshot** (không có đáp án/giải thích), thứ tự trộn theo seed lưu trong lượt nếu `randomizeQuestions`/`shuffleOptions`.
- `GET /attempts/:id` (tiếp tục làm bài: câu hỏi + câu trả lời đã lưu + thời gian còn lại do server tính).
- `PUT /attempts/:id/answers/:assessmentQuestionId`: autosave **upsert**, kiểm tra theo dạng câu hỏi, chấp nhận trễ `attempt.autosave_grace_seconds` (mặc định 5 giây, đã có trong `system_settings`), từ chối sau đó và sau khi nộp.
- `POST /attempts/:id/submit`: **idempotent**; chốt khi quá hạn thành `auto_submitted`. Tự chốt khi có request chạm tới (lazy finalize) + lệnh quét định kỳ (`npm run attempts:finalize`).
- Mở rộng `fileService.canAccess`: **audio của nhóm trong đề** cho học viên có lượt làm; (tệp nộp bài ở M9).
- Test bắt buộc: deadline bằng đồng hồ giả (`clock` đã có sẵn trong test helper), nộp hai lần, autosave retry, autosave sau deadline, vượt số lượt, đề chưa mở/đã đóng, học viên khác lớp, **không lộ đáp án** (quét khóa và giá trị), thứ tự trộn ổn định, **đồng thời** (hai request bắt đầu, nộp song song autosave) trên MySQL thật.

### M8. Tự chấm và kết quả (P0) ✅ **ĐÃ XONG** (thiết kế đã chốt: `docs/API_CONTRACT.md` "Quyết định Tự chấm và Kết quả")
- Hàm chấm thuần cho 5 dạng tự chấm (`normalized_exact`; matching như trắc nghiệm, short_answer như fill_blank), kiểm tra bằng 20 câu demo; tính `objective_score`, `max_score`, `grading_status`, `time_spent_seconds`.
- `GET /attempts/:id/result`, `GET /me/attempts`: **công bố theo `releasePolicy`** (`after_submit | after_grading | after_close | manual` + `results_released`), server kiểm tra mọi lần trả đáp án/giải thích. Trước thời điểm công bố chỉ trả trạng thái.
- Test chống lộ đáp án trước khi nộp và trước khi công bố; kết quả bất biến khi sửa câu gốc.

### M9. Dạng câu hỏi còn lại + chấm thủ công (P0): M9a ✅, M9b ✅, M9c ✅ xong; còn **M9d** (chọn nhiều đáp án, tùy chọn)
- Chốt và cài schema cho `matching`, `short_answer`, `essay`, `file_submission` (mục 13.2); rubric Writing/Speaking.
- `GET /grading/queue` (giáo viên: bài thuộc lớp mình dạy), `PATCH /answers/:id/grade` (điểm, nhận xét, rubric theo tiêu chí, tệp nhận xét `attempt_files.kind=feedback`), người chấm + thời điểm, cập nhật trạng thái lượt.
- Tệp nộp bài (`submission`) gắn vào câu trả lời; quan hệ truy cập tệp cho giáo viên của lớp và học viên.

### M10. Thống kê (P1)
`GET /analytics/overview` (Admin/Manager), thống kê lớp (điểm trung bình, hoàn thành, bài chưa nộp), dashboard học viên (lịch sử, điểm, feedback đã công bố). Chỉ dùng dữ liệu thật (AI-02). Rà soát index.

### M11. Thảo luận lớp (P1)
`GET/POST /classes/:id/discussions`, `POST /discussions/:id/replies`; kiểm tra thành viên lớp; kiểm duyệt (`status`).

### M12. Import/Export Excel (P1)
Import câu hỏi và danh sách học viên (`.xlsx`): validate **toàn bộ trước khi ghi**, báo lỗi theo dòng, một transaction, ghi `import_jobs`; **không thực thi công thức**; giới hạn kích thước/số dòng; export an toàn trước tấn công chèn công thức (tiền tố ký tự đầu `=`, `+`, `-`, `@`). Template được tài liệu hóa.

### M13. Frontend scaffold và bàn giao (P0 cho nhóm, nhưng đồng đội làm giao diện)
React + Vite (JavaScript): API client dùng chung (`credentials: "include"`, tự refresh khi 401, hiển thị lỗi theo envelope), route guard theo vai trò, trang placeholder đánh dấu rõ (Login, Dashboard, Courses/Classes, Lessons, Question Bank, Assessments, Attempt, Results, Grading), `.env.example`, README `frontend/`. Bộ chạy tay `HUONG_DAN` đã làm sẵn cho BE.

### M14. Hoàn thiện (P1)
ESLint; `npm run db:setup` (tạo DB chính + test không cần CLI `mysql`, hữu ích cho Windows); kiểm chứng trên Windows và Postman Desktop; rà audit log phủ thao tác nhạy cảm; store rate limit dùng chung nếu cần; ghi chú triển khai; dữ liệu demo; kịch bản bảo vệ.

**P2:** điểm mở rộng AI (chỉ tài liệu hóa nếu còn thời gian), sắp xếp lại thứ tự section/câu trong đề nháp, API xem `login_events`.

---

## 13. Điểm cần người dùng chốt TRƯỚC khi code

### 13.1 Cho M7 và M8 (làm bài và kết quả)
**Đã chốt và cài đặt ở M7:** mục 1, 2, 3, 4, 5, 6, 8 (kèm các chi tiết: chỉ trộn trong section, câu cùng nhóm đứng liền nhau, `shuffleOptions` chỉ cho `multiple_choice`; tự chốt thì `submitted_at = deadline_at`; đề không có `timeLimitMinutes` thì tổng thời lượng section nếu section nào cũng có, không thì theo `closesAt`, không có nữa thì không deadline). **Mục 7 cũng đã chốt và cài đặt ở M8:** `after_submit` = sau khi nộp; `after_grading` = sau khi chấm xong; `after_close` = sau `closesAt` (đề không có `closesAt` thì không bao giờ tự công bố, dùng `manual`); `manual` = khi giáo viên công bố; `resultsReleased = true` công bố sớm cho mọi chính sách. **Không còn mục nào mở cho M7-M8.**

(Bảng gốc, giữ để tham chiếu.)
| # | Câu hỏi | Đề xuất mặc định |
|---|---|---|
| 1 | **Deadline** của một lượt | `min(started_at + timeLimitMinutes, closesAt)`; đề không có `timeLimitMinutes` thì tổng thời lượng các section nếu section nào cũng có, không thì chỉ theo `closesAt` |
| 2 | Thời lượng **từng section** có ép riêng không? | Không ép ở MVP: chỉ ép tổng; thời lượng section để hiển thị |
| 3 | Số lượt đang làm dở | Mỗi học viên một lượt `in_progress` mỗi đề; bắt đầu lại trả lại lượt đó (idempotent); chỉ lượt đã nộp/hết giờ mới tính vào `maxAttempts` |
| 4 | Autosave sát deadline | Trễ tối đa `attempt.autosave_grace_seconds` (5 giây) rồi từ chối |
| 5 | Hết giờ mà không nộp | Chốt khi có request chạm tới (lazy) + lệnh quét định kỳ; trạng thái `auto_submitted` |
| 6 | Trộn câu/lựa chọn | Tính một lần khi bắt đầu lượt từ seed lưu trong lượt (xem lại thấy cùng thứ tự); chấm theo **giá trị** lựa chọn, không theo vị trí |
| 7 | Khi nào học viên xem đáp án/kết quả | Theo `releasePolicy` + `results_released`; server kiểm tra mọi lần trả đáp án |
| 8 | Điểm hiển thị | Điểm thô và tỉ lệ đúng; **không** quy đổi band |

### 13.2 Cho M9 (4 dạng câu hỏi còn lại): **ĐÃ CHỐT** (người dùng đồng ý toàn bộ mặc định đề xuất)
1. **matching** ✅ cài ở M9a: mỗi mục cần ghép là **một câu riêng** có danh sách tiêu đề và **một đáp án đúng**; dùng lại tiêu đề được; lựa chọn **không trộn**. Ghép cặp 1-1 trong một câu: hoãn.
2. **short_answer** ✅ cài ở M9a: cấu trúc và cách chấm **giống `fill_blank`**; khác là không có ô trống trong câu.
3. **essay (Writing)** ✅ cài ở M9b: gõ trong bài, không đính kèm tệp; `minWords` theo từng câu (gợi ý 150/250), **không chặn nộp**; rubric 4 tiêu chí IELTS Writing, mỗi tiêu chí 0-9 bước 0,5; điểm câu = trung bình 4 tiêu chí quy theo `points` (mặc định 9), 2 chữ số thập phân, không làm tròn kiểu band, gọi là "điểm giáo viên chấm" (không gọi là band).
4. **file_submission (Speaking)** ✅ cài ở M9c: tải `mp3/wav/mp4/webm`, mặc định 1 tệp/câu, thời lượng chỉ là hướng dẫn (server không đo được), rubric 4 tiêu chí IELTS Speaking, giáo viên được phân công lớp + Admin chấm (Manager chỉ xem; đề công khai chỉ Admin chấm).
5. **Trắc nghiệm nhiều đáp án** ⏳ M9d (làm cuối, có thể hoãn): mỗi đáp án đúng 1 điểm, không trừ điểm sai, bị chặn nếu chọn quá N, chiếm N số câu.
6. **Điểm từng câu:** **không** cho đặt điểm khác trong từng đề ở bản này (điểm nằm ở câu hỏi; muốn khác thì nhân bản câu hỏi). Thêm sau khá rẻ nếu cần.

**Mặc định cho luồng chấm tay (cũng đã đồng ý, áp dụng ở M9b):** hàng đợi chấm của giáo viên (bài chờ chấm của lớp mình dạy, cũ nhất trước, lọc theo lớp/đề); `grading_status` đi `pending` → `partial` → `completed`, khi xong hết thì `status = "graded"` và chính sách `after_grading` mới công bố; nhận xét bằng chữ + tệp nhận xét (`attempt_files.kind = feedback`); được chấm lại (ghi người chấm + thời điểm + audit; nếu đã công bố thì điểm học viên thấy đổi theo); `total_score` = điểm tự chấm + điểm chấm tay; không có điểm tự động bằng AI cho Writing/Speaking.

**Chia nhỏ M9:** M9a (matching + short_answer) ✅; M9b (essay + rubric + hàng đợi chấm + `graded` + công bố `after_grading`) ✅; M9c (file_submission + quyền tải tệp + tệp nhận xét) ✅; M9d (chọn nhiều đáp án, tùy chọn).

### 13.3 Khác
- Giáo viên: cấp quyền ngân hàng chung **theo từng người** (Admin cấp) hay giữ "mọi giáo viên"?
- Có cần học viên **tự ghi danh** (mã lớp/duyệt) không? (Hiện chỉ Admin ghi danh; bảng không có trạng thái `pending`.)
- Cần sắp xếp lại thứ tự câu/section trong đề nháp không (hiện thứ tự là thứ tự thêm)?

---

## 14. Quy ước làm việc và mẹo môi trường (tiết kiệm thời gian cho phiên mới)

**Người dùng:** viết và đọc **tiếng Việt**; yêu cầu **comment trong code bằng tiếng Việt** và tài liệu tiếng Việt (prompt tiếng Anh được). Có thể dùng Windows. Cần **file zip đầy đủ** để tự chạy và test; luôn có hướng dẫn từng bước, JSON mẫu, bảng test case. **Yêu cầu thêm (đã chốt):** mọi code và việc làm phải được **ghi chú giải thích đầy đủ ý đồ** (comment trong code, tài liệu: vì sao làm vậy, không chỉ làm gì) để người dùng đọc lại sau này vẫn hiểu.

**Cách bắt đầu phiên mới:** giải nén zip → `cd backend && npm install` → `npm run check && npm test` (không cần MySQL/`.env`) → cài MySQL 8 và dựng DB để chạy test thật (xem dưới). Đọc mục 12-13 (13.2 đã chốt) rồi làm tiếp **M9d** (tùy chọn) hoặc các hạng mục còn lại (thống kê, thảo luận, import/export Excel, Postman/smoke cho M7-M9c). Môi trường test MySQL: xem mẹo bên dưới; nhớ đặt `JWT_ACCESS_SECRET` khi chạy test MySQL ngoài `.env`.

**Mẹo môi trường (đã gặp, dễ mất thời gian):**
- Thư mục làm việc có thể bị dọn giữa các lượt: khôi phục từ zip. MySQL phải cài lại bằng `apt-get update && apt-get install -y mysql-server`.
- **Tiến trình nền bị dừng giữa các lệnh**: bật MySQL/server **trong cùng một lệnh** chạy test. Nếu MySQL không lên: xóa file khóa cũ `/var/run/mysqld/*.sock *.lock *.pid` (PID cũ có thể trùng tiến trình khác). Dựng DB: chạy `sql/01..03` (tạo DB chính và một bản đổi tên `ielts_elearning_test`). Đừng dùng `pkill -f` với chuỗi có trong chính lệnh (tự giết shell).
- `/bin/sh` là dash: không có `{a,b}`, `<( )`; dùng `bash`. Kết quả công cụ hiển thị **nhân đôi dấu `\`**; kiểm tra bằng độ dài/mã ký tự khi nghi ngờ.
- `node --test --test-name-pattern` **không chạy subtest ổn định**: luôn chạy nguyên file. `fetch` **không tự viết hoa `patch`**: dùng `method.toUpperCase()`.
- Test dùng MySQL thật: `TEST_DB=1` + `DB_*` trỏ DB có chữ "test". Hàm `reset()` giữ các bảng tham chiếu (`roles, skills, system_settings`) và 9 chủ đề seed.
- Postman: biến ID phải **không có dấu nháy** trong body (`"classId": {{classId}}`); chạy Newman với `--working-dir docs/postman`. Khi chạy test nhiều lần đặt `AUTH_RATE_LIMIT_MAX=200`.
- `AUTH_RATE_LIMIT_MAX` mặc định 20 / 15 phút / IP (cố ý).
- Thêm migration: dự án **chưa có migration**; đổi schema nghĩa là sửa `sql/02_schema.sql` và yêu cầu người dùng `DROP DATABASE` rồi chạy lại 01-03. Nếu thêm cột, cập nhật cả `sql/`, repository, fake repo, test, và nhắc người dùng.

---

## 15. Giới hạn đã biết và nợ kỹ thuật

- **(M9c) Tệp bài nộp của học viên là dữ liệu riêng tư (giọng nói/hình ảnh):** lần đầu có người khác ngoài người tải lên được đọc tệp. Quyền gói gọn trong `fileService.canAccess` (giáo viên phụ trách lớp của đề, Admin, Manager; tệp nhận xét cho học viên chỉ khi kết quả đã công bố) và được kiểm tra khi cấp URL **và** khi dùng URL. Mọi thay đổi quyền tải tệp phải thêm test cả hai chiều (được/không được).
- **(M9c)** Thời lượng ghi âm `maxDurationSeconds` chỉ là hướng dẫn hiển thị (server không đo được độ dài; chặn bằng dung lượng `MAX_UPLOAD_SIZE_MB`). Tệp ghi âm/nhận xét **không tự xóa** (đã chốt: giữ như các tệp hiện tại, dọn dẹp để giai đoạn sau); tệp đã gắn vào bài nộp không xóa được (409 `FILE_IN_USE`). Tệp tải lên nhưng chưa gắn vào câu nào vẫn nằm trong kho (chưa có lệnh dọn tệp mồ côi). Chưa quét virus.
- **(M9c)** Hàm gắn tệp tạo sẵn dòng câu trả lời rỗng cho câu `file_submission` ngay cả khi bị từ chối (`limit`/`file_in_use`); vô hại (câu rỗng được chấm 0 điểm như bỏ trống) nhưng là dấu vết nhỏ.

- **(M9b) Bài học về cách ly MySQL (REPEATABLE READ):** câu SELECT *đọc thường* đầu tiên của một transaction chốt một "ảnh chụp" dữ liệu; sau khi khóa dòng (`FOR UPDATE`) mà vẫn đọc thường thì chỉ thấy ảnh cũ và có thể **ghi đè mất** thay đổi của transaction khác vừa commit. Đã gặp thật ở `gradingRepository.saveGrade` (hai giáo viên chấm hai câu của cùng một lượt song song làm mất điểm một câu) và chỉ test MySQL thật mới bắt được. **Quy tắc:** trong transaction, mọi lần đọc *sau* khi khóa dùng đọc có khóa, hoặc để lệnh khóa là câu đầu tiên của transaction (đúng như `finalize`, `saveAnswer`, `start`). Mọi repo mới ghi nhiều bảng phải có test đồng thời trên MySQL thật.
- **(M9b)** Chấm lại ghi đè không có kiểm tra phiên bản: hai giáo viên cùng sửa một bài thì lần lưu sau thắng (có audit điểm trước/sau để truy vết). Chưa có `GET /me/grading-history`. Chưa có nhận xét tổng cho cả lượt (`overall_feedback`, cột có sẵn). Essay chỉ nhận văn bản, tối đa 20.000 ký tự.

- **(M7-M8) Smoke test và Postman chưa được mở rộng** cho 6 endpoint làm bài/kết quả; kiểm chứng dựa trên test API (bản giả lập + MySQL thật), test đồng thời và kiểm tra đột biến.
- **(M8)** Lượt quá hạn chưa ai chạm tới vẫn hiện `in_progress` trong `GET /me/attempts` cho tới khi được mở lại hoặc lệnh quét chạy. `GET /attempts/:id` của lượt đã nộp vẫn trả lại đề và câu trả lời của chính học viên (không có điểm/đáp án). Chấm tự động chỉ 3 dạng hiện có; trạng thái lượt `graded` chưa được dùng.
- **(M7)** Quyền ghi danh chỉ kiểm tra lúc bắt đầu lượt; autosave song song cho cùng một câu có thể đến không đúng thứ tự (FE gửi tuần tự theo câu); chưa có rate limit riêng cho API làm bài; ân hạn đọc từ `.env` (`ATTEMPT_AUTOSAVE_GRACE_SECONDS`), không đọc từ `system_settings`.

- Chưa chạy thử trên **Windows** và **Postman Desktop** (các lệnh PowerShell đã viết theo cú pháp chuẩn; hướng dẫn dùng `mysql ... -e "source ..."` thay cho pipe vì PowerShell 5.1 làm hỏng ký tự tiếng Việt).
- Chưa quét virus/macro trong tệp tải lên; chưa có hạn mức dung lượng theo người dùng (chỉ giới hạn mỗi tệp + rate limit IP). Tệp lưu cục bộ: cần sao lưu cùng DB.
- `registration.enabled` trong `system_settings` mới được seed, **backend chưa đọc**. `import_jobs`, thảo luận chưa có code.
- Chưa có ESLint (`npm run check` chỉ bắt lỗi cú pháp). Chưa có migration.
- Khóa chia sẻ trên câu nguồn khi publish (`FOR SHARE OF q`) **chưa có test riêng** (snapshot vẫn nhất quán nhờ sao chép bằng một câu SQL).
- Rate limit trong bộ nhớ tiến trình (không dùng chung giữa nhiều instance).
- Access token stateless: tài khoản bị khóa dùng được token cũ tối đa 15 phút (refresh bị chặn ngay).

## 16. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Scope còn lớn cho nhóm 2 người (làm bài, chấm, thống kê, import, FE) | Giữ thứ tự M7 → M13; làm lát cắt dọc chạy được trước (M7+M8 đủ để demo thi Listening/Reading end-to-end) |
| Lộ đáp án khi làm bài | Chỉ dùng serializer học viên; test quét khóa **và** giá trị; kiểm tra đột biến |
| Deadline sai hoặc nộp trùng | Server tính; unique key + upsert + idempotent; test đồng hồ giả và test đồng thời trên MySQL thật |
| Dạng câu hỏi Writing/Speaking phức tạp | Chốt schema (13.2) trước; làm sau M8 |
| FE và BE lệch contract | `docs/API_CONTRACT.md` là nguồn sự thật; cập nhật cùng mỗi milestone |
| Điểm band bị hiểu nhầm là chính thức | Không quy đổi khi chưa có bảng đã xác minh |
| Upload/Excel độc hại | Đã kiểm tra nội dung thật; Excel: không thực thi công thức, giới hạn kích thước |

---

## Phụ lục A. Định dạng câu hỏi (tóm tắt; chi tiết ở `docs/QUESTION_BANK_DESIGN.md`)

```jsonc
// content_json (học viên được thấy)
{ "prompt": "...", "responseType": "single_choice", "options": [ { "value": "A", "text": "..." } ] }   // multiple_choice (2-8), true_false_not_given (đúng 3: TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN)
{ "prompt": "... ______", "responseType": "text", "maxWords": 1, "placeholder": "One word" }            // fill_blank
// answer_key_json (CHỈ staff)
{ "answer": "B", "acceptedAnswers": ["B"], "gradingMethod": "normalized_exact" }                       // fill_blank thêm "maxWords" (= content.maxWords)
```
Mọi schema `.strict()`: field lạ bị từ chối (chặn lẫn đáp án vào phần học viên thấy). Dữ liệu demo: `backend/demo-data/question_bank_demo.json` (20 câu, 2 nhóm; đã sửa 2 đáp án chấp nhận vượt giới hạn từ, xem `backend/demo-data/README.md`).

## Phụ lục B. Cấu trúc repository

```text
ielts-elearning/
├── README.md, CLAUDE_PROMPT.md, .gitignore
├── docs/  PRD.md (tài liệu này), API_CONTRACT.md, ASSESSMENT_DESIGN.md, QUESTION_BANK_DESIGN.md,
│          HUONG_DAN_SU_DUNG_API.md, TRY_API.md, SQL_REVIEW.md, architecture.md, postman/, archive/PRD_v1.0_goc.md
├── sql/   01_create_database.sql, 02_schema.sql, 03_seed_reference_data.sql
└── backend/
    ├── src/ config, routes/v1, controllers, services, repositories, middleware, validators, utils, docs/openapi.js,
    │        modules/ files/localStorage.js, questionBank/{questionSchemas,serializers,demoImport}.js, assessment/serializers.js,
    │        container.js, app.js, server.js
    ├── scripts/ seedAdmin.js, seedDemoQuestionBank.js, smoke-api.js, run-tests.js, run-integration-tests.js, check-syntax.js
    ├── tests/ *.test.js (không cần DB), integration/*.integration.js, helpers/ (memoryRepos, testApp, world), fixtures/
    └── demo-data/ question_bank_demo.json, README.md
```
(`frontend/` chưa tạo.)
