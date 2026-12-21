# Tích hợp Frontend ↔ Backend (bản gộp tháng 12/2026)

Bản này gộp **FE mới nhất** (đồng đội, nhánh `frontend/setup`) với **BE mới nhất** (M1–M12). Trước khi gộp, FE chạy dữ liệu giả
(`src/api/mock`) cho 6 module vì BE chưa xong. Giờ BE đã đủ nên FE **mặc định gọi API thật**.

## 1. Chạy thử

```bash
# 1) Database + backend (xem backend/README.md để biết đủ bước)
cd backend && npm install && cp .env.example .env   # điền DB_*, JWT_ACCESS_SECRET, ADMIN_EMAIL/ADMIN_PASSWORD
npm run db:setup && npm run seed:admin && npm run seed:demo-questions
npm run dev                                          # http://localhost:4000

# 2) (tùy chọn) Dựng lớp demo hoàn chỉnh: giáo viên, 3 học viên, khóa học, đề 4 kỹ năng, 1 bài làm mẫu chờ chấm
DEMO_PASSWORD='Demo-Passw0rd-1234' npm run seed:demo-classroom   # chạy lại không tạo trùng

# 3) Frontend
cd ../frontend && npm install && cp .env.example .env
npm run dev                                          # http://localhost:5173 (khớp CLIENT_ORIGIN của BE)
```

Muốn chạy FE khi chưa bật backend: đặt `VITE_USE_MOCK_*=true` trong `frontend/.env` (từng module độc lập). Các tính năng chỉ có ở BE thật
(chọn nhiều đáp án, bộ ghép nối, nhận xét chung, tệp nhận xét, import Excel gốc, thống kê lớp, đổi mật khẩu...) ẩn hoặc không dùng được ở chế độ mock.

## 2. Cách tích hợp: lớp adapter `frontend/src/api/real/`

Các page FE được viết theo hình dạng dữ liệu của bản mock; BE thật có đường dẫn/tên field hơi khác
(bảng ở `docs/FE_HANDOFF_ATTEMPT.md` mục 17). Thay vì sửa rải rác trong page, mỗi module có một adapter **gọi API thật rồi đổi
hình dạng về đúng cái page đọc** (đúng quy ước "chỉ sửa ở lớp `api/`"). `services.js` chọn mock hoặc adapter theo cờ `VITE_USE_MOCK_*`.

| Adapter | Việc chính |
|---|---|
| `questionsReal.js` | `skill`→`skillCode`; bỏ `rubric`/`answerKey` của essay/Speaking (BE tự gắn); `allowedTypes`↔`allowedExtensions`; `createMatchingSet` (nhóm + N mục một transaction); import từng dòng qua `POST /questions` |
| `assessmentsReal.js` | Cây phần/câu FE → `POST /assessments` kèm `sections` (tạo trọn gói) và `PUT /assessments/:id/structure` (sửa nháp), cùng một transaction; `assessmentType`↔`type` |
| `attemptsReal.js` | Đổi câu trả lời `{value}/{text}/{values}/{files}` ↔ giá trị thuần; `serverTime`→`serverNow`; `ATTEMPT_CLOSED`→`ATTEMPT_ALREADY_SUBMITTED`; kết quả `score{}`→`totalScore/objectiveScore`; tải/gỡ tệp Speaking |
| `gradingReal.js` | FE chấm **theo lượt**, BE chấm **theo từng câu**: gom hàng đợi theo `attemptId`, rubric `{key,label}`↔`{name,maxScore}`; nhận xét chung; tệp nhận xét; bảng điểm theo đề từ `GET /assessments/:id/results` |
| `analyticsReal.js` | Ghép `/courses`, `/classes`, `/classes/:id/progress`, `/classes/:id/analytics`, `/analytics/overview` thành hình dạng trang Thống kê |
| `discussionsReal.js` | Gộp danh sách theo từng lớp; `PATCH /discussions/:id/replies/:replyId`; `permissions.canReply/canModerate`→`reply/close/moderate` |

Màn hình/thành phần MỚI trong bản này (chỉ có khi chạy BE thật):

- Soạn câu hỏi: **chọn nhiều đáp án** (`multiple_select`) và **bộ ghép nối** (danh sách tiêu đề + các mục, lưu một lần thành nhóm + N câu); sửa từng mục ghép nối như trắc nghiệm.
- Làm bài: checkbox `multiple_select`, **đoạn đọc và audio** của nhóm câu (`GroupContext`), **Speaking: ghi âm bằng micro** (`VoiceRecorder`) hoặc chọn tệp, nghe lại, gỡ.
- Chấm bài: nghe/xem bài nộp Speaking, **nhận xét chung cho cả lượt**, **tệp nhận xét** (≤ 3/câu); học viên xem cả hai khi kết quả đã công bố.
- Thống kê lớp (`/classes/:id/analytics`) cho Admin/Manager/giáo viên; kết quả học tập của học viên trên trang chủ (`/me/dashboard`); đổi mật khẩu ở Hồ sơ.
- Import Excel nguyên tệp (tệp mẫu → kiểm tra thử `dryRun` → nhập; lỗi báo theo sheet/dòng/cột), xuất ngân hàng câu hỏi và kết quả lớp ra Excel, nhập học viên hàng loạt (Admin; tải về tệp kết quả có mật khẩu tạm).

## 3. Đã kiểm chứng

- BE: `npm run check` (168 file), `npm run lint` sạch, `npm test` **305/305** (repository giả lập) và `npm run test:integration` **305/305 trên MySQL 8 thật**.
- FE: `vite build` thành công.
- Tích hợp FE↔BE: 6 script trong **`tools/e2e-fe-be/`** (chạy lại: `bash run-all.sh`, xem README ở đó) gọi **đúng các hàm `services.js` của page** (đủ 4 vai trò) vào BE, **99/99** kiểm tra qua, cả trên repository giả lập lẫn **MySQL 8 thật**:
  luồng chính (tạo câu → đề → publish → làm bài → nộp → chấm → kết quả → thống kê → hỏi đáp), `multiple_select` và Speaking, bộ ghép nối, dashboard/thống kê lớp/đổi mật khẩu,
  import/export Excel (kể cả đường báo lỗi), tệp nhận xét.
- Seed demo (`seed:demo-classroom`) chạy hai lần trên server + MySQL thật, lần hai không tạo trùng.

**Chưa kiểm chứng (sandbox không có trình duyệt):** giao diện thật khi bấm (bố cục, hành vi form), **ghi âm bằng micro** (MediaRecorder, quyền micro, Safari), phát audio/video,
tải tệp về từ trình duyệt, và cookie refresh/CORS giữa `localhost:5173` và `:4000`. Xem checklist ở mục 7.

## 4. Còn thiếu / khác biệt cần biết

1. **Điểm phần tự chấm riêng của lượt**: BE đã trả (v2.8) `attemptScores { objectiveScore, teacherScore, totalScore, maxScore }` ở `GET /answers/:id` và ở phản hồi lệnh chấm. **[FE] việc còn lại:** hiện ở trang chấm (adapter `gradingReal.js` chuyển thẳng field này). Vẫn **không có** nút "Hoàn tất chấm" (lượt tự chuyển `graded` khi chấm đủ).
   Điểm câu do BE tính từ rubric (trung bình 4 tiêu chí ÷ 9 × điểm tối đa) nên ô "Điểm câu" chỉ là gợi ý; nhập khác công thức sẽ báo lỗi.
2. **Sửa cả bộ ghép nối**: BE đã có `PUT /question-groups/:id/structure` (v2.8; giữ/cập nhật theo `questionId`, thêm mục mới, mục thiếu bị lưu trữ). **[FE] việc còn lại:** màn "sửa cả bộ" gọi API này (thêm/bớt mục, đổi danh sách tiêu đề cho mọi mục) và xử lý 3 mã 409 (`QUESTION_GROUP_IN_PUBLISHED_ASSESSMENT`, `QUESTION_GROUP_IN_DRAFT_ASSESSMENT`, `QUESTION_GROUP_CHANGED`) bằng thông báo rõ cho giáo viên. Sửa từng mục (như trắc nghiệm) vẫn dùng được.
3. **Mô hình `matching` của bản mock** (items/options/pairs) chỉ dùng được khi `VITE_USE_MOCK_QUESTIONS=true`.
4. **Thống kê**: biểu đồ 14 ngày là số liệu **toàn hệ thống** nên chỉ hiện khi không lọc khóa/lớp; phân bố điểm tính trên lượt tốt nhất của mỗi học viên × đề.
5. **Import học viên**: dùng tệp mẫu của hệ thống (cột `classCode` phải là lớp đã tồn tại); tệp kết quả chứa mật khẩu tạm chỉ tải về một lần.
6. Hỏi đáp: BE đã lọc `?q=` (từ khóa) và `?mine=true` (v2.8). **[FE] việc còn lại:** đổi bộ lọc FE sang gửi hai tham số này (bỏ lọc tại chỗ để phân trang đúng) và làm nút **sửa/xóa bài đăng** (BE đã có `PATCH/DELETE /discussions/:id` và `.../replies/:replyId`).
7. Import Excel: chưa có màn hình xem **lịch sử import** (`GET /imports`), BE đã có API.
8. **Sắp xếp lại section/câu trong đề nháp**: BE đã có `PUT /assessments/:id/sections/order` và `PUT /assessments/:id/sections/:sectionId/questions/order` (v2.8). **[FE] việc còn lại:** thêm kéo-thả hoặc nút lên/xuống ở `AssessmentBuilderPage`, gửi danh sách id theo thứ tự mới; khi 422 thì tải lại đề (danh sách đã cũ); nên kéo cả nhóm câu cùng đoạn đọc.

## 5. Thay đổi phía BE trong bản gộp (đều là THÊM, không đổi hợp đồng đang chạy)

| Thay đổi | Ghi chú |
|---|---|
| `GET /assessments` kèm `sectionCount`/`questionCount`/`totalPoints` | 2 truy vấn gộp cho cả trang (`assessmentRepository.summaries`), bỏ N+1 ở client |
| `POST /assessments` nhận `sections`; `PUT /assessments/:id/structure` | Tạo/thay cấu trúc đề nháp trong MỘT transaction; kiểm tra câu hỏi trước khi ghi |
| `POST /question-groups` nhận `questions` (≤ 60) | Tạo nhóm + câu con trong MỘT transaction (soạn bộ ghép nối/đoạn đọc trọn gói); lỗi báo `questions[i].…` |
| `GET /assessments/:id/results` | Bảng điểm từng học viên của đề; dùng lại phép tính của thống kê lớp |
| `PUT /grading/attempts/:id/overall-feedback` | Nhận xét chung cho cả lượt (≤ 2000 ký tự; cột `overall_feedback` đã có sẵn nên **không cần đổi schema**); học viên thấy khi kết quả công bố |
| Thống kê: `dailySubmissions`, `scoreDistribution`, `submittedAttempts` | Chỉ thêm field vào response hiện có |
| `GET /grading/queue`: `attempt{gradingStatus,manualCount,gradedCount}` | Tiến độ chấm của cả lượt |
| `COOKIE_SAMESITE` (mặc định `lax`) | Xem mục 6 |
| `npm run seed:demo-classroom` | Dựng lớp demo hoàn chỉnh qua API; chạy lại không tạo trùng |
| `GET /answers/:id` (+ phản hồi chấm): `attemptScores` | v2.8. Điểm cả lượt cho trang chấm; đọc từ các cột `objective_score/teacher_score/total_score/max_score` có sẵn (không đổi schema) |
| `GET /classes/:id/discussions?q=&mine=` | v2.8. Lọc từ khóa (LIKE có thoát ký tự) và bài của mình ở BE |
| `PUT /assessments/:id/sections/order`, `PUT .../sections/:sid/questions/order` | v2.8. Hoán vị đúng-và-đủ, chỉ đề nháp; câu dùng bước dời vị trí tạm vì có khóa duy nhất (section, vị trí) |
| `PUT /question-groups/:id/structure` | v2.8. Thay cả bộ câu con trong một transaction; chặn khi đề đã xuất bản dùng câu (khóa bằng `FOR UPDATE` + `LOCK IN SHARE MODE`) |

Test BE: 284 → **300** (thêm 16 test cho các thay đổi trên) → **305** ở v2.8 (thêm 5 test cho bốn dòng cuối, gồm một test mô phỏng bộ câu bị đổi giữa chừng; phần `attemptScores` được kiểm trong test chấm hiện có). Cũng thêm smoke mục 16 và Postman nhóm 19 cho các API mới.

## 6. Triển khai: FE và BE ở hai domain khác nhau

Cookie refresh mặc định `SameSite=Lax` chỉ được trình duyệt gửi khi FE và BE **cùng site** (localhost, hoặc `app.example.com` + `api.example.com`).
Nếu deploy lên hai nhà cung cấp với domain khác hẳn (ví dụ FE trên `*.vercel.app`, BE trên `*.onrender.com`) thì làm mới phiên sẽ thất bại và học viên bị đăng xuất sau
`ACCESS_TOKEN_TTL_SECONDS` (mặc định 15 phút). Cách xử lý:

1. Tốt nhất: đặt cả hai dưới cùng một tên miền gốc, hoặc cho FE proxy `/api` tới BE (cùng origin).
2. Nếu bắt buộc khác domain: BE đặt `COOKIE_SAMESITE=none` và `COOKIE_SECURE=true` (cần HTTPS cả hai phía), `CLIENT_ORIGIN` là đúng origin của FE
   (không dùng `*`), và FE đặt `VITE_API_BASE_URL` trỏ tới BE. BE từ chối khởi động nếu `none` mà thiếu `COOKIE_SECURE`.

## 7. Checklist bấm thử trên trình duyệt (khoảng 30 phút)

Chuẩn bị: chạy BE + `seed:demo-classroom` + FE (mục 1). Hướng dẫn chạy và kịch bản test/demo chi tiết hơn: `docs/HUONG_DAN_CHAY_VA_DEMO.md`. Tài khoản demo: `demo.teacher@example.com`, `demo.student1@example.com` (mật khẩu = `DEMO_PASSWORD`), Admin theo `.env`.

1. **Đăng nhập, để yên 16 phút rồi bấm sang trang khác** (đã quá hạn access token): phải vẫn đăng nhập (cookie refresh). Nếu bị đẩy ra ngoài → xem mục 6.
2. **Giáo viên → Ngân hàng câu hỏi**: tạo `multiple_select` (tick đúng 2 đáp án; thử tick sai số lượng để thấy báo lỗi); tạo **Ghép nối (bộ nhiều mục)** với 5 tiêu đề, 3 mục; mở một mục để sửa.
3. **Giáo viên → Đề thi**: tạo đề từ các câu trên, lưu nháp, sửa lại, publish; thử sửa cấu trúc đề đã publish (phải bị chặn).
4. **Học viên → Luyện tập & thi thử**: làm đề demo; kiểm tra đoạn đọc hiện phía trên câu, audio Listening phát được, checkbox chọn tối đa N đáp án, **ghi âm Speaking** (cho phép micro; thử cả chọn tệp), nghe lại, gỡ, nộp.
5. **Giáo viên → Chấm bài**: mở bài vừa nộp, nghe bài Speaking, chấm theo rubric, thử nhập điểm tay lệch công thức (phải báo lỗi), đính kèm tệp nhận xét, lưu nhận xét chung.
6. **Học viên → Lịch sử kết quả**: thấy điểm, nhận xét câu, nhận xét chung, nghe/tải tệp nhận xét; trang chủ hiện "Kết quả học tập".
7. **Giáo viên/Admin → Lớp → Thống kê lớp**: số liệu, phân bố điểm, nút "Xuất kết quả (Excel)" tải được tệp mở được bằng Excel.
8. **Ngân hàng câu hỏi → Nhập từ file**: tải tệp mẫu → chọn lại → Kiểm tra tệp → Nhập; thử tệp sai (xóa một cột) để thấy bảng lỗi theo dòng.
9. **Admin → Người dùng → Nhập học viên từ Excel** (tạo lớp `IELTS-01` trước hoặc sửa `classCode` trong tệp mẫu): tải về tệp kết quả có mật khẩu tạm.
10. **Hồ sơ → Đổi mật khẩu**: đổi xong vẫn dùng tiếp được; đăng nhập lại bằng mật khẩu mới.

## Bổ sung sau review

- `authApi.login(identifier, password)` nhận một giá trị từ form. Adapter gửi `email` khi có `@`, dùng `username` cho tài khoản học viên dạng `hv-…`.
- Admin chọn mẫu Excel `input` hoặc `legacy`. Component giữ luồng upload → dry-run → commit, kiểm tra MIME trước khi tải Blob. API cho phép FE đọc `Content-Disposition` và `X-Import-Job-Id` qua CORS.
- Trang phiếu dùng API thật chỉ dành cho Admin. Preview lọc theo lớp của đề và roster active do server trả, in bằng trình duyệt. Trang theo dõi lớp dùng progress hiện có. Xem [API Contract](API_CONTRACT.md#10-bổ-sung-sau-review) và [kịch bản demo](HUONG_DAN_CHAY_VA_DEMO.md#demo-sau-buổi-review).
